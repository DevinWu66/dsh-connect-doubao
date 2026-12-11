/**
 * The web-request identity: UA, Referer, sec-ch-ua and the client query params.
 *
 * Doubao compares a request against the session it belongs to. A web cookie sent
 * with desktop client params is the classic 710022004 trigger, so every request
 * here reuses the exact identity the login captured from the real page.
 *
 * @module dsh-connect-doubao/fingerprint
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { FALLBACK_QUERY, FALLBACK_UA, FINGERPRINT_FILE } from './paths.js'

/** Per-request parameters that must never be replayed from a capture. */
const VOLATILE = new Set(['mstoken', 'ms_token', 'a_bogus', 'x-bogus', '_signature', 'web_tab_id'])

let cached

/**
 * Drop volatile parameters from a captured query string or object.
 * @param {string|URLSearchParams|Record<string,string>} input
 * @returns {Record<string,string>}
 */
export function sanitizeQuery(input) {
  const source = typeof input === 'string'
    ? [...new URLSearchParams(input).entries()]
    : input instanceof URLSearchParams
      ? [...input.entries()]
      : Object.entries(input ?? {})
  const out = {}
  for (const [rawKey, value] of source) {
    const key = String(rawKey).trim()
    if (key === '' || value === '' || value === undefined || value === null) continue
    if (VOLATILE.has(key.toLowerCase())) continue
    out[key] = String(value)
  }
  return out
}

export function loadFingerprint() {
  if (cached !== undefined) return cached
  try {
    const parsed = JSON.parse(readFileSync(FINGERPRINT_FILE(), 'utf8'))
    cached = parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    cached = null
  }
  return cached
}

/**
 * Persist one captured identity.
 * @param {{userAgent?: string, referer?: string, secChUa?: string, query?: object}} record
 */
export function saveFingerprint(record) {
  const next = {
    userAgent: record.userAgent ?? FALLBACK_UA,
    referer: record.referer ?? 'https://www.doubao.com/chat/',
    secChUa: record.secChUa ?? '',
    query: sanitizeQuery(record.query ?? {})
  }
  mkdirSync(dirname(FINGERPRINT_FILE()), { recursive: true })
  writeFileSync(FINGERPRINT_FILE(), JSON.stringify(next, null, 2) + '\n')
  cached = next
  return next
}

export function clearFingerprint() {
  cached = null
  try {
    writeFileSync(FINGERPRINT_FILE(), 'null\n')
  } catch {}
}

/** The identity every request carries. */
export function identity() {
  const fp = loadFingerprint()
  return {
    userAgent: fp?.userAgent ?? FALLBACK_UA,
    referer: fp?.referer ?? 'https://www.doubao.com/chat/',
    secChUa: fp?.secChUa ?? '',
    query: { ...FALLBACK_QUERY, ...(fp?.query ?? {}) }
  }
}

export function hasCapturedIdentity() {
  return loadFingerprint() !== null
}
