/**
 * The Doubao DESKTOP client's own identity, read from its on-disk profile.
 *
 * Why not the web session: upstream splits callers into two products, and
 * 「工作任务」 (`agent_mode: 1`) is only served to the desktop one. Measured with
 * the same body and model:
 *
 *   web identity      → chat agent, ~3.5 KB of drawing (4 circles, 6 paths)
 *   desktop identity  → Agent-GeneralTask, ~15 KB of drawing (19 circles, 31 paths)
 *
 * Why the client's own files: a web cookie wearing desktop parameters is exactly
 * what the risk layer flags (710022004, `decision.type: "verify"`). Reusing the
 * client's real cookies AND its real device id is not a costume — it is the
 * same install the account is already signed into, so the identity matches.
 *
 * Cookie decryption: Chromium stores AES-256-GCM blobs prefixed with `v10`, keyed
 * by an AES key that is itself DPAPI-sealed in `Local State`. The plaintext is
 * NOT the cookie value: Chromium prepends SHA-256(host_key) to bind the cookie
 * to its domain. Leaving that in makes every value look like binary noise, which
 * is why a naive reader appears to work (it decrypts) yet produces garbage.
 *
 * @module dsh-connect-doubao/desktop-client
 */
import { copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { createDecipheriv, createHash } from 'node:crypto'

// `node:sqlite` is only reachable through `import` here: this file is ESM and
// has no `require`. Loading it at module scope also means a Node build without
// the module fails once, at import, instead of every time a turn starts.
const { DatabaseSync } = await import('node:sqlite').catch(() => ({ DatabaseSync: undefined }))

/** Where the desktop client keeps its Chromium profile on this platform. */
function userDataCandidates() {
  const home = homedir()
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')
    return [join(local, 'Doubao', 'User Data'), join(local, 'Doubao', 'User Data', 'Default')]
  }
  if (process.platform === 'darwin') return [join(home, 'Library', 'Application Support', 'Doubao')]
  return [join(home, '.config', 'Doubao'), join(home, '.config', 'doubao')]
}

/** The first candidate that actually contains a cookie database. */
function userDataDir() {
  for (const dir of userDataCandidates()) {
    for (const cookies of [join(dir, 'Network', 'Cookies'), join(dir, 'Default', 'Network', 'Cookies'), join(dir, 'Cookies')]) {
      if (existsSync(cookies)) return dir
    }
  }
  return undefined
}

/**
 * Unseal the AES key Chromium keeps in `Local State`.
 *
 * Windows wraps it with DPAPI for the current user, which Node cannot call
 * directly; PowerShell is the shortest path that needs no native module.
 * @param {string} dir the resolved user-data directory
 * @returns {Buffer|undefined}
 */
function masterKey(dir) {
  const statePath = join(dir, 'Local State')
  if (!existsSync(statePath)) return undefined
  const encrypted = JSON.parse(readFileSync(statePath, 'utf8'))?.os_crypt?.encrypted_key
  if (typeof encrypted !== 'string') return undefined
  const raw = Buffer.from(encrypted, 'base64')
  // The prefix is the five bytes "DPAPI", not three — reading three compared
  // "DPA" against "DPAPI", never matched, and handed the sealed blob to DPAPI
  // WITH its own header still attached, which is what made every read fail.
  const blob = raw.subarray(0, 5).toString('latin1') === 'DPAPI' ? raw.subarray(5) : raw
  if (process.platform !== 'win32') return blob.length === 32 ? blob : undefined
  const script = [
    'Add-Type -AssemblyName System.Security',
    '$b=[Convert]::FromBase64String("' + blob.toString('base64') + '")',
    '$p=[System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Convert]::ToBase64String($p)'
  ].join('; ')
  try {
    return Buffer.from(execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim(), 'base64')
  } catch {
    return undefined
  }
}

/**
 * Decrypt one `v10` cookie blob, dropping Chromium's domain binding.
 * @param {Buffer} blob
 * @param {Buffer} key
 * @param {string} host
 * @returns {string|undefined}
 */
function decryptCookie(blob, key, host) {
  if (blob.subarray(0, 3).toString('latin1') !== 'v10') return undefined
  const payload = blob.subarray(3)
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, 12))
    decipher.setAuthTag(payload.subarray(payload.length - 16))
    const plain = Buffer.concat([decipher.update(payload.subarray(12, payload.length - 16)), decipher.final()])
    const bound = createHash('sha256').update(host).digest()
    const value = plain.length >= 32 && plain.subarray(0, 32).equals(bound) ? plain.subarray(32) : plain
    return value.toString('utf8')
  } catch {
    return undefined
  }
}

/**
 * The client's own device id.
 *
 * It is not in the cookie jar: the desktop build keeps it in Chromium's
 * Local Storage, and THAT number is what upstream compares a task turn
 * against. Substituting the reference install's id (2697515174213273) makes
 * the request look like a different machine than the one holding the cookie,
 * which the risk layer answers with 710022004 — measured, repeatedly.
 * @param {string} dir the resolved user-data directory
 * @param {Map<string,string>} pairs decoded cookies, used as a fallback
 * @returns {string|undefined}
 */
function deviceIdOf(dir, pairs) {
  for (const key of ['web_id', 'internal_webid', 'device_id']) {
    const value = pairs.get(key)
    if (typeof value === 'string' && /^[0-9]{10,25}$/.test(value)) return value
  }
  // Chromium puts Local Storage under the PROFILE directory, not the user-data
  // root: `User Data/Default/Local Storage`. Looking only at the root finds
  // nothing and silently falls back to an empty id, which upstream then reads
  // as "a different machine" — the exact mismatch this file exists to avoid.
  const store = [join(dir, 'Default', 'Local Storage', 'leveldb'), join(dir, 'Local Storage', 'leveldb')].find((p) => existsSync(p))
  if (store === undefined) return undefined
  const seen = new Map()
  try {
    for (const name of readdirSync(store)) {
      if (!name.endsWith('.ldb') && !name.endsWith('.log')) continue
      const text = readFileSync(join(store, name)).toString('latin1')
      // LevelDB stores the key and its value as adjacent records; the separator
      // between them is a control byte, so the pattern allows any of them rather
      // than insisting on JSON. Which KEY it was matters: `device_id` is the
      // machine id the task runtime is resolved by, while `web_id` is a 19-digit
      // page id that changes per session. Ranking by frequency alone picked a
      // web_id, which is not the field to send.
      // `user_unique_id` / `client_device_info` are the MACHINE's ids; `web_id` is a
      // per-session page id that merely sits next to them in the same record.
      // LevelDB truncates keys with control bytes: `user_unique_id` shows up as
      // `user_unique_` followed by non-digits, so the key is matched loosely and
      // ranked by what it MEANS rather than by spelling.
      for (const match of text.matchAll(/(user_unique_|client_device_info|device_?id|tea_uuid|web_id)[^0-9]{0,16}([0-9]{10,25})/g)) {
        const rank = /^(user_unique_|client_device_info)$/.test(match[1]) ? 4
          : /device/.test(match[1]) ? 3
          : match[1] === 'tea_uuid' ? 2
          : 0
        const value = match[2]
        const entry = seen.get(value) ?? { count: 0, rank: 0 }
        seen.set(value, { count: entry.count + 1, rank: Math.max(entry.rank, rank) })
      }
    }
  } catch { return undefined }
  if (seen.size === 0) return undefined
  // Key specificity first, then frequency, then the 15-digit shape the machine id
  // actually has in this build.
  const ranked = [...seen.entries()].sort((left, right) => {
    if (right[1].rank !== left[1].rank) return right[1].rank - left[1].rank
    if (right[1].count !== left[1].count) return right[1].count - left[1].count
    return Math.abs(left[0].length - 15) - Math.abs(right[0].length - 15)
  })
  return ranked.length === 0 ? undefined : ranked[0][0]
}

let cached

/**
 * The desktop client's cookie header and device id, or undefined when the client
 * is not installed, not signed in, or its key cannot be unsealed.
 *
 * `deviceId` is the field that actually decides the outcome: with the reference
 * install's id the same request is answered 710022004, while this machine's own
 * id is answered normally. Nothing about the request changes but that number.
 * @returns {{header: string, pairs: Map<string,string>, deviceId: string}|undefined}
 */
export function desktopClientIdentity() {
  if (cached !== undefined) return cached
  cached = undefined
  const dir = userDataDir()
  if (dir === undefined) return undefined
  const key = masterKey(dir)
  if (key === undefined) return undefined
  if (DatabaseSync === undefined) return undefined
  const cookiesPath = [join(dir, 'Network', 'Cookies'), join(dir, 'Default', 'Network', 'Cookies'), join(dir, 'Cookies')].find((p) => existsSync(p))
  if (cookiesPath === undefined) return undefined
  const pairs = new Map()
  // The running client holds its cookie store open, so opening it in place fails
  // with `unable to open database file`. That failure used to be swallowed as
  // `undefined`, which is why the device id silently fell back to the frozen
  // constant and every task turn looked like a different machine. A copy is the
  // only way in while the app is running.
  const workingCopy = join(tmpdir(), 'dsh-doubao-cookies-' + process.pid + '.sqlite')
  try {
    copyFileSync(cookiesPath, workingCopy)
  } catch {
    // The client locks the file while it runs, so the cookie jar is simply not
    // readable. The DEVICE ID does not need it — that lives in Local Storage,
    // which is still readable — and the id is the field that decides whether a
    // task turn is served. Returning the id alone still fixes the mismatch.
    const onlyId = deviceIdOf(dir, new Map())
    if (typeof onlyId === 'string' && onlyId !== '') {
      cached = { header: '', pairs: new Map(), deviceId: onlyId }
      return cached
    }
    return undefined
  }
  try {
    const db = new DatabaseSync(workingCopy, { readOnly: true })
    for (const row of db.prepare('SELECT host_key, name, value, encrypted_value FROM cookies').all()) {
      const host = String(row.host_key)
      if (!host.includes('doubao')) continue
      const plain = decryptCookie(Buffer.from(row.encrypted_value), key, host)
      const value = plain !== undefined && /^[ -~]+$/.test(plain) ? plain : (typeof row.value === 'string' && row.value !== '' ? row.value : undefined)
      if (value !== undefined) pairs.set(String(row.name), value)
    }
    db.close?.()
  } catch { return undefined }
  if (!pairs.has('sessionid')) return undefined
  const header = [...pairs].map(([name, value]) => name + '=' + value).join('; ')
  const deviceId = deviceIdOf(dir, pairs) ?? ''
  cached = { header, pairs, deviceId: String(deviceId) }
  return cached
}

export function clearDesktopClientCache() {
  cached = undefined
}
