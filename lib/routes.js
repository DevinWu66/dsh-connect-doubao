/**
 * The plugin's HTTP surface: status, login, quota and settings.
 *
 * Every handler refuses a request whose Host or Origin does not name the
 * address the connection actually landed on, so a hostile tab cannot read the
 * session or make the user's browser open a sign-in window.
 *
 * @module dsh-connect-doubao/routes
 */
import { signIn } from './login.js'
import { loadCredentials, readAccountCredentials, sessionExpiry, clearCredentials, invalidateCredentials } from './credentials.js'
import { hasCapturedIdentity } from './fingerprint.js'
import { buildHeaders, buildUrl, quotaViewOf } from './api.js'
import { QUOTA_ENDPOINT, ROUTE_BASE } from './paths.js'
import { readSettings, writeSetting } from './store.js'
import { activeAccount, listAccounts, removeAccount, setActiveAccount, addAccount } from './accounts.js'
import { sealCredentials } from './credentials.js'
import { catalogSource, currentModels, refreshCatalog } from './catalog.js'
import { perModelRate, rateView, recordMeasurement } from './metrics.js'

export const STATUS_PATH = ROUTE_BASE + '/status'
export const LOGIN_PATH = ROUTE_BASE + '/login'
export const QUOTA_PATH = ROUTE_BASE + '/quota'
export const SETTINGS_PATH = ROUTE_BASE + '/settings'
export const MODELS_PATH = ROUTE_BASE + '/models'
export const ACCOUNTS_PATH = ROUTE_BASE + '/accounts'
export const PROBE_PATH = ROUTE_BASE + '/probe'
export const VERIFY_PATH = ROUTE_BASE + '/verify'
export const RATE_PATH = ROUTE_BASE + '/rate'
export const SPEED_PATH = ROUTE_BASE + '/speed'

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store'
  })
  res.end(body)
}

function isLocalHostname(hostname) {
  const host = String(hostname ?? '').toLowerCase().replace(/\.$/, '')
  return host === 'localhost' || host === '::1' || host === '[::1]' || /^127\./.test(host)
}

function hostOf(value) {
  if (typeof value !== 'string' || value === '') return undefined
  try {
    return new URL(value.includes('://') ? value : 'http://' + value).hostname
  } catch {
    return undefined
  }
}

/**
 * Gate one request: the Host must name this listener and, when present, the
 * Origin must be local too. A missing Origin is a non-browser client (curl,
 * the plugin's own fetch) and is allowed.
 */
function guard(req, res, options = {}) {
  const socketHost = req.socket?.localAddress
  const host = hostOf(req.headers.host)
  if (host === undefined) {
    sendJson(res, 403, { error: 'host-missing' })
    return false
  }
  if (!isLocalHostname(host) && host !== socketHost) {
    sendJson(res, 403, { error: 'host-not-trusted' })
    return false
  }
  const origin = req.headers.origin
  if (typeof origin === 'string' && origin !== '') {
    if (req.headers['sec-fetch-site'] === 'cross-site') {
      sendJson(res, 403, { error: 'origin-not-trusted' })
      return false
    }
    const originHost = hostOf(origin)
    if (originHost === undefined || (!isLocalHostname(originHost) && originHost !== socketHost)) {
      sendJson(res, 403, { error: 'origin-not-trusted' })
      return false
    }
  }
  if (options.write === true && req.headers['x-dsh-doubao-write'] === undefined) {
    sendJson(res, 403, { error: 'missing-write-header' })
    return false
  }
  return true
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 1024 * 1024) throw new Error('request body too large')
    chunks.push(chunk)
  }
  if (size === 0) return undefined
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

/** Route ids the host currently answers with, or undefined when it cannot say. */
function safeProviders(read) {
  try {
    const list = read()
    return Array.isArray(list) ? list.map((entry) => ({ id: entry.id, name: entry.name })) : undefined
  } catch {
    return undefined
  }
}

function safeMessage(error) {
  return String(error?.message ?? error).slice(0, 200)
}

/** The session/state view the card renders. */
export function statusView(extra = {}) {
  const credentials = loadCredentials()
  const expiresAt = credentials.ok ? sessionExpiry(credentials.pairs) : null
  return {
    ok: true,
    signedIn: credentials.ok,
    expiresAt,
    daysLeft: expiresAt === null ? null : Math.max(0, Math.round((expiresAt - Date.now()) / 86400000)),
    detail: credentials.ok ? null : String(credentials.reason ?? '未登录'),
    capturedIdentity: hasCapturedIdentity(),
    riskCooldownMs: typeof extra.risk === 'function' ? extra.risk() : 0,
    catalogSource: catalogSource(),
    models: currentModels().length,
    settings: readSettings(),
    ...typeof extra.providers !== 'function' ? {} : { providers: safeProviders(extra.providers) }
  }
}

/**
 * Register every route. Returns one disposer for the whole set.
 * @param {{webServer: {register: Function}}} ctx
 * @param {{onChanged?: () => void}} [deps]
 */
export function registerRoutes(ctx, deps = {}) {
  const disposers = []
  const add = (route) => {
    disposers.push(ctx.webServer.register(route))
  }

  add({
    kind: 'exact',
    path: STATUS_PATH,
    handler: async (req, res) => {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'method not allowed' })
      if (!guard(req, res)) return
      try {
        sendJson(res, 200, statusView(deps))
      } catch (error) {
        sendJson(res, 500, { ok: false, error: safeMessage(error) })
      }
    }
  })

  add({
    kind: 'exact',
    path: RATE_PATH,
    handler: async (req, res) => {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'method not allowed' })
      if (!guard(req, res)) return
      // Read-only and cheap: the numbers come from timestamps the shim already
      // recorded, so the composer can poll this while an answer streams.
      try {
        sendJson(res, 200, { ok: true, rate: rateView(), models: perModelRate() })
      } catch (error) {
        sendJson(res, 500, { ok: false, error: safeMessage(error) })
      }
    }
  })

  add({
    kind: 'exact',
    path: SPEED_PATH,
    handler: async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' })
      if (!guard(req, res, { write: true })) return
      try {
        const body = await readJsonBody(req)
        const wanted = body?.model === undefined || body.model === null ? '0' : String(body.model)
        const credentials = loadCredentials()
        if (!credentials.ok) return sendJson(res, 200, { ok: false, model: wanted, detail: credentials.reason })
        // One short turn per press: a speed measurement spends real credits, so it is
        // never a background sweep unless the caller asks for one model at a time.
        const { measureModel } = await import('./rate-probe.js')
        const result = await measureModel(credentials, wanted)
        if (result.ok === true) recordMeasurement(wanted, { tps: result.tps, ttftMs: result.ttftMs, tokens: result.tokens })
        return sendJson(res, 200, Object.assign({ model: wanted }, result))
      } catch (error) {
        return sendJson(res, 500, { ok: false, detail: safeMessage(error) })
      }
    }
  })

  add({
    kind: 'exact',
    path: LOGIN_PATH,
    handler: async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' })
      if (!guard(req, res, { write: true })) return
      try {
        invalidateCredentials()
        const result = await signIn()
        deps.onChanged?.()
        sendJson(res, 200, { ok: result.ok, message: result.message })
      } catch (error) {
        sendJson(res, 500, { ok: false, message: safeMessage(error) })
      }
    }
  })

  add({
    kind: 'exact',
    path: QUOTA_PATH,
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' })
      if (!guard(req, res, { write: req.method === 'POST' })) return
      // ?account=<id> reads one account's quota, which is what the account rows
      // show. Without it the response describes the active account.
      const wanted = new URL(req.url ?? '/', 'http://x').searchParams.get('account')
      const credentials = wanted === null ? loadCredentials() : readAccountCredentials(wanted)
      if (!credentials.ok) return sendJson(res, 200, { ok: false, signedIn: false, account: wanted, detail: credentials.reason })
      try {
        const response = await fetch(buildUrl(QUOTA_ENDPOINT, credentials), {
          method: 'POST',
          headers: buildHeaders(credentials),
          body: '{}',
          signal: AbortSignal.timeout(15000)
        })
        const payload = await response.json().catch(() => null)
        const view = quotaViewOf(payload)
        sendJson(res, 200, { ok: view !== null, account: wanted, quota: view, httpStatus: response.status })
      } catch (error) {
        sendJson(res, 200, { ok: false, error: safeMessage(error) })
      }
    }
  })

  add({
    kind: 'exact',
    path: MODELS_PATH,
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' })
      if (!guard(req, res, { write: req.method === 'POST' })) return
      try {
        const credentials = loadCredentials()
        const models = await refreshCatalog(credentials, { force: req.method === 'POST' })
        if (req.method === 'POST') deps.onChanged?.()
        sendJson(res, 200, { ok: true, source: catalogSource(), models })
      } catch (error) {
        sendJson(res, 500, { ok: false, error: safeMessage(error) })
      }
    }
  })

  add({
    kind: 'exact',
    path: ACCOUNTS_PATH,
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'DELETE') {
        return sendJson(res, 405, { error: 'method not allowed' })
      }
      if (!guard(req, res, { write: req.method !== 'GET' })) return
      try {
        if (req.method === 'GET') {
          return sendJson(res, 200, { ok: true, ...listAccounts() })
        }
        const body = await readJsonBody(req)
        const action = body?.action
        if (action === 'activate') {
          setActiveAccount(String(body.id ?? ''))
          invalidateCredentials()
          deps.onChanged?.()
          return sendJson(res, 200, { ok: true, ...listAccounts() })
        }
        if (action === 'remove') {
          removeAccount(String(body.id ?? ''))
          invalidateCredentials()
          deps.onChanged?.()
          return sendJson(res, 200, { ok: true, ...listAccounts() })
        }
        if (action === 'test') {
          // A real-volume turn, because the limit is keyed on request size: a tiny
          // ping reports healthy while a long conversation is already refused.
          const wanted = String(body.id ?? '')
          const credentials = readAccountCredentials(wanted)
          if (!credentials.ok) return sendJson(res, 200, { ok: false, id: wanted, detail: credentials.reason })
          try {
            const { probeModel } = await import('./probe.js')
            const result = await probeModel(credentials, '0')
            return sendJson(res, 200, { ok: result.ok === true, id: wanted, code: result.code, detail: result.detail })
          } catch (error) {
            return sendJson(res, 200, { ok: false, id: wanted, detail: safeMessage(error) })
          }
        }
        if (action === 'import') {
          const pairs = Array.isArray(body.pairs) ? body.pairs : undefined
          if (pairs === undefined) return sendJson(res, 400, { error: 'pairs is required' })
          const map = new Map()
          for (const entry of pairs) {
            if (Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && typeof entry[1] === 'string') {
              map.set(entry[0], entry[1])
            }
          }
          if (map.size === 0) return sendJson(res, 400, { error: 'no usable cookie pairs' })
          const created = addAccount(sealCredentials(map), { label: typeof body.label === 'string' ? body.label : undefined })
          invalidateCredentials()
          deps.onChanged?.()
          return sendJson(res, 200, { ok: true, created, ...listAccounts() })
        }
        return sendJson(res, 400, { error: 'unknown action: ' + String(action) })
      } catch (error) {
        sendJson(res, 500, { ok: false, error: safeMessage(error) })
      }
    }
  })

  /**
   * Open a real browser for the human part of a risk challenge.
   *
   * This is the only route that intentionally leaves a window open and blocks
   * until the user acts, so it is a WRITE (it can rotate the session) and it
   * reports what it actually observed instead of assuming success.
   */
  add({
    kind: 'exact',
    path: VERIFY_PATH,
    handler: async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' })
      if (!guard(req, res, { write: true })) return
      try {
        const { verifyChallenge } = await import('./verify.js')
        const result = await verifyChallenge()
        if (result.ok === true) {
          const { clearRisk } = await import('./risk.js')
          clearRisk()
          deps.onChanged?.()
        }
        sendJson(res, 200, result)
      } catch (error) {
        sendJson(res, 500, { ok: false, message: safeMessage(error) })
      }
    }
  })

  add({
    kind: 'exact',
    path: PROBE_PATH,
    handler: async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' })
      if (!guard(req, res, { write: true })) return
      const body = await readJsonBody(req)
      const key = typeof body?.model === 'string' && body.model !== '' ? body.model : undefined
      if (key === undefined) return sendJson(res, 400, { error: 'model is required' })
      const credentials = loadCredentials()
      if (!credentials.ok) return sendJson(res, 200, { ok: false, code: 'SIGNED_OUT', detail: credentials.reason })
      const started = Date.now()
      try {
        const { probeModel } = await import('./probe.js')
        const result = await probeModel(credentials, key)
        sendJson(res, 200, { ok: result.ok, model: key, ms: Date.now() - started, ...result })
      } catch (error) {
        sendJson(res, 200, { ok: false, model: key, ms: Date.now() - started, code: 'ERROR', detail: safeMessage(error) })
      }
    }
  })

  add({
    kind: 'exact',
    path: SETTINGS_PATH,
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' })
      if (!guard(req, res, { write: req.method === 'POST' })) return
      if (req.method === 'GET') return sendJson(res, 200, { ok: true, value: readSettings() })
      try {
        const body = await readJsonBody(req)
        const field = body?.field
        const value = body?.value
        if (typeof field !== 'string') return sendJson(res, 400, { error: 'field is required' })
        // One table drives validation: adding a switch must not need a second
        // edit here, and a field the store accepts can never be rejected as
        // unknown (that mismatch made three of the switches unwritable).
        const validators = {
          enabledModelIds: (input) => Array.isArray(input) && input.every((entry) => typeof entry === 'string'),
          defaultModel: (input) => typeof input === 'string' && input !== '',
          // Only the levels the picker offers: a stored unknown id would fail the request
      // later with a message that names the model, not the setting that caused it.
      effort: (input) => typeof input === 'string' && ['off', 'minimal', 'low', 'mid', 'medium', 'high', 'xhigh', 'max'].includes(input),
          deepThink: (input) => typeof input === 'boolean',
          toolEmulation: (input) => typeof input === 'boolean',
          imageTool: (input) => typeof input === 'boolean',
          webSearch: (input) => typeof input === 'boolean',
          sidebarPanel: (input) => typeof input === 'boolean',
          sendSystemPrompt: (input) => typeof input === 'boolean',
          systemPromptFilter: (input) => typeof input === 'boolean',
          systemPromptMode: (input) => input === 'brief' || input === 'sanitized' || input === 'raw' || input === 'off',
          contextWindow: (input) => Number.isInteger(input) && input > 0,
          maxTokens: (input) => Number.isInteger(input) && input > 0
        }
        const validate = validators[field]
        if (validate === undefined) return sendJson(res, 400, { error: 'unknown field: ' + field })
        if (!validate(value)) return sendJson(res, 400, { error: 'invalid value for ' + field })
        const next = writeSetting(field, value)
        deps.onChanged?.()
        sendJson(res, 200, { ok: true, value: next })
      } catch (error) {
        sendJson(res, 500, { ok: false, error: safeMessage(error) })
      }
    }
  })

  return () => {
    for (const dispose of disposers.splice(0)) {
      try { dispose() } catch {}
    }
  }
}