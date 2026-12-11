/**
 * The Doubao session: a browser cookie jar sealed with Windows DPAPI.
 *
 * The blob on disk is raw DPAPI ciphertext (not JSON, not base64 text). Its
 * plaintext is { savedAt, source, header, pairs }: header is the finished
 * Cookie header and pairs is the same set as [name, value] tuples.
 *
 * No login is invented here: the plugin reuses the web session a normal browser
 * sign-in produced, so the cookies, the UA and the client query params all
 * describe the same install. Mixing a web cookie with desktop client params is
 * what makes Doubao answer 710022004.
 *
 * @module dsh-connect-doubao/credentials
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { CREDENTIALS_FILE } from './paths.js'
import { activeAccount, blobPath, failoverOrder } from './accounts.js'

/** Any of these missing makes the session unusable; the rest are best-effort. */
const CORE_COOKIES = ['sessionid', 'sessionid_ss', 'sid_tt', 'uid_tt']

const CACHE_TTL_MS = 600000
const FAIL_CACHE_TTL_MS = 15000
const PS_OK = 'DSH_DPAPI_OK:'
const PS_FAIL = 'DPAPI_CALL_FAILED:'
const PS_OK_LEN = PS_OK.length
const PS_FAIL_LEN = PS_FAIL.length

let cache

function powershellPath() {
  const root = process.env.SystemRoot ?? process.env.windir ?? 'C:\\\\Windows'
  const direct = root + '\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe'
  return existsSync(direct) ? direct : 'powershell.exe'
}

/**
 * Run DPAPI Protect/Unprotect through .NET ProtectedData (current-user scope).
 * The blob travels on stdin as base64 so no quoting or length limit applies.
 * @param {'protect'|'unprotect'} mode
 * @param {Buffer} blob
 * @returns {Buffer} the transformed bytes
 */
export function dpapi(mode, blob) {
  const call = mode === 'protect' ? 'Protect' : 'Unprotect'
  const script = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Security | Out-Null',
    '$b64 = [Console]::In.ReadToEnd()',
    '$bytes = [System.Convert]::FromBase64String($b64)',
    'try {',
    '  $out = [System.Security.Cryptography.ProtectedData]::' + call + '($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    "  [Console]::Out.Write('" + PS_OK + "' + [System.Convert]::ToBase64String($out))",
    '} catch {',
    "  [Console]::Out.Write('" + PS_FAIL + "' + $_.Exception.Message)",
    '  exit 3',
    '}'
  ].join('\n')
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const result = spawnSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    input: Buffer.from(blob).toString('base64'),
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024
  })
  const text = String(result.stdout ?? '').trim()
  if (text.startsWith(PS_OK)) return Buffer.from(text.slice(PS_OK_LEN), 'base64')
  if (text.startsWith(PS_FAIL)) throw new Error(text.slice(PS_FAIL_LEN))
  throw new Error('DPAPI helper produced no usable output (status=' + String(result.status) + '): ' + String(result.stderr ?? '').slice(-300))
}

/** Seal one cookie set and return the sealed bytes (no write). */
export function sealCredentials(pairs) {
  const payload = JSON.stringify({
    savedAt: Date.now(),
    source: 'browser',
    header: [...pairs.entries()].map(([name, value]) => name + '=' + value).join('; '),
    pairs: [...pairs.entries()]
  })
  return dpapi('protect', Buffer.from(payload, 'utf8'))
}

/** Seal one cookie set to the legacy file. Throws when DPAPI refuses. */
export function saveCredentials(pairs) {
  const header = [...pairs.entries()].map(([name, value]) => name + '=' + value).join('; ')
  const payload = JSON.stringify({ savedAt: Date.now(), source: 'browser', header, pairs: [...pairs.entries()] })
  const sealed = dpapi('protect', Buffer.from(payload, 'utf8'))
  mkdirSync(dirname(CREDENTIALS_FILE()), { recursive: true })
  writeFileSync(CREDENTIALS_FILE(), sealed, { mode: 0o600 })
  cache = undefined
}

/**
 * Read the sealed session, or a diagnosis explaining why it is unusable.
 * @returns {{ok: true, credentials: object} | {ok: false, kind: string, reason: string}}
 */
/**
 * The blob path for one account id, or the legacy single-file location when no
 * account has been chosen yet.
 * @param {string|undefined} id
 */
export function credentialsFileOf(id) {
  if (id === undefined) return CREDENTIALS_FILE()
  try {
    return blobPath(id)
  } catch {
    return CREDENTIALS_FILE()
  }
}

/**
 * Read one sealed session by account id (default: the active account).
 * @param {string} [id]
 */
export function readAccountCredentials(id) {
  const chosen = id ?? activeAccount()?.id
  return readCredentials(credentialsFileOf(chosen))
}

export function readCredentials(file = CREDENTIALS_FILE()) {
  let sealed
  try {
    sealed = readFileSync(file)
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { ok: false, kind: 'missing', reason: '还没有豆包登录态：运行 dsh-connect-doubao login 扫码一次。' }
    }
    return { ok: false, kind: 'dpapi', reason: '本机保存的会话读不出来（' + String(error?.message ?? error) + '），请重新登录。' }
  }
  let parsed
  try {
    parsed = JSON.parse(dpapi('unprotect', sealed).toString('utf8'))
  } catch (error) {
    return { ok: false, kind: 'dpapi', reason: '本机保存的会话无法解密（' + String(error?.message ?? error) + '），请重新登录。' }
  }
  if (typeof parsed?.header !== 'string' || !Array.isArray(parsed?.pairs)) {
    return { ok: false, kind: 'dpapi', reason: '本机保存的会话格式损坏，请重新登录。' }
  }
  const pairs = new Map()
  for (const entry of parsed.pairs) {
    if (!Array.isArray(entry) || entry.length !== 2) continue
    const [name, value] = entry
    if (typeof name === 'string' && name !== '' && typeof value === 'string') pairs.set(name, value)
  }
  const missing = CORE_COOKIES.filter((name) => !pairs.get(name))
  if (missing.length > 0) {
    return { ok: false, kind: 'incomplete', reason: '登录态不完整（缺少 ' + missing.join(', ') + '），请重新登录。' }
  }
  return { ok: true, credentials: { ok: true, header: parsed.header, pairs } }
}

/**
 * The session most callers want: cached, and never throwing.
 * @param {{force?: boolean}} [options]
 */
export function loadCredentials(options = {}) {
  const now = Date.now()
  if (!options.force && cache !== undefined && now - cache.at < cache.ttlMs) return cache.credentials
  const read = readAccountCredentials(options.accountId)
  const credentials = read.ok ? read.credentials : { ok: false, header: '', pairs: new Map(), reason: read.reason }
  if (read.ok) cache = { at: now, credentials, ttlMs: CACHE_TTL_MS }
  else if (read.kind === 'dpapi') cache = { at: now, credentials, ttlMs: FAIL_CACHE_TTL_MS }
  else cache = undefined
  return credentials
}

/** Every account whose blob currently decrypts, active first. */
export function usableAccounts() {
  const out = []
  for (const id of failoverOrder()) {
    const read = readAccountCredentials(id)
    if (read.ok) out.push({ id, credentials: read.credentials })
  }
  return out
}

export function hasCredentials() {
  return loadCredentials().ok
}

export function invalidateCredentials() {
  cache = undefined
}

export function clearCredentials() {
  cache = undefined
  try {
    unlinkSync(CREDENTIALS_FILE())
  } catch {}
}

/**
 * Absolute expiry of the session, read from the sid_guard cookie:
 * sessionid|issued_epoch|ttl_seconds|"Mon, 07 Dec 2026 ...". The TTL is absolute
 * rather than sliding, so this instant is the real deadline.
 * @param {Map<string,string>} pairs
 * @returns {number|null} epoch milliseconds, or null when unknown
 */
export function sessionExpiry(pairs) {
  const raw = pairs.get('sid_guard')
  if (raw === undefined) return null
  const parts = raw.replace(/%7C/gi, '|').replace(/%2C/gi, ',').replace(/%3A/gi, ':').split('|')
  if (parts.length < 3) return null
  const issued = Number(parts[1])
  const ttl = Number(parts[2])
  if (!Number.isFinite(issued) || !Number.isFinite(ttl) || issued <= 0) return null
  return (issued + ttl) * 1000
}