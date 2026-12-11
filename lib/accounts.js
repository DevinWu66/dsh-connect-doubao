/**
 * The account vault: one sealed cookie jar per Doubao account.
 *
 * Doubao has no account concept in a single session, but a person regularly
 * holds several accounts (personal, work, a spare) and hits a per-account rate
 * limit long before a model limit. Keeping each session in its own DPAPI blob
 * makes switching and failover a file selection, not a re-login.
 *
 * The legacy single-file location stays readable: an install that never created
 * a vault is adopted as account `default` on first read, so nothing has to be
 * re-done after an upgrade.
 *
 * @module dsh-connect-doubao/accounts
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dshPath, CREDENTIALS_FILE } from './paths.js'

const VAULT_DIR = () => dshPath('doubao-vault')
const INDEX_FILE = () => join(VAULT_DIR(), 'accounts.json')
const LEGACY_ID = 'default'

function readIndex() {
  try {
    const parsed = JSON.parse(readFileSync(INDEX_FILE(), 'utf8'))
    if (parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.accounts)) return parsed
  } catch {}
  return { accounts: [], active: undefined }
}

function writeIndex(index) {
  mkdirSync(VAULT_DIR(), { recursive: true })
  writeFileSync(INDEX_FILE(), JSON.stringify(index, null, 2) + '\n')
  return index
}

/** Path of one account's sealed blob. */
export function blobPath(id) {
  return join(VAULT_DIR(), String(id).replace(/[^A-Za-z0-9_-]/g, '_') + '.dpapi')
}

/**
 * Adopt the legacy single-blob install as the first account.
 *
 * Runs at most once: the vault index only gains an entry when it is empty and a
 * legacy blob exists. The legacy file is left in place so an older build of the
 * plugin keeps working.
 */
export function adoptLegacy() {
  const index = readIndex()
  if (index.accounts.length > 0) return index
  if (!existsSync(CREDENTIALS_FILE())) return index
  mkdirSync(VAULT_DIR(), { recursive: true })
  const target = blobPath(LEGACY_ID)
  if (!existsSync(target)) {
    try {
      writeFileSync(target, readFileSync(CREDENTIALS_FILE()))
    } catch {
      return index
    }
  }
  return writeIndex({
    accounts: [{ id: LEGACY_ID, label: '默认账号', addedAt: Date.now(), file: 'default.dpapi' }],
    active: LEGACY_ID
  })
}

/** Every known account, whether or not its blob still decrypts. */
export function listAccounts() {
  const index = adoptLegacy()
  return {
    active: index.active,
    accounts: index.accounts.map((entry) => ({
      id: entry.id,
      label: entry.label,
      addedAt: entry.addedAt ?? null,
      present: existsSync(blobPath(entry.id))
    }))
  }
}

/** The account the adapter should use: the saved choice, else the first one. */
export function activeAccount() {
  const index = adoptLegacy()
  if (index.accounts.length === 0) return undefined
  const chosen = index.accounts.find((entry) => entry.id === index.active)
  return chosen ?? index.accounts[0]
}

export function setActiveAccount(id) {
  const index = adoptLegacy()
  if (!index.accounts.some((entry) => entry.id === id)) throw new Error('unknown account: ' + String(id))
  return writeIndex({ ...index, active: id })
}

/**
 * Store a freshly captured cookie jar as a new account.
 * @param {string} sealed base64/DPAPI bytes as a Buffer
 * @param {{label?: string, id?: string}} [options]
 */
export function addAccount(sealed, options = {}) {
  adoptLegacy()
  const index = readIndex()
  const id = options.id ?? 'acct' + Date.now().toString(36)
  mkdirSync(VAULT_DIR(), { recursive: true })
  writeFileSync(blobPath(id), sealed, { mode: 0o600 })
  const label = options.label ?? '账号 ' + (index.accounts.length + 1)
  const next = {
    accounts: [...index.accounts.filter((entry) => entry.id !== id), { id, label, addedAt: Date.now(), file: id + '.dpapi' }],
    active: id
  }
  writeIndex(next)
  return { id, label }
}

/** Remove one account's blob and index row. The last account cannot be removed. */
export function removeAccount(id) {
  const index = adoptLegacy()
  if (index.accounts.length <= 1) throw new Error('至少保留一个账号')
  try {
    unlinkSync(blobPath(id))
  } catch {}
  const accounts = index.accounts.filter((entry) => entry.id !== id)
  return writeIndex({ accounts, active: index.active === id ? accounts[0]?.id : index.active })
}

/** Account ids in the order a failover should try them. */
export function failoverOrder() {
  const index = adoptLegacy()
  const active = index.active
  return index.accounts
    .map((entry) => entry.id)
    .sort((left, right) => (left === active ? -1 : right === active ? 1 : 0))
}

/** Delete every sealed blob and the index (a full sign-out). */
export function clearVault() {
  try {
    for (const file of readdirSync(VAULT_DIR())) {
      try { unlinkSync(join(VAULT_DIR(), file)) } catch {}
    }
  } catch {}
}
