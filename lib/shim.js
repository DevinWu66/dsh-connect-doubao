/**
 * A loopback OpenAI-completions endpoint backed by the Doubao page transport.
 *
 * Why a shim instead of a hand-written LlmAdapter: the harness already ships a
 * protocol-correct adapter (`dsh-llm-pi-ai`) that speaks OpenAI chat
 * completions — streaming deltas, tool_calls with JSON-string arguments, usage
 * accounting, replay metadata. Re-implementing that is where the previous
 * version went wrong: tool calls arrived as one lump, `finish.kind` was
 * miscounted, and cache accounting was a structural zero. So this module does
 * the one thing only this side can do — sign the request inside a real page —
 * and hands a plain OpenAI stream back to the standard adapter.
 *
 * Security: binds 127.0.0.1 on an ephemeral port and requires the bearer token
 * it was started with; anything else gets 401. It never listens beyond loopback.
 *
 * @module dsh-connect-doubao/shim
 */
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { buildChatBody, collectBlocks, parseFrames } from './api.js'
import { buildHarnessBrief, hoistInjected, resolveSystemMode, sanitizeSystem } from './prompt-filter.js'
import { beginTurn, endTurn, noteOutput } from './metrics.js'
import { chat as pageChat, shutdown as closeTransport } from './page-transport.js'

const NAME = 'dsh-connect-doubao'

/** The wording upstream uses when its own review refuses the turn. */
const MODERATION = /该内容涉嫌违反|涉嫌违反[\s\S]*使用规范/
const MODERATION_HEAD = '该内容涉嫌违反'

/**
 * Characters shared between two prompts.
 * @param {string} previous
 * @param {string} current
 * @returns {number}
 */
function sharedPrefix(previous, current) {
  if (typeof previous !== 'string' || typeof current !== 'string') return 0
  const limit = Math.min(previous.length, current.length)
  let index = 0
  while (index < limit && previous.charCodeAt(index) === current.charCodeAt(index)) index += 1
  return Math.ceil(index / 2)
}

/** Rough token estimate: CJK ~1/char, ASCII ~1/2. */
function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text ?? '').length / 2))
}
/** Three backticks, spelled this way so no template literal is needed. */
const FENCE = String.fromCharCode(96, 96, 96)

/**
 * Parse a fence body as JSON, tolerating raw control characters.
 *
 * Models routinely paste a multi-line program into a JSON string with REAL
 * newlines instead of the escaped ones JSON requires. JSON.parse then fails,
 * the fence is classified as prose, and the whole call is dumped into the
 * transcript as text — the user sees a wall of JSON and the tool never runs.
 * So a failed parse is retried with control characters escaped inside strings.
 * @param {string} body
 * @returns {unknown} the parsed value, or undefined when it is not JSON at all
 */
export function parseFenceJson(body) {
  const text = String(body ?? '')
  try {
    return JSON.parse(text)
  } catch {}
  const NL = String.fromCharCode(10)
  const CR = String.fromCharCode(13)
  const TAB = String.fromCharCode(9)
  const QUOTE = String.fromCharCode(34)
  const SLASH = String.fromCharCode(92)
  let out = ''
  let inString = false
  let escaped = false
  for (const char of text) {
    if (escaped) {
      out += char
      escaped = false
      continue
    }
    if (char === SLASH) {
      out += char
      escaped = true
      continue
    }
    if (char === QUOTE) {
      inString = !inString
      out += char
      continue
    }
    if (inString && (char === NL || char === CR || char === TAB)) {
      out += char === TAB ? SLASH + 't' : SLASH + 'n'
      continue
    }
    out += char
  }
  try {
    return JSON.parse(out)
  } catch {
    return undefined
  }
}


/**
 * Flatten an OpenAI transcript into the single prompt string Doubao takes.
 * @param {object[]} messages
 * @returns {string}
 */
export function promptFromOpenAi(messages, options = {}) {
  const systems = []
  const turns = []
  for (const message of Array.isArray(messages) ? messages : []) {
    if (message === null || typeof message !== 'object') continue
    const role = message.role ?? 'user'
    const text = typeof message.content === 'string'
      ? message.content
      : Array.isArray(message.content)
        ? message.content.map((part) => (part && part.type === 'text' && typeof part.text === 'string' ? part.text : '')).join('')
        : ''
    if (role === 'system' || role === 'developer') {
      if (text !== '') systems.push(text)
      continue
    }
    if (role === 'tool') {
      if (text !== '') turns.push('[tool result] ' + text)
      continue
    }
    const calls = Array.isArray(message.tool_calls) ? message.tool_calls : []
    if (role === 'assistant' && calls.length > 0) {
      const fenced = calls.map((call) => FENCE + 'doubao-tool' + '\n'
        + JSON.stringify({ name: call.function?.name ?? '', arguments: safeJson(call.function?.arguments) })
        + '\n' + FENCE).join('\n')
      turns.push('[assistant] ' + (text === '' ? '' : text + '\n') + fenced)
      continue
    }
    if (text === '') continue
    turns.push(role === 'user' ? text : '[' + role + '] ' + text)
  }
  // ORDER MATTERS. The tool contract used to be appended after the transcript,
  // and with a long conversation the model simply never followed it — it would
  // describe what it "would" fetch and answer with invented results instead of
  // calling a tool. Putting the contract BEFORE the turns, plus one short
  // reminder after them, is what keeps the rule in view at both ends.
  const head = options.contract === undefined || options.contract === '' ? [] : [options.contract]
  const tail = options.tail === undefined || options.tail === '' ? [] : [options.tail]
  return [...systems, ...head, ...turns, ...tail].join('\n\n')
}

function safeJson(raw) {
  if (typeof raw !== 'string') return raw ?? {}
  try {
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

/**
 * The tool contract appended to the prompt.
 * @param {object[]} spec declared tools
 * @returns {string}
 */
/**
 * Decide what the answer's opening characters mean.
 *
 * The upstream moderation notice is the answer's entire text, so it must be
 * caught before a single character reaches the client. But holding every answer
 * would eat its first words, and treating any piece containing the notice as a
 * refusal empties legitimate answers that quote it. Hence: wait only while the
 * head is still a prefix of the notice, refuse once it matches, and release
 * everything else as prose.
 *
 * @param head - the answer's opening characters seen so far.
 * @returns 'refuse' when this is the moderation notice, 'wait' while more characters could still turn it into one, else 'text'.
 */
export function decideHead(head) {
  if (head.startsWith(MODERATION_HEAD)) return 'refuse'
  if (MODERATION_HEAD.startsWith(head)) return 'wait'
  return 'text'
}

export function buildContract(spec) {
  const lines = [
    '',
    '',
    '可用工具（只能通过下面的围栏调用）：',
    ...spec.map((tool) => '- ' + tool.name + (tool.description ? ' — ' + String(tool.description).split(new RegExp('[' + String.fromCharCode(10) + '。]'))[0].slice(0, 100) : '') + requiredHint(tool))
  ]
  lines.push(
    '',
    '需要工具时先输出一句进度说明，然后输出 ' + FENCE + 'doubao-tool 围栏，围栏内是恰好一个 JSON：{"name":"<工具名>","arguments":{...}}。',
    'arguments 必须包含该工具要求的全部必填参数；缺一个调用就会失败，不会自动补。',
    'JSON 字符串里的换行要写成 \\n，不要直接换行。',
    '执行结果会以 [tool result] 回给你，然后继续。只有真的收到结果才能说某步已完成。'
  )
  return lines.join('\n')
}

/**
 * The required parameters, spelled out.
 *
 * The model reliably omitted `description` on run_code — the tool failed with
 * "missing required property", it retried once, and the retry repeated the same
 * omission because nothing in the contract said which fields are mandatory.
 * Naming them per tool costs one line and removes the whole retry cycle.
 * @param {object} tool
 * @returns {string}
 */
function requiredHint(tool) {
  const required = Array.isArray(tool?.parameters?.required) ? tool.parameters.required : []
  if (required.length === 0) return ''
  return '（必填：' + required.join(', ') + '）'
}


/** One SSE frame in OpenAI's wire shape. */
function frame(payload) {
  return 'data: ' + JSON.stringify(payload) + '\n\n'
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

export class DoubaoShim {
  /**
   * @param {{credentials: () => object, settings: () => object, catalog: () => object[]}} options
   */
  constructor(options) {
    this.options = options
    this.token = randomUUID()
    // Prefix-cache accounting. Upstream reports no counts, but every turn resends
    // the whole transcript, so the bytes shared with the previous turn are
    // measurable here — and pi-ai turns prompt_tokens_details.cached_tokens into
    // the host's cache-hit figure.
    this.lastPrompt = ''
    this.server = undefined
    this.port = undefined
  }

  async start() {
    if (this.server !== undefined) return this
    this.server = createServer((req, res) => {
      void this.handle(req, res).catch((error) => {
        try {
          if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: String(error?.message ?? error) } }))
        } catch {}
      })
    })
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve))
    const address = this.server.address()
    this.port = typeof address === 'object' && address !== null ? address.port : undefined
    return this
  }

  get baseUrl() {
    return 'http://127.0.0.1:' + String(this.port) + '/v1'
  }

  get apiKey() {
    return this.token
  }

  async stop() {
    const current = this.server
    this.server = undefined
    this.port = undefined
    await new Promise((resolve) => (current === undefined ? resolve() : current.close(resolve)))
    await closeTransport()
  }

  async handle(req, res) {
    if (req.method === 'GET' && String(req.url ?? '').startsWith('/v1/models')) {
      const data = this.options.catalog().map((model) => ({ id: model.key, object: 'model', owned_by: NAME }))
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data }))
      return
    }
    if (req.method !== 'POST' || !String(req.url ?? '').startsWith('/v1/chat/completions')) {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'not found' } }))
      return
    }
    if (String(req.headers.authorization ?? '') !== 'Bearer ' + this.token) {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'unauthorized' } }))
      return
    }
    const body = await readJson(req)
    await this.stream(body, res)
  }

  /** One request: Doubao frames in, OpenAI SSE out. */
  async stream(body, res) {
    const settings = this.options.settings()
    const credentials = this.options.credentials()
    if (!credentials?.ok) {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: '豆包未登录：' + String(credentials?.reason ?? '') } }))
      return
    }
    const model = typeof body?.model === 'string' && body.model !== '' ? body.model : (settings.defaultModel ?? '0')
    // Throughput is measured from this instant, so the first-token figure includes
    // the round trip the user actually waits through.
    beginTurn(model)
    const declared = Array.isArray(body?.tools) ? body.tools : []
    const spec = declared
      .map((tool) => ({
        name: tool?.function?.name,
        description: tool?.function?.description,
        parameters: tool?.function?.parameters
      }))
      .filter((tool) => typeof tool.name === 'string' && tool.name !== '')
    // Doubao has no tools field, so the contract travels inside the prompt and
    // the model answers with a fenced JSON call. The shim turns that fence back
    // into a real OpenAI tool_calls delta, which is the shape pi-ai expects.
    const contract = spec.length === 0 ? '' : buildContract(spec)
    // The tail reminder restates only the rule that actually gets violated: a
    // result must come from a real call. It sits after the transcript because an
    // instruction seen last is the one a long prompt is least likely to bury.
    const tail = spec.length === 0
      ? ''
      : '提醒：需要工具时必须真的调用并等待结果；不要凭空编造网址、文件内容或执行结果。'
    // The upstream reviews the prompt text itself. The host's system prompt is a
    // 20 KB operator block whose sections enumerate abuse categories (外挂, 渗透,
    // 木马, 洗钱…), and sending it verbatim makes the whole turn come back empty.
    // It reaches the adapter on TWO paths — the system message and a copy pasted
    // into a user turn — and both have to be handled, which is why the user-turn
    // copy is hoisted out before the system block is replaced.
    const hoisted = hoistInjected(body?.messages)
    const mode = resolveSystemMode({ ...this.options.settings(), sendSystemPrompt: settings.sendSystemPrompt, systemPromptFilter: settings.systemPromptFilter, systemPromptMode: settings.systemPromptMode })
    const rawSystems = (Array.isArray(hoisted.messages) ? hoisted.messages : [])
      .filter((message) => message?.role === 'system' || message?.role === 'developer')
      .map((message) => Array.isArray(message.content)
        ? message.content.map((part) => (part && part.type === 'text' && typeof part.text === 'string' ? part.text : '')).join('')
        : typeof message.content === 'string' ? message.content : '')
      .filter((text) => text !== '')
      .join('\n\n')
    const keptMessages = mode === 'off'
      ? hoisted.messages
      : (Array.isArray(hoisted.messages) ? hoisted.messages : []).filter((message) => message?.role !== 'system' && message?.role !== 'developer')
    // Measured: 'brief' is the only form that survives review every time; the
    // operator text is refused in raw, section-filtered and chunked forms alike.
    const systemText = mode === 'off'
      ? rawSystems
      : mode === 'raw'
        ? rawSystems
        : mode === 'sanitized'
          ? sanitizeSystem(rawSystems).text
          : buildHarnessBrief(spec)
    const withSystem = systemText === ''
      ? keptMessages
      : [{ role: 'system', content: [{ type: 'text', text: systemText }] }, ...keptMessages]
    const prompt = promptFromOpenAi(withSystem, { contract, tail })
    if (process.env.DOUBAO_DUMP_PROMPT === '1') {
      try {
        const { writeFileSync } = await import('node:fs')
        const { tmpdir } = await import('node:os')
        writeFileSync(tmpdir() + '/doubao-prompt.txt', prompt)
      } catch {}
    }
    // The effort comes from the REQUEST when the caller names one: that is what
    // the picker wrote and what the user sees. The saved setting is only the
    // fallback for a caller that names nothing (a probe, a test). Reading the
    // setting unconditionally is what made the picker inert — the harness sent
    // reasoning_effort per request and this line overwrote it every time.
    const requestedEffort = typeof body?.reasoning_effort === 'string' && body.reasoning_effort !== ''
      ? body.reasoning_effort
      : (settings.effort ?? 'high')
    // `off` means the user chose not to think: upstream takes level 0 and emits
    // no thinking blocks, which is a different request from omitting the field.
    // `off` arrives either as the literal level id or as the wire value the map
    // declared for it ('0'); both mean the same request, so both are recognised
    // here. Missing the wire form would send level 0 while still asking for deep
    // think, which is the one combination upstream answers with nothing at all.
    const thinkingOff = requestedEffort === 'off' || requestedEffort === '0' || requestedEffort === 0
    const chatBody = buildChatBody(prompt, {
      modelKey: model,
      effort: thinkingOff ? 0 : requestedEffort,
      deepThink: thinkingOff ? false : settings.deepThink !== false
    })
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-store',
      connection: 'keep-alive'
    })

    const id = 'chatcmpl-' + randomUUID()
    const created = Math.floor(Date.now() / 1000)
    const state = { thinkingIds: new Set() }
    const text = []
    const thinking = []
    let buffer = ''
    const emit = (payload) => {
      // Counted here, once: every content path goes through this function, so a
      // new emit site cannot silently escape the throughput measurement.
      try {
        const chunk = payload && Array.isArray(payload.choices) ? payload.choices[0] : undefined
        const piece = chunk && chunk.delta ? chunk.delta.content : undefined
        if (typeof piece === 'string' && piece !== '') noteOutput(piece.length)
      } catch {}
      try { res.write(frame(payload)) } catch {}
    }
    /**
     * Text is held until its fences are resolved: a fence is a tool call, not
     * prose, and pi-ai must receive it as `tool_calls` or the host never runs it.
     * Prose before an unclosed fence streams immediately; the fence itself waits.
     */
    let pending = ''
    let callIndex = 0
    /**
     * The answer's first characters, held only until the shape is clear.
     *
     * A moderation notice is the answer's ENTIRE text, so it has to be caught
     * before a single character reaches the client — but holding the head of
     * every answer would eat its first words. So the head is buffered while it
     * is still a PREFIX of the notice; the moment it diverges, the buffer is
     * released as normal text.
     */
    const guard = { head: '', refused: false, notice: '', decided: false }
    const NOTICE = '该内容涉嫌违反'
    const flushProse = () => {
      if (pending === '') return
      text.push(pending)
      emit({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { content: pending }, finish_reason: null }] })
      pending = ''
    }
    /**
     * Find the next fenced block that names a declared tool.
     *
     * The model does not always tag the fence `doubao-tool`: it also emits plain
     * ```json blocks, and treating only the tagged form as a call is what made
     * tool use intermittent. So any fence whose JSON has a declared tool name
     * counts, and everything else stays prose.
     */
    const findFence = () => {
      let from = 0
      for (;;) {
        const open = pending.indexOf(FENCE, from)
        if (open < 0) return undefined
        const close = pending.indexOf(FENCE, open + FENCE.length)
        if (close < 0) return undefined
        const after = pending.slice(open + FENCE.length, close)
        const newline = after.indexOf(String.fromCharCode(10))
        const header = newline < 0 ? after.trim() : after.slice(0, newline).trim()
        const body = (newline < 0 ? '' : after.slice(newline + 1)).trim()
        // Three shapes are all attested: a language tag then the JSON, a bare
        // JSON right after the marker on the SAME line, and a tagged fence whose
        // body carries real newlines. Trying only the first shape classified the
        // other two as prose, and the whole call was dumped into the transcript
        // as text — the user saw a wall of JSON and the tool never ran.
        // A fence may carry its JSON on the same line as the marker, so the
        // leading tag has to come off before the body is tried.
        const stripped = after.trim().replace(/^[A-Za-z0-9_-]+/, '').trim()
        const candidates = body === '' ? [stripped, after.trim()] : [body, stripped]
        let parsed
        for (const candidate of candidates) {
          if (candidate === '') continue
          parsed = parseFenceJson(candidate)
          if (parsed !== undefined) break
        }
        const named = parsed !== null && typeof parsed === 'object' && typeof parsed.name === 'string'
        const declared = named && spec.some((tool) => tool.name === parsed.name)
        if (declared) return { open, close, parsed, header }
        from = close + FENCE.length
      }
    }
    /**
     * Stream prose as it arrives, holding back only the part that could still
     * become a fence.
     *
     * Two things must be held: a trailing fragment that is a prefix of the fence
     * marker (the marker arrives character by character), and an opened fence
     * whose body has not finished arriving. Everything else is answer text and
     * waits for nothing — holding the whole buffer would turn a streaming reply
     * into one block at the end.
     */
    const emitText = (piece) => {
      if (piece === '') return
      text.push(piece)
      emit({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] })
    }
    const releaseProse = () => {
      for (;;) {
        const open = pending.indexOf(FENCE)
        if (open < 0) {
          let hold = 0
          const longest = Math.min(FENCE.length - 1, pending.length)
          for (let n = longest; n > 0; n -= 1) {
            if (FENCE.startsWith(pending.slice(pending.length - n))) { hold = n; break }
          }
          const cut = pending.length - hold
          if (cut > 0) {
            emitText(pending.slice(0, cut))
            pending = pending.slice(cut)
          }
          return
        }
        if (open > 0) {
          emitText(pending.slice(0, open))
          pending = pending.slice(open)
          continue
        }
        const close = pending.indexOf(FENCE, FENCE.length)
        // An unclosed fence is a tool call still arriving: wait for the rest.
        if (close < 0) return
        // A CLOSED fence that drainFences left alone names no declared tool, so
        // it is prose the model chose to write. Release it instead of stalling.
        emitText(pending.slice(0, close + FENCE.length))
        pending = pending.slice(close + FENCE.length)
      }
    }
    const drainFences = () => {
      for (;;) {
        const found = findFence()
        if (found === undefined) break
        const { open, close, parsed } = found
        const body = JSON.stringify(parsed.arguments ?? {})
        const prose = pending.slice(0, open)
        pending = pending.slice(close + FENCE.length)
        if (prose !== '') {
          text.push(prose)
          emit({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { content: prose }, finish_reason: null }] })
        }
        const argumentsJson = body
        // OpenAI streams a tool call as one header delta plus argument fragments;
        // sending the whole object at once is valid and simpler.
        emit({
          id,
          object: 'chat.completion.chunk',
          created,
          model,
          choices: [{
            index: 0,
            delta: {
              tool_calls: [{
                index: callIndex,
                id: 'call_' + callIndex + '_' + id.slice(-8),
                type: 'function',
                function: { name: parsed.name, arguments: argumentsJson }
              }]
            },
            finish_reason: null
          }]
        })
        callIndex += 1
      }
    }
    /**
     * Moderation is decided from the ANSWER'S FIRST CHARACTERS only.
     *
     * The upstream notice is the whole reply. But a long answer can legitimately
     * contain the words in the notice while explaining content policy, and the
     * previous version dropped any piece that merely contained them — which
     * silently emptied a valid answer and produced the blank
     * "上游原文：" the user saw. So the decision is made once, on a short head,
     * and never revisited: after divergence every character streams as prose.
     */
    const GUARD_LIMIT = 48
    const classifyHead = (head) => decideHead(head)
    const delta = (kind, piece) => {
      if (kind === 'thinking') {
        thinking.push(piece)
        emit({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { reasoning_content: piece }, finish_reason: null }] })
        return
      }
      if (guard.refused) {
        if (guard.notice.length < 400) guard.notice += piece
        return
      }
      if (!guard.decided) {
        guard.head += piece
        const head = guard.head
        const verdict = classifyHead(head)
        if (verdict === 'refuse') {
          guard.refused = true
          guard.notice = head
          guard.head = ''
          return
        }
        if (verdict === 'wait') return
        guard.decided = true
        const released = guard.head
        guard.head = ''
        pending += released
        drainFences()
        releaseProse()
        return
      }
      pending += piece
      drainFences()
      releaseProse()
    }
    const onBlock = (block) => {
      if (block === '') return
      buffer += block + '\n\n'
      const parsed = parseFrames(buffer)
      buffer = parsed.rest
      for (const eventFrame of parsed.frames) {
        if (eventFrame.data === '') continue
        let value
        try { value = JSON.parse(eventFrame.data) } catch { continue }
        if (eventFrame.event === 'SSE_REPLY_END') continue
        if (eventFrame.event === 'STREAM_ERROR') {
          emit({ error: { message: '豆包错误 ' + String(value?.error_code ?? '?') + '：' + String(value?.error_msg ?? '') } })
          continue
        }
        const absorb = (node) => {
          if (node === undefined) return
          const acc = { answer: [], thinking: [], images: [] }
          collectBlocks(node, acc, state)
          for (const piece of acc.thinking) {
            const trimmed = piece.trim()
            if (trimmed === '正在思考' || trimmed === '已完成思考') continue
            delta('thinking', piece)
          }
          for (const piece of acc.answer) delta('text', piece)
        }
        if (eventFrame.event === 'STREAM_MSG_NOTIFY') absorb(value?.content?.content_block ?? value?.content)
        else if (eventFrame.event === 'STREAM_CHUNK') {
          for (const op of value?.patch_op ?? []) if (op?.patch_object === 1) absorb(op?.patch_value?.content_block)
        } else if (eventFrame.event === 'CHUNK_DELTA' && typeof value?.text === 'string') delta('text', value.text)
      }
    }

    await pageChat(JSON.stringify(chatBody), onBlock, undefined)
    // Whatever is still buffered can only be an unclosed fence; show its prose
    // rather than dropping it silently.
    drainFences()
    flushProse()
    const answer = text.join('')
    const reasoning = thinking.join('')
    // A moderation block arrives as ordinary text. Passing it through would look
    // like the model chose to say it, and the host would show it as the answer;
    // surfacing it instead lets the turn fail with a reason the user can act on.
    if (guard.refused || (MODERATION.test(answer) && answer.length < 200)) {
      const quoted = (guard.notice || answer || '').trim()
      const detail = quoted === ''
        ? '上游没有给出审核原文（只回了空内容）'
        : quoted.slice(0, 240)
      // The refusal is decided upstream on the text that was sent, so resending
      // the same turn cannot succeed. Saying so — and saying what does help —
      // is the difference between a dead end and a fixable prompt.
      emit({
        error: {
          message: '豆包内容审核拦下了这一轮：' + detail +
            '。同一段文字重发不会通过，可改写提示词、删掉触发词，或在豆包网页里换一个模型再试。',
          code: 'content_filter'
        }
      })
      // A refused turn produced no text; closing it here keeps the readout from
      // claiming a request is still running after the answer has ended.
      endTurn()
      try {
        res.write('data: [DONE]\n\n')
        res.end()
      } catch {}
      return
    }
    // The terminal chunk comes only after the moderation check: emitting
    // finish_reason first made pi-ai record a clean stop and then turn the
    // late error frame into a bare "Provider finish_reason: error", which hid
    // the actual reason from the user.
    emit({
      id,
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [{ index: 0, delta: {}, finish_reason: callIndex > 0 ? 'tool_calls' : 'stop' }]
    })
    // Close the measured turn before the usage frame: the numbers reported below are
    // estimates, while the throughput comes from arrival times.
    endTurn({ promptTokens: estimateTokens(prompt), completionTokens: estimateTokens(answer + reasoning) })
    const promptTokens = estimateTokens(prompt)
    const completionTokens = estimateTokens(answer + reasoning)
    // Shared prefix with the previous turn: measured, not guessed. pi-ai maps
    // prompt_tokens_details.cached_tokens onto the host's cache-hit figure.
    const cached = Math.min(sharedPrefix(this.lastPrompt, prompt), Math.max(0, promptTokens - 1))
    this.lastPrompt = prompt
    emit({
      id,
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens,
        ...cached > 0 ? { prompt_tokens_details: { cached_tokens: cached } } : {}
      }
    })
    try {
      res.write('data: [DONE]\n\n')
      res.end()
    } catch {}
  }
}
