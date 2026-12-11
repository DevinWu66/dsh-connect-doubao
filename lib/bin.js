#!/usr/bin/env node
/**
 * Command line for the plugin: sign in, inspect the session, read the quota.
 * @module dsh-connect-doubao/bin
 */
import { readCredentials, sessionExpiry, loadCredentials } from './credentials.js'
import { signIn } from './login.js'
import { buildHeaders, buildUrl, quotaViewOf } from './api.js'
import { QUOTA_ENDPOINT } from './paths.js'
import { currentModels, refreshCatalog, catalogSource } from './catalog.js'

/**
 * Whether this file is the process entry point.
 *
 * Without this guard the module runs the CLI on import — which it did: importing
 * it printed the session state and the cookie count into whatever process was
 * loading the package, so no test could import it at all.
 * @returns {boolean}
 */
function isEntry() {
  const entry = process.argv[1]
  if (typeof entry !== 'string') return false
  const normalised = entry.replace(/\\/g, '/')
  return normalised.endsWith('lib/bin.js') || normalised.endsWith('dsh-connect-doubao')
}

if (!isEntry()) {
  // Imported for its exports: expose nothing, run nothing.
} else {
const command = process.argv[2] ?? 'status'

function line(label, value) {
  process.stdout.write(String(label).padEnd(16, ' ') + String(value) + '\n')
}

if (command === 'verify') {
  const { verifyChallenge } = await import('./verify.js')
  const result = await verifyChallenge({ onStatus: (message) => process.stdout.write(message + '\n') })
  process.stdout.write((result.ok ? 'OK  ' : 'FAIL') + ' ' + result.message + '\n')
  process.exit(result.ok ? 0 : 1)
} else if (command === 'login') {
  const result = await signIn({ onStatus: (message) => process.stdout.write(message + '\n') })
  process.stdout.write((result.ok ? 'OK  ' : 'FAIL') + ' ' + result.message + '\n')
  process.exit(result.ok ? 0 : 1)
} else if (command === 'status') {
  const read = readCredentials()
  line('signedIn', read.ok)
  if (read.ok) {
    const expiresAt = sessionExpiry(read.credentials.pairs)
    line('cookies', read.credentials.pairs.size)
    line('expiresAt', expiresAt === null ? 'unknown' : new Date(expiresAt).toISOString())
    line('daysLeft', expiresAt === null ? 'unknown' : Math.round((expiresAt - Date.now()) / 86400000))
  } else {
    line('reason', read.reason)
  }
} else if (command === 'quota') {
  const credentials = loadCredentials()
  if (!credentials.ok) {
    process.stdout.write('未登录：' + String(credentials.reason) + '\n')
    process.exit(1)
  }
  const response = await fetch(buildUrl(QUOTA_ENDPOINT, credentials), {
    method: 'POST',
    headers: buildHeaders(credentials),
    body: '{}',
    signal: AbortSignal.timeout(15000)
  })
  const payload = await response.json().catch(() => null)
  process.stdout.write(JSON.stringify(quotaViewOf(payload), null, 2) + '\n')
} else if (command === 'models') {
  const credentials = loadCredentials()
  await refreshCatalog(credentials, { force: true })
  line('source', catalogSource())
  for (const model of currentModels()) line(model.key, model.name + (model.rate === null ? '' : ' [' + model.rate + ']'))
} else {
  process.stdout.write('用法：dsh-connect-doubao <login|verify|status|quota|models>\n')
  process.exit(2)
}
}
