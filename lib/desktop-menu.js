/**
 * The model menu, read from the DESKTOP CLIENT's own storage.
 *
 * Why not the network: `POST /alice/slot/action_bar_v3/brief_list` is what the
 * web page consults, and it currently answers 200 with an EMPTY `item_list` for
 * this account — so a catalogue built from it either keeps a stale cache forever
 * or shows nothing. The desktop client does not depend on that call for its
 * picker: it persists the same payload under
 *
 *   Preferences → saman.local_storage_for_web['frontend-request-cache']
 *              → _DesktopActionBarBriefListRequestCacheDataV1
 *
 * and enriches every row with two fields the network payload omits:
 *
 *   item_id            `10001` for every third-party slug, `0`/`3` for the two
 *                      first-party chat models, `5`/`9` for the first-party work
 *                      models. The server matches a model by this id, so a slug
 *                      sent without it is not the same request.
 *   model_extra_params `{ memory_profile, total_window_size }` — the window the
 *                      model was provisioned with (300000 for third-party), which
 *                      a plain key-only request does not declare.
 *
 * It also states the POOL each model belongs to:
 *
 *   mode 1 对话      `support_models` lists only `0` and `3`
 *   mode 3 工作任务   `5`, `9`, `seed-lite-7b` and every `person-*` slug
 *
 * which is the fact that decides whether the key the user picked is even looked
 * at. A key that is in neither list cannot be honoured by any request shape.
 *
 * @module dsh-connect-doubao/desktop-menu
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { homedir } from 'node:os'

/**
 * Model rows from the 「工作」 tab's own storage.
 *
 * The desktop app keeps TWO model menus, and they are not the same list:
 *
 *   Preferences → frontend-request-cache    15 models, the 对话 picker
 *   saman_shell_persistent_storage_v1       20 models, the 工作 picker
 *
 * The second one is the superset: it also carries `person-minimax-m4`,
 * `person-glm-5-4`, `person-step-5` and the two `person-mimo-*` slugs, i.e.
 * exactly the models a user sees in 豆包工作 and picks there. Reading only the
 * first menu is how a picked model can appear absent from the catalogue while
 * the client happily offers it.
 *
 * The file is a LevelDB log: the record is one JSON object per value, and its
 * text can carry raw control bytes, so those are escaped before parsing.
 * @param {string} dir the user-data directory
 * @returns {object[]}
 */
function workTabModels(dir) {
  const store = join(dir, 'Default', 'saman_shell_persistent_storage_v1')
  if (!existsSync(store)) return []
  let names = []
  try { names = readdirSync(store) } catch { return [] }
  const rows = []
  const seen = new Set()
  for (const name of names) {
    if (!name.endsWith('.log') && !name.endsWith('.ldb')) continue
    const path = join(store, name)
    let text = ''
    try {
      // A running client holds the log open; a copy is the only way to read it.
      const copy = join(tmpdir(), 'dsh-doubao-work-menu-' + name)
      copyFileSync(path, copy)
      text = readFileSync(copy, 'utf8')
    } catch { continue }
    let idx = -1
    while ((idx = text.indexOf('"model_item_key"', idx + 1)) !== -1) {
      const start = enclosingObject(text, idx)
      if (start < 0) continue
      const end = balancedEnd(text, start)
      if (end < 0) continue
      const piece = text.slice(start, end + 1).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
      let row
      try { row = JSON.parse(piece) } catch { continue }
      const key = row?.model_item_key
      if (typeof key !== 'string' || key === '' || seen.has(key)) continue
      if (typeof row?.name !== 'string' || row.name.length < 2) continue
      seen.add(key)
      rows.push(row)
    }
  }
  return rows
}

/** Index of the '{' that opens the object containing `at`. */
function enclosingObject(text, at) {
  for (let i = at; i >= 0 && i > at - 6000; i--) {
    if (text[i] !== '{') continue
    if (balancedEnd(text, i) >= at) return i
  }
  return -1
}

/** Index of the '}' closing the object that starts at `from`, or -1. */
function balancedEnd(text, from) {
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = from; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') { inString = true; continue }
    if (c === '{') depth += 1
    else if (c === '}') { depth -= 1; if (depth === 0) return i }
  }
  return -1
}

/** Candidate Preferences files, in the order the client itself prefers. */
function preferencesCandidates() {
  const home = homedir()
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')
    return [join(local, 'Doubao', 'User Data', 'Default', 'Preferences'), join(local, 'Doubao', 'User Data', 'Preferences')]
  }
  if (process.platform === 'darwin') return [join(home, 'Library', 'Application Support', 'Doubao', 'Default', 'Preferences')]
  return [join(home, '.config', 'Doubao', 'Default', 'Preferences'), join(home, '.config', 'doubao', 'Default', 'Preferences')]
}

/** Decode one `Preferences` value that the client stored as a JSON string. */
function decode(value) {
  if (value === null || value === undefined) return undefined
  if (typeof value === 'object') return value
  if (typeof value !== 'string') return undefined
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

/**
 * Read the model rows the desktop client's picker is showing.
 *
 * @returns {{models: object[], pools: Record<string, string[]>}|undefined}
 *   `models` are catalogue rows (key/name/mode/taskMode/rate/reasoning plus
 *   `itemId`/`extraParams`), `pools` maps a mode id to the keys it accepts.
 *   Undefined when the client is absent, not signed in, or has no cached menu.
 */
export function readDesktopMenu() {
  for (const path of preferencesCandidates()) {
    if (!existsSync(path)) continue
    let prefs
    try {
      prefs = JSON.parse(readFileSync(path, 'utf8'))
    } catch {
      continue
    }
    const store = prefs?.saman?.local_storage_for_web
    const cache = decode(store?.['frontend-request-cache'])
    const entry = decode(cache?.['_DesktopActionBarBriefListRequestCacheDataV1'])
    const modes = entry?.data?.modeSelectData?.menuConfV2?.mode_list?.item_list
    if (!Array.isArray(modes) || modes.length === 0) continue
    const models = []
    const pools = {}
    for (const mode of modes) {
      const modeId = typeof mode?.mode_id === 'string' ? mode.mode_id : undefined
      if (modeId === undefined) continue
      const support = Array.isArray(mode?.support_models) ? mode.support_models.map((s) => s?.model_item_key).filter((k) => typeof k === 'string') : []
      const rows = mode?.model_list?.item_list ?? mode?.model_list
      if (Array.isArray(rows)) for (const row of rows) if (typeof row?.model_item_key === 'string') support.push(row.model_item_key)
      pools[modeId] = [...new Set(support)]
      if (!Array.isArray(rows)) continue
      for (const row of rows) {
        const key = row?.model_item_key
        const name = row?.name
        if (typeof key !== 'string' || key === '' || typeof name !== 'string' || name.length < 2) continue
        if (models.some((known) => known.key === key)) continue
        const levels = row?.reasoning_effort_config?.option_list
        const reasoning = Array.isArray(levels)
          ? levels.filter((l) => l !== null && typeof l === 'object' && typeof l.level === 'number').map((l) => ({ level: l.level, name: typeof l.name === 'string' ? l.name : '' }))
          : []
        const tag = Array.isArray(row?.tag_list) ? row.tag_list.find((t) => typeof t?.text === 'string') : undefined
        const extra = row?.model_extra_params
        const window = Number(extra?.total_window_size)
        models.push({
          key,
          name,
          mode: typeof row?.default_mode === 'string' ? row.default_mode : modeId,
          taskMode: (typeof row?.default_mode === 'string' ? row.default_mode : modeId) === '3',
          itemId: row?.item_id === undefined ? undefined : String(row.item_id),
          extraParams: extra && typeof extra === 'object' ? extra : undefined,
          rate: typeof tag?.text === 'string' ? tag.text : null,
          reasoning,
          ...(Number.isFinite(window) && window > 0 ? { contextWindow: window } : {}),
          source: 'desktop'
        })
      }
    }
    // Merge the 「工作」 picker in: it is the superset the user actually picks from,
    // and every extra row there (MiniMax M4, GLM 5.4, Step 5, MiMo) is a model the
    // 工作任务 pool serves. Rows already present keep the richer network copy.
    for (const row of workTabModels(join(path, '..', '..'))) {
      const key = row.model_item_key
      if (models.some((known) => known.key === key)) continue
      const levels = row?.reasoning_effort_config?.option_list
      const reasoning = Array.isArray(levels)
        ? levels.filter((l) => l !== null && typeof l === 'object' && typeof l.level === 'number').map((l) => ({ level: l.level, name: typeof l.name === 'string' ? l.name : '' }))
        : []
      const tag = Array.isArray(row?.tag_list) ? row.tag_list.find((t) => typeof t?.text === 'string') : undefined
      const extra = row?.model_extra_params
      const window = Number(extra?.total_window_size)
      const mode = typeof row?.default_mode === 'string' ? row.default_mode : '3'
      models.push({
        key,
        name: row.name,
        mode,
        taskMode: mode === '3',
        itemId: row?.item_id === undefined ? undefined : String(row.item_id),
        extraParams: extra && typeof extra === 'object' ? extra : undefined,
        rate: typeof tag?.text === 'string' ? tag.text : null,
        reasoning,
        ...(Number.isFinite(window) && window > 0 ? { contextWindow: window } : {}),
        source: 'desktop-work'
      })
      const pool = pools[mode]
      if (Array.isArray(pool) && !pool.includes(key)) pool.push(key)
    }
    if (models.length === 0) continue
    return { models, pools }
  }
  return undefined
}
