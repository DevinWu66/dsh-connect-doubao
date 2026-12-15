/**
 * A request shaped the way the DESKTOP client shapes one.
 *
 * Why this exists next to `page-transport`: upstream splits callers into two
 * products by the query string, and 「工作任务」 (`agent_mode: 1`) is served only
 * to the desktop one. Measured with the same model and prompt:
 *
 *   web identity      → chat agent, ~3.5 KB of drawing (4 circles, 6 paths)
 *   desktop identity  → Agent-GeneralTask, ~15 KB (19 circles, 31 paths)
 *
 * The desktop identity also does not need `a_bogus`: that signature exists to
 * make a browser-shaped request look like the page's own fetch, and a request
 * declaring `client_platform: pc_client` is not held to it.
 *
 * Why `node:https` and not global `fetch`: undici applies a 300 s header
 * timeout that no `AbortSignal` can extend, while a task turn legitimately
 * runs for minutes before its first byte.
 *
 * Why the `tool_local` responder rides along: a task turn does not end on the
 * model's text alone. `Agent-GeneralTask` dispatches local workspace commands
 * and waits for this side to answer them; an unanswered runtime ends the
 * stream with `712010202 参数错误`, which reads like a malformed request.
 *
 * @module dsh-connect-doubao/desktop-fetch
 */
import { request } from 'node:https'
import { randomUUID } from 'node:crypto'
import { buildHeaders } from './api.js'
import { CHAT_ENDPOINT, DESKTOP_QUERY } from './paths.js'
import { desktopClientIdentity } from './desktop-client.js'
import { runToolLocalResponder } from './tool-local.js'

/**
 * Stream one chat body over the desktop identity.
 *
 * Frames are handed over one at a time, exactly like the page transport, so the
 * shim's parser and meter need no second code path.
 * @param {string} bodyJson the request body, already serialized
 * @param {(text: string) => void} onChunk called with each raw frame block
 * @param {AbortSignal|undefined} signal caller cancellation
 * @param {object} credentials the sealed web session (fallback identity)
 * @param {number} [timeoutMs] whole-request budget; task turns run for minutes
 * @returns {Promise<{status: number}>}
 */
export async function chatDesktop(bodyJson, onChunk, signal, credentials, timeoutMs = 420000) {
  // Which identity carries the turn — measured, not assumed:
  //
  //   web cookies + DESKTOP_QUERY (reference ids)  → 200, Agent-GeneralTask,
  //                                                  a full 15 KB answer
  //   desktop client's own cookies + its device id → 710022004 every time
  //   desktop cookies + desktop UA + desktop id    → 710022004 every time
  //
  // The second and third look 'more authentic' and are strictly worse: the risk
  // layer compares the cookie's origin against the identity's ids, and a web
  // cookie claiming a desktop install is the mismatch it looks for. The working
  // combination is the one a captured desktop request actually carries, so the
  // frozen ids stay and the client's own session is NOT borrowed.
  // The SESSION and the DEVICE ID come from different places, and that asymmetry
  // is the whole answer to a task turn being refused:
  //
  //   cookie      web session (QR login). Using the client's cookie as well
  //               changes nothing measurable.
  //   device_id   must be THIS machine's, not a frozen capture. Swapping only
  //               `device_id`/`tea_uuid`/`fp` back to the old frozen value turned
  //               a 14,864-byte Agent-GeneralTask turn into a 1,053-byte empty
  //               stream, while web_id, versions and workspace were all free to
  //               change. Measured 2026-12-12 with a captured desktop request.
  //
  // So the id is read from the client's own storage on every call, and the old
  // frozen constant in DESKTOP_QUERY is only a fallback for a machine where the
  // client is not installed at all.
  const client = desktopClientIdentity()
  const session = process.env.DSH_DOUBAO_CLIENT_IDENTITY === '1' && client !== undefined
    ? { pairs: client.pairs, header: client.header }
    : credentials
  const deviceId = client === undefined ? '' : client.deviceId
  const params = new URLSearchParams({ ...DESKTOP_QUERY, web_tab_id: randomUUID() })
  if (deviceId !== '') {
    // The device id must be the client's own. Substituting another install's id
    // is exactly the mismatch that answers 710022004 with decision.type verify.
    params.set('device_id', deviceId)
    params.set('tea_uuid', deviceId)
    params.set('web_id', deviceId)
    params.set('fp', 'verify_' + deviceId)
  }
  const msToken = session?.pairs?.get?.('msToken')
  if (typeof msToken === 'string' && msToken !== '') params.set('msToken', msToken)

  // The responder's command ids are built from `option.unique_key`, so they are
  // known before the first frame and the poll can start immediately — the
  // runtime may dispatch a command before it emits any text.
  let uniqueKey
  let workspace
  try {
    const parsed = JSON.parse(bodyJson)
    if (typeof parsed?.option?.unique_key === 'string') uniqueKey = parsed.option.unique_key
    const task = parsed?.option?.general_task_param
    if (typeof task?.client_option?.workspace === 'string') workspace = task.client_option.workspace
  } catch {}

  let streamDone = false
  let responder
  if (uniqueKey !== undefined && workspace !== undefined && deviceId !== '') {
    responder = runToolLocalResponder(uniqueKey, session, { deviceId, aid: DESKTOP_QUERY.aid }, () => streamDone, workspace, signal).catch(() => {})
  }
  try {
    return await post()
  } finally {
    streamDone = true
    if (responder !== undefined) {
      await Promise.race([responder, new Promise((resolve) => setTimeout(resolve, 4000))])
    }
  }

  /** Send the body and stream its frames back. */
  function post() {
    const url = new URL(CHAT_ENDPOINT)
    const headers = buildHeaders(session)
    const payload = Buffer.from(bodyJson, 'utf8')
    return new Promise((resolve, reject) => {
      const req = request({
        protocol: url.protocol,
        hostname: url.hostname,
        path: url.pathname + '?' + params.toString(),
        method: 'POST',
        headers: { ...headers, 'content-length': String(payload.length) }
      }, (res) => {
        const status = res.statusCode ?? 0
        if (status >= 400) {
          let detail = ''
          res.setEncoding('utf8')
          res.on('data', (piece) => { if (detail.length < 400) detail += piece })
          res.on('end', () => reject(new Error('豆包任务请求失败 HTTP ' + status + '：' + detail.slice(0, 200))))
          return
        }
        const decoder = new TextDecoder()
        let buffer = ''
        const flush = (end) => {
          let at = buffer.search(/\r?\n\r?\n/)
          while (at >= 0) {
            const block = buffer.slice(0, at)
            buffer = buffer.slice(at).replace(/^\r?\n\r?\n/, '')
            if (block !== '') onChunk(block)
            at = buffer.search(/\r?\n\r?\n/)
          }
          if (end && buffer !== '') { onChunk(buffer); buffer = '' }
        }
        res.on('data', (chunk) => { buffer += decoder.decode(chunk, { stream: true }); flush(false) })
        res.on('end', () => { flush(true); resolve({ status }) })
        res.on('error', reject)
      })
      req.setTimeout(timeoutMs, () => { req.destroy(new Error('豆包任务请求超时（' + Math.round(timeoutMs / 1000) + ' 秒）')) })
      req.on('error', reject)
      if (signal !== undefined) {
        if (signal.aborted) { req.destroy(new Error('aborted')); return }
        signal.addEventListener('abort', () => req.destroy(new Error('aborted')), { once: true })
      }
      req.end(payload)
    })
  }
}
