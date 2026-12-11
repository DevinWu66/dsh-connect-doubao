/**
 * One-model speed measurement.
 *
 * Why a separate probe rather than reusing a real turn: the settings card has to
 * answer "how fast is this model" for models nobody has chatted with yet, and a
 * turn's speed only exists after the fact. This probe drives one short request
 * and times the text as it arrives.
 *
 * Why it goes through the page transport and not `fetch`: upstream signs every
 * request with `a_bogus`, so a Node-side request is refused with 710022004 and
 * would be reported as "this model is unavailable" when the truth is "this
 * request was unsigned". The probe must measure the same path a real turn takes
 * or it measures nothing.
 *
 * Why the text is timed per frame: `await response.text()` returns once
 * everything has arrived, which measures the total and says nothing about the
 * rate. The transport hands each frame over as it lands, so the arrival of the
 * first and last characters can be observed.
 *
 * @module dsh-connect-doubao/rate-probe
 */
import { buildChatBody, parseFrames } from './api.js'
import { chat } from './page-transport.js'

/** Deliberately short: a long answer burns the user's credits to measure a speed. */
const ASK = '请用三句话介绍你自己，不要使用任何工具。'

/** Below this the sample is too small to be a rate rather than noise. */
const MIN_CHARS = 40

/**
 * Measure one model's output speed.
 *
 * @param {object} credentials unused today (the page carries the session), kept
 *   so a caller that has credentials in hand needs no branch
 * @param {string} modelKey
 * @returns {Promise<{ok: boolean, tps?: number|null, ttftMs?: number|null, tokens?: number, chars?: number, code?: string, detail?: string}>}
 */
export async function measureModel(credentials, modelKey) {
  const body = buildChatBody(ASK, { modelKey, effort: 'low', deepThink: false })
  const startedAt = Date.now()
  let buffer = ''
  let firstAt = null
  let lastAt = null
  let chars = 0
  let streamError
  let status = 0
  try {
    const result = await chat(JSON.stringify(body), (block) => {
      buffer += block + String.fromCharCode(10, 10)
      const parsed = parseFrames(buffer)
      buffer = parsed.rest
      for (const eventFrame of parsed.frames) {
        if (eventFrame.data === '' || eventFrame.event === 'SSE_REPLY_END') continue
        let value
        try { value = JSON.parse(eventFrame.data) } catch { continue }
        if (eventFrame.event === 'STREAM_ERROR') {
          streamError = String(value?.error_code ?? 'STREAM_ERROR') + '：' + String(value?.error_msg ?? '')
          continue
        }
        const piece = textOf(eventFrame, value)
        if (piece === '') continue
        const now = Date.now()
        if (firstAt === null) firstAt = now
        lastAt = now
        chars += piece.length
      }
    }, undefined)
    status = result.status
  } catch (error) {
    return { ok: false, code: 'TRANSPORT', detail: String(error?.message ?? error).slice(0, 200) }
  }
  if (chars === 0 && streamError !== undefined) {
    const risky = streamError.startsWith('710022004')
    return { ok: false, code: risky ? 'RISK_CHALLENGE' : 'STREAM_ERROR', detail: streamError.slice(0, 200) }
  }
  if (firstAt === null || chars < MIN_CHARS) {
    return { ok: false, code: 'FEW_CHUNKS', detail: '回答太短，算不出速率', chars, httpStatus: status }
  }
  const span = Math.max(1, (lastAt === null ? firstAt : lastAt) - firstAt)
  const tokens = Math.ceil(chars / 2)
  // A single arrival has no interval to divide by, so the honest answer is
  // null rather than an enormous number.
  const tps = span >= 50 ? (tokens / span) * 1000 : null
  return {
    ok: true,
    tps: tps === null ? null : Math.round(tps * 10) / 10,
    ttftMs: firstAt - startedAt,
    tokens,
    chars,
    httpStatus: status
  }
}

/**
 * The answer text carried by one Doubao frame.
 *
 * Mirrors the shim's collection rule: the notify frame carries the opening
 * text, patch 1 carries appends, and CHUNK_DELTA carries the rest. Patch 111 is
 * the TTS duplicate and must be skipped or the text would be counted twice.
 * @param {{event: string}} eventFrame
 * @param {object} value
 * @returns {string}
 */
function textOf(eventFrame, value) {
  const pieces = []
  // A generic walk, because the container shape varies by block type:
  // `content_block` is an array, `content` is a plain object, and the text sits
  // at `content.text_block.text`. Descending only into the arrays that happened
  // to be documented is what made this return an empty string on a live stream.
  const walk = (node) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) { for (const child of node) walk(child); return }
    if (typeof node.text === 'string') pieces.push(node.text)
    for (const child of Object.values(node)) {
      if (child !== null && typeof child === 'object') walk(child)
    }
  }
  if (eventFrame.event === 'STREAM_MSG_NOTIFY') walk(value?.content?.content_block ?? value?.content)
  else if (eventFrame.event === 'STREAM_CHUNK') {
    // patch_object 111 is the TTS duplicate of the same text; counting it would
    // double every character and halve the reported rate.
    for (const op of value?.patch_op ?? []) {
      if (op?.patch_object !== 1) continue
      walk(op?.patch_value?.content_block)
    }
  } else if (eventFrame.event === 'CHUNK_DELTA' && typeof value?.text === 'string') pieces.push(value.text)
  return pieces.join('')
}
