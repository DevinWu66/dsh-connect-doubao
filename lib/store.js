/**
 * The plugin's own settings file.
 *
 * The host can persist a volatile field for an ACTIVE entry, but a plugin whose
 * fiber never reaches ACTIVE would look like it saved and silently revert. This
 * file is written by the plugin's own route, and is what both the card and the
 * adapter read.
 *
 * @module dsh-connect-doubao/store
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { SETTINGS_FILE } from './paths.js'

export const DEFAULTS = {
  enabledModelIds: [],
  defaultModel: '0',
  effort: 'high',
  deepThink: true,
  toolEmulation: true,
  imageTool: false,
  webSearch: false,
  sidebarPanel: false,
  // ON by default now that the forwarded block is filtered: the raw 21 KB block
  // was refused on every turn (measured), the filtered 3 KB block answers and
  // still drives tools.
  sendSystemPrompt: true,
  systemPromptFilter: true,
  // 'brief' | 'sanitized' | 'raw' | 'off' — see resolveSystemMode.
  systemPromptMode: 'brief',
  contextWindow: 128000,
  maxTokens: 8192
}

const WRITABLE = new Set(['enabledModelIds', 'defaultModel', 'effort', 'deepThink', 'toolEmulation', 'imageTool', 'webSearch', 'sidebarPanel', 'sendSystemPrompt', 'systemPromptFilter', 'systemPromptMode', 'contextWindow', 'maxTokens'])

let cache

export function readSettings() {
  if (cache !== undefined) return cache
  let stored = {}
  try {
    const parsed = JSON.parse(readFileSync(SETTINGS_FILE(), 'utf8'))
    if (parsed !== null && typeof parsed === 'object') stored = parsed
  } catch {}
  cache = { ...DEFAULTS, ...stored }
  return cache
}

export function readStored() {
  try {
    const parsed = JSON.parse(readFileSync(SETTINGS_FILE(), 'utf8'))
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
  } catch {}
  return {}
}

export function writeSetting(field, value) {
  if (!WRITABLE.has(field)) throw new Error('field is not writable: ' + String(field))
  const next = { ...readSettings(), [field]: value }
  mkdirSync(dirname(SETTINGS_FILE()), { recursive: true })
  writeFileSync(SETTINGS_FILE(), JSON.stringify(next, null, 2) + '\n')
  cache = next
  return next
}

export function invalidateSettings() {
  cache = undefined
}

/** The ids the picker should offer, or undefined for "not configured yet". */
export function enabledIds() {
  const value = readSettings().enabledModelIds
  if (!Array.isArray(value) || value.length === 0) return undefined
  return value.filter((entry) => typeof entry === 'string')
}