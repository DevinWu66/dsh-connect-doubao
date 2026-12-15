/**
 * The `tool_local` responder a task-mode turn needs to complete.
 *
 * Why a task turn is otherwise dead: when `agent_mode` is 1, upstream hands the
 * turn to `Agent-GeneralTask`, which does not answer from the model alone — it
 * dispatches LOCAL WORKSPACE COMMANDS and waits for the client to run them.
 * An external client that never answers leaves the server waiting, and the
 * stream ends with `712010202 参数错误` on `CreateConversation` (measured: the
 * body is otherwise identical to a working chat turn).
 *
 * The command ids are deterministic, which is the whole trick:
 *
 *   `${option.unique_key}:${device_id}:${aid}:message:${seq}`   seq = 0,1,2,…
 *
 * so the client can ask for them by id without being told they exist.
 *
 * Two rules that cost hours to find:
 *
 *   1. `msg/ack` takes ONE id. Sending a batch that includes a `seq` the server
 *      has not created yet fails the WHOLE batch with `710010702` — which looks
 *      like a dead runtime rather than a bad request.
 *   2. The `seq` loop must advance even when a poll returns nothing, and it must
 *      keep polling after the reply text has finished: the runtime's final
 *      `agent_finished` arrives last.
 *
 * Execution scope is deliberately narrow. This module answers the runtime's own
 * bookkeeping (creating its session folders/files inside the workspace this turn
 * declared) and refuses everything else with a stated reason, so a task turn
 * can never be told work succeeded that this client did not do.
 *
 * @module dsh-connect-doubao/tool-local
 */
import { existsSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { dirname, isAbsolute, join, normalize, relative } from 'node:path'
import { buildHeaders, buildUrl } from './api.js'

const ACK = 'https://www.doubao.com/alice/office/tool_local/msg/ack'
const UPLOAD = 'https://www.doubao.com/alice/office/tool_local/upload_command_result'
const COMPLETE = 'https://www.doubao.com/alice/office/tool_local/msg/complete'

/** Command ids the runtime uses for its own calls. */
const COMMAND_WORKSPACE_APPLY = 6003
const COMMAND_AGENT_FINISHED = 6004

/**
 * One JSON POST to a task endpoint.
 *
 * These endpoints are cookie-authorised and need no `a_bogus`; the query string
 * still has to carry the same identity as the chat request, because the server
 * ties the command ids to the session that created the turn.
 * @param {string} endpoint
 * @param {object} payload
 * @param {object} credentials
 * @param {AbortSignal|undefined} signal
 */
async function postTool(endpoint, payload, credentials, signal) {
  const response = await fetch(buildUrl(endpoint, credentials), {
    method: 'POST',
    headers: { ...buildHeaders(credentials), accept: 'application/json, text/plain, */*' },
    body: JSON.stringify(payload),
    ...(signal === undefined ? {} : { signal })
  })
  const text = await response.text()
  if (!response.ok) throw new Error('task endpoint HTTP ' + response.status)
  try { return JSON.parse(text) } catch { return null }
}

/** Resolve one workspace operation's path, refusing anything outside the root. */
function safePath(root, target) {
  if (typeof target !== 'string' || target === '') return undefined
  const absolute = isAbsolute(target) ? normalize(target) : normalize(join(root, target))
  const rel = relative(root, absolute)
  if (rel.startsWith('..') || isAbsolute(rel)) return undefined
  return absolute
}

/**
 * Run only the bookkeeping operations this client can honestly perform.
 * @param {object} input the parsed command input
 * @param {string} root the workspace this turn declared
 * @returns {{ok: boolean, message: string}}
 */
function applyBookkeeping(input, root) {
  const operations = Array.isArray(input?.operations) ? input.operations : []
  if (operations.length === 0) return { ok: true, message: 'nothing to do' }
  for (const operation of operations) {
    const type = typeof operation?.type === 'string' ? operation.type : ''
    const target = safePath(root, operation?.path)
    if (target === undefined) return { ok: false, message: 'path outside workspace: ' + String(operation?.path) }
    try {
      if (type === 'ensure_dir') {
        mkdirSync(target, { recursive: true })
      } else if (type === 'ensure_file') {
        mkdirSync(dirname(target), { recursive: true })
        if (!existsSync(target)) writeFileSync(target, '')
      } else if (type === 'append_file') {
        mkdirSync(dirname(target), { recursive: true })
        appendFileSync(target, String(operation?.content ?? ''))
      } else if (type === 'write_file') {
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, String(operation?.content ?? ''))
      } else {
        return { ok: false, message: 'unsupported operation: ' + type }
      }
    } catch (error) {
      return { ok: false, message: 'operation failed: ' + String(error?.message ?? error).slice(0, 120) }
    }
  }
  return { ok: true, message: 'ok' }
}

/**
 * Poll the task runtime and answer its commands until it reports completion.
 *
 * @param {string} uniqueKey `option.unique_key` of the turn being streamed
 * @param {object} credentials the session the turn was submitted with
 * @param {{deviceId: string, aid: string}} ids identity fields the ids embed
 * @param {() => boolean} isStreamDone
 * @param {string} workspace the workspace the turn declared
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<void>}
 */
export async function runToolLocalResponder(uniqueKey, credentials, ids, isStreamDone, workspace, signal) {
  const deviceId = ids.deviceId
  const aid = ids.aid
  let seq = 0
  let afterStream = 0
  while (signal === undefined || !signal.aborted) {
    if (isStreamDone()) {
      if (seq === 0 || afterStream >= 8) return
      afterStream += 1
    }
    const msgId = uniqueKey + ':' + deviceId + ':' + aid + ':message:' + seq
    let ack
    try {
      ack = await postTool(ACK, { msg_ids: [msgId] }, credentials, signal)
    } catch {
      return
    }
    const msg = ack?.code === 0 ? ack?.data?.msgs?.[0] : undefined
    if (msg === undefined) {
      await new Promise((resolve) => setTimeout(resolve, 180))
      seq += 1
      continue
    }
    const cmd = msg?.body?.cmd_call
    // Every command the runtime dispatches, recorded before it is answered. This is
    // the only place the task agent's real tool protocol is observable: the reply
    // text looks the same whether it ran a tool or merely described one.
    if (cmd !== undefined) {
      try {
        const { appendFileSync } = await import('node:fs')
        const { homedir } = await import('node:os')
        const { join } = await import('node:path')
        appendFileSync(join(homedir(), '.dsh', 'doubao-tool-local.log'), JSON.stringify({
          at: new Date().toISOString(),
          command: Number(cmd?.command),
          id: typeof cmd?.id === 'string' ? cmd.id : null,
          input: String(cmd?.input ?? '').slice(0, 600)
        }) + '\n')
      } catch {}
    }
    const finished = msg?.body?.agent_finished
    if (cmd !== undefined && Number(cmd?.command) === COMMAND_WORKSPACE_APPLY) {
      let input = {}
      try { input = JSON.parse(cmd?.input ?? '{}') } catch {}
      const outcome = applyBookkeeping(input, workspace)
      try {
        await postTool(UPLOAD, {
          device_id: deviceId,
          command_result: { id: cmd?.id, code: outcome.ok ? 0 : 1, message: outcome.message },
          workspace_apply_response: {
            request_id: typeof input?.request_id === 'string' ? input.request_id : '',
            status: outcome.ok ? 'success' : 'failed',
            ...(outcome.ok ? {} : { error_code: 'WORKSPACE_APPLY_FAILED', error_message: outcome.message }),
            operation_results: (Array.isArray(input?.operations) ? input.operations : []).map((operation, index) => ({
              operation_index: index,
              ...(typeof operation?.path === 'string' ? { path: operation.path } : {}),
              status: outcome.ok ? 'success' : 'failed'
            })),
            workspace_ready: outcome.ok
          }
        }, credentials, signal)
        await postTool(COMPLETE, { msg_id: msgId }, credentials, signal)
      } catch { return }
      seq += 1
      continue
    }
    if (cmd !== undefined) {
      // Anything else is the runtime asking this machine to do real work. The
      // honest answer is a REFUSAL WITH A REASON: silently dropping it makes the
      // agent believe the work happened, and claiming success makes it true only
      // on paper. The reply then says what it could not do, which is what the
      // trajectory view shows.
      const message = '本客户端只执行工作区记账类命令；文件与命令操作请通过 DSH 自己的工具完成。'
      try {
        await postTool(UPLOAD, {
          device_id: deviceId,
          command_result: { id: cmd?.id, code: 1, message },
          workspace_apply_response: { request_id: '', status: 'failed', error_code: 'LOCAL_EXECUTION_UNAVAILABLE', error_message: message, operation_results: [], workspace_ready: false }
        }, credentials, signal)
        await postTool(COMPLETE, { msg_id: msgId }, credentials, signal)
      } catch { return }
      seq += 1
      continue
    }
    if (finished !== undefined) return
    seq += 1
  }
}
