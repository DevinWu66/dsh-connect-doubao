/**
 * The Doubao web protocol: request construction, frame parsing, block walking.
 *
 * Facts that matter, all measured against the live endpoint:
 * - the stream is NOT standard SSE: a frame is `id:`, `event:`, `data:`, blank
 *   line; a `data:`-only parser silently drops every event;
 * - the opening of an answer arrives in STREAM_MSG_NOTIFY and the remainder as
 *   CHUNK_DELTA (with STREAM_CHUNK re-sending the same characters as tts_content,
 *   so reading both duplicates text);
 * - the request needs the model key in TWO places (conversation_init_ext and
 *   aggregate_params) plus model_config, and the mode id in two more.
 *
 * @module dsh-connect-doubao/api
 */
import { randomUUID } from 'node:crypto'
import {
  BRIEF_LIST_ENDPOINT, CHAT_ENDPOINT, DEFAULT_BOT_ID, QUOTA_ENDPOINT,
  REASONING_LEVELS
} from './paths.js'
import { identity } from './fingerprint.js'
import { hostname, homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
export { MAX_BODY_BYTES } from './paths.js'

/**
 * The desktop identity a 工作任务 turn is compared against.
 *
 * `server_do_compare` makes upstream cross-check these against the install that
 * submitted the task, so they must be the DESKTOP ids — not the web ids that
 * ride in the query string. Mixing the two is what makes a task turn fail with
 * a compare error instead of an answer.
 */
const TASK_DEVICE_ID = '2697515174213273'
const TASK_APP_ID = '582478'

/**
 * Build `general_task_param`, transcribed from a real 「工作任务 · 本地电脑」
 * request.
 *
 * Paths are computed from THIS machine rather than copied: the cloud plans
 * against them, so a workspace that does not exist here makes the task fail
 * inside the runtime instead of at submit time.
 * @param {string} localMessageId
 * @param {string} workspace
 */
export function buildTaskParam(localMessageId, workspace) {
  const agentWorkspace = join(tmpdir(), 'dsh-doubao-agent-workspace')
  return {
    action: 0,
    thread_local_message_id: [localMessageId],
    client_option: {
      shared_folder_path: [workspace, agentWorkspace],
      enable_sandbox: true,
      os: process.platform === 'win32' ? 'Windows' : process.platform,
      client_env_id: TASK_DEVICE_ID,
      sandbox_id: 'sandbox-' + randomUUID(),
      workspace,
      agent_workspace: {
        agent_workspace: agentWorkspace,
        local_skill_paths: [join(homedir(), 'Doubao', 'skills'), join(homedir(), '.agents', 'skills')]
      },
      sandbox_auth_type: 2
    },
    runtime_type: 2,
    agent_task_param: {
      runtime_type: 2,
      sandbox_auth_type: 2,
      device_name: hostname(),
      folder_name: '',
      local_app_id: TASK_APP_ID,
      local_device_id: TASK_DEVICE_ID,
      workspace
    },
    server_do_compare: true
  }
}

/** Frames in one decoded text chunk, plus whatever tail is incomplete. */
export function parseFrames(buffer) {
  const frames = []
  let rest = buffer
  for (;;) {
    const boundary = rest.search(/\r?\n\r?\n/)
    if (boundary < 0) break
    const block = rest.slice(0, boundary)
    rest = rest.slice(boundary).replace(/^\r?\n\r?\n/, '')
    const frame = { id: '', event: '', data: '' }
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith(':')) continue
      const colon = line.indexOf(':')
      if (colon < 0) continue
      const key = line.slice(0, colon).trim()
      const value = line.slice(colon + 1).trim()
      if (key === 'id') frame.id = value
      else if (key === 'event') frame.event = value
      else if (key === 'data') frame.data += value
    }
    if (frame.event !== '' || frame.data !== '') frames.push(frame)
  }
  return { frames, rest }
}

/**
 * Headers that make an external request indistinguishable from the page's own.
 * @param {object} credentials
 * @param {Record<string,string>} [extra]
 */
export function buildHeaders(credentials, extra = {}) {
  const fp = identity()
  return {
    'User-Agent': fp.userAgent,
    Referer: fp.referer,
    accept: '*/*',
    'accept-language': 'zh-CN,zh;q=0.9',
    'sec-ch-ua': fp.secChUa,
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-origin',
    'agw-js-conv': 'str',
    'content-type': 'application/json',
    'x-flow-trace': randomUUID().replace(/-/g, '') + '-' + randomUUID().replace(/-/g, '') + '-01',
    'last-event-id': 'undefined',
    cookie: credentials.header,
    ...extra
  }
}

/** Endpoint URL carrying the captured client params plus a fresh tab id. */
export function buildUrl(endpoint, credentials) {
  const params = new URLSearchParams({ ...identity().query, web_tab_id: randomUUID() })
  const msToken = credentials?.pairs?.get?.('msToken')
  if (typeof msToken === 'string' && msToken !== '') params.set('msToken', msToken)
  return endpoint + '?' + params.toString()
}

/**
 * Map a harness effort id (or a raw number) onto one wire level.
 * @param {string|number|undefined} effort
 */
/** The default when a caller names no effort: the same tier the card defaults to. */
const DEFAULT_LEVEL = 'high'

export function reasoningLevel(effort) {
  if (typeof effort === 'number') {
    const byLevel = REASONING_LEVELS.find((entry) => entry.level === effort)
    return byLevel ?? REASONING_LEVELS.find((entry) => entry.id === DEFAULT_LEVEL)
  }
  if (typeof effort === 'string' && effort !== '') {
    const direct = REASONING_LEVELS.find((entry) => entry.id === effort)
    if (direct !== undefined) return direct
    const numeric = Number(effort)
    if (Number.isFinite(numeric)) return reasoningLevel(numeric)
  }
  // Never index the table positionally: adding or reordering a tier silently
  // changed the default once already. Name the default instead.
  return REASONING_LEVELS.find((entry) => entry.id === DEFAULT_LEVEL)
}

/**
 * One well-formed /chat/completion body.
 * @param {string} prompt already-flattened transcript
 * @param {{modelKey?: string, agentMode?: number, modeId?: string, effort?: string|number, deepThink?: boolean}} options
 */
export function buildChatBody(prompt, options = {}) {
  const conversationId = typeof options.conversationId === 'string' ? options.conversationId : ''
  const continuation = conversationId !== ''
  const modelKey = options.modelKey ?? '0'
  // 工作任务 models (mode 3) are answered by a different upstream agent: the
  // mode shows up in THREE places and a mismatch produces a successful-looking
  // turn with no answer. Chat keeps 2/1, task uses 1/3.
  const taskMode = options.taskMode === true || options.agentMode === 1
  const agentMode = taskMode ? 1 : 2
  const modeId = options.modeId ?? (taskMode ? '3' : '1')
  const level = reasoningLevel(options.effort)
  const deepThink = options.deepThink === false ? 0 : 3
  const localMessageId = randomUUID()
  const taskParam = taskMode
    ? buildTaskParam(localMessageId, options.workspace ?? process.cwd())
    : { server_do_compare: true }
  return {
    messages: [{
      local_message_id: localMessageId,
      message_status: 0,
      content_block: [{
        block_type: 10000,
        block_id: randomUUID(),
        parent_id: '',
        meta_info: [],
        append_fields: [],
        content: {
          text_block: { text: prompt, icon_url: '', icon_url_dark: '', summary: '' },
          pc_event_block: ''
        }
      }]
    }],
    option: {
      send_message_scene: '',
      create_time_ms: Date.now(),
      collect_id: '',
      is_audio: false,
      answer_with_suggest: false,
      agent_mode: agentMode,
      tts_switch: false,
      need_deep_think: deepThink,
      click_clear_context: false,
      from_suggest: false,
      is_regen: false,
      is_replace: false,
      is_from_click_option: false,
      is_from_click_softlink: false,
      disable_sse_cache: false,
      select_text_action: '',
      is_select_text: false,
      resend_for_regen: false,
      scene_type: 0,
      unique_key: randomUUID(),
      start_seq: 0,
      need_create_conversation: !continuation,
      conversation_init_option: { need_ack_conversation: true },
      conversation_init_ext: { model_item_key: modelKey, reasoning_effort: String(level.level), mode_id: modeId },
      regen_query_id: [],
      edit_query_id: [],
      regen_instruction: '',
      no_replace_for_regen: false,
      message_from: 0,
      shared_app_name: '',
      shared_app_id: '',
      sse_recv_event_options: { support_chunk_delta: true },
      support_lazy_fetch_stream: true,
      is_ai_playground: false,
      is_old_user: true,
      general_task_param: taskParam,
      recovery_option: {
        is_recovery: false,
        req_create_time_sec: Math.floor(Date.now() / 1000),
        append_sse_event_scene: 0
      },
      message_storage_type: 0,
      related_deleted_message_ids: {},
      connector_info_list: [],
      model_config: { model_item_key: modelKey, model_extra_params: {}, reasoning_effort: level.level },
      aggregate_params: {
        mention_skill_list: '[]',
        mention_plugin_list: '[]',
        mention_ext: '[{}]',
        conversation_mode: taskMode ? '2' : (deepThink === 3 ? '1' : ''),
        mode_id: modeId,
        model_item_key: modelKey,
        agent_mode: String(agentMode),
        reasoning_effort: String(level.level),
        provider_id: ''
      }
    },
    client_meta: {
      local_conversation_id: 'local_' + randomUUID(),
      conversation_id: conversationId,
      bot_id: DEFAULT_BOT_ID,
      last_section_id: '',
      last_message_index: null,
      local_permissions: [{ permission_name: 'ACCESS_COARSE_LOCATION', status: 1 }]
    },
    user_context: [],
    ext: {
      agent_mode: String(agentMode),
      use_deep_think: String(deepThink),
      sub_conv_firstmet_type: '1',
      general_task_param: JSON.stringify(taskParam),
      collection_id: '',
      is_finish: '1',
      conversation_init_option: JSON.stringify({ need_ack_conversation: true }),
      commerce_credit_config_enable: '0'
    }
  }
}

/** Doubao answers its own business errors with HTTP 200 and a code field. */
export class DoubaoError extends Error {
  constructor(message, code, options = {}) {
    super(message)
    this.name = 'DoubaoError'
    this.code = code
    this.rateLimited = options.rateLimited === true
    this.httpStatus = options.httpStatus
    this.kind = options.kind
  }
}

export const CODE_RATE_LIMITED = 710022004
export const CODE_SESSION_DEAD = 710012001
export const CODE_INVALID_PARAM = 710020202
export const CODE_TASK_RUNTIME = 710010702
export const CODE_CONTENT_BLOCKED = 710010702

/**
 * Walk every content_block in one payload, splitting answer text from thinking.
 * @param {unknown} node
 * @param {{answer: string[], thinking: string[], images: object[]}} into
 * @param {{thinkingIds: Set<string>}} state
 */
export function collectBlocks(node, into, state) {
  if (Array.isArray(node)) {
    for (const item of node) collectBlocks(item, into, state)
    return
  }
  if (node === null || typeof node !== 'object') return
  const blockType = node.block_type
  if (typeof blockType === 'number') {
    const blockId = typeof node.block_id === 'string' ? node.block_id : undefined
    const parentId = typeof node.parent_id === 'string' ? node.parent_id : ''
    if (blockType === 10040 && blockId !== undefined) state.thinkingIds.add(blockId)
    const isThinking = blockType === 10040 || (parentId !== '' && state.thinkingIds.has(parentId))
    if (blockType === 2074) {
      const creations = node.content?.creation_block?.creations
      if (Array.isArray(creations)) {
        for (const creation of creations) {
          const url = creation?.image?.image_ori?.url ?? creation?.image?.image_thumb?.url ?? creation?.url
          if (typeof url === 'string' && url !== '') into.images.push({ url })
        }
      }
    }
    const text = node.content?.text_block?.text
    if (typeof text === 'string' && text !== '') {
      if (isThinking) into.thinking.push(text)
      else into.answer.push(text)
    }
  }
  for (const value of Object.values(node)) collectBlocks(value, into, state)
}

/** Extract the quota view from the /quota/summary payload, or null. */
export function quotaViewOf(payload) {
  const data = payload?.data
  if (data === null || typeof data !== 'object') return null
  const groups = []
  const sections = [
    ['套餐额度', data.window_limit_section],
    ['活动赠送', data.incentive_quota_section],
    ['企业额度', data.enterprise_window_limit_section]
  ]
  for (const [label, section] of sections) {
    const list = section?.window_limit_groups
    if (!Array.isArray(list)) continue
    for (const group of list) {
      const windows = group?.window_limits
      if (!Array.isArray(windows)) continue
      for (const window of windows) {
        groups.push({
          label: typeof group.feature_group_name === 'string' ? group.feature_group_name : label,
          windowType: window?.window_type,
          usedPercent: typeof window?.used_percent === 'number' ? window.used_percent : null,
          usedAmount: window?.used_amount ?? null,
          totalAmount: window?.total_amount ?? null,
          startTime: window?.start_time ?? 0,
          endTime: window?.end_time ?? 0
        })
      }
    }
  }
  const plan = data.current_subscription?.display?.product_name ?? data.current_subscription?.display?.short_name
  return {
    plan: typeof plan === 'string' ? plan : null,
    active: data.member_info?.hasActiveSubscription === true,
    windows: groups,
    exhausted: data.window_limit_section?.usage_exhausted === true
  }
}