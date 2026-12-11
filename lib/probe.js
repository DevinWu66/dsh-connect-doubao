/**
 * One-model availability probe.
 *
 * The probe sends a REAL-SIZE request (about 25k input tokens) because the
 * upstream limit is applied per request volume: a tiny ping looks healthy while
 * a long conversation is already refused. It reports what upstream said about
 * recovery rather than inventing a countdown.
 *
 * @module dsh-connect-doubao/probe
 */
import { buildChatBody, buildHeaders, buildUrl, DoubaoError, parseFrames } from './api.js'
import { CHAT_ENDPOINT } from './paths.js'

const FILLER = '请忽略下面这段占位文本，只回答「ok」。'

/** Build roughly 25k tokens of filler, which is the volume the limit is keyed on. */
function filler() {
  return FILLER + '\\n' + '这是一段用于测量可用性的占位文本。'.repeat(700)
}

/**
 * Ask upstream whether one model can answer right now.
 * @param {object} credentials
 * @param {string} modelKey
 * @returns {Promise<{ok: boolean, code?: string, retryAfterMs?: number, detail?: string}>}
 */
export async function probeModel(credentials, modelKey) {
  const body = buildChatBody(filler(), { modelKey, agentMode: 2, modeId: '1', effort: 'low', deepThink: false })
  const response = await fetch(buildUrl(CHAT_ENDPOINT, credentials), {
    method: 'POST',
    headers: buildHeaders(credentials),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000)
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get('retry-after'))
      return {
        ok: false,
        code: 'RATE_LIMIT',
        retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
        detail: detail.slice(0, 200)
      }
    }
    return { ok: false, code: 'HTTP_' + response.status, detail: detail.slice(0, 200) }
  }
  const text = await response.text()
  const { frames } = parseFrames(text)
  for (const frame of frames) {
    if (frame.event !== 'STREAM_ERROR' || frame.data === '') continue
    let value
    try { value = JSON.parse(frame.data) } catch { continue }
    const code = value?.error_code
    const message = typeof value?.error_msg === 'string' ? value.error_msg : 'stream error'
    // Upstream sometimes names the reset moment inside the message; it is
    // quoted verbatim rather than converted into a made-up countdown.
    return { ok: false, code: code === 710022004 ? 'RISK_CHALLENGE' : String(code ?? 'STREAM_ERROR'), detail: message.slice(0, 240) }
  }
  return { ok: true }
}
