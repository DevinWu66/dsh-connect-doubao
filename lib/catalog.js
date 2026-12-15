/**
 * The model catalogue, read from Doubao's own action-bar menu.
 *
 * The menu is the honest source: it is the same list the web client renders,
 * so a model Doubao adds or reprices shows up without a plugin release. The
 * static fallback exists only for the case where the menu cannot be fetched.
 *
 * @module dsh-connect-doubao/catalog
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { BRIEF_LIST_ENDPOINT, DEFAULT_BOT_ID, CATALOG_FILE } from './paths.js'
import { buildHeaders, buildUrl } from './api.js'
import { readDesktopMenu } from './desktop-menu.js'

const TTL_MS = 300000

/** Last resort when the menu endpoint is unreachable. */
export const FALLBACK_MODELS = [
  { key: '0', name: '豆包 快速', mode: '1', reasoning: [], rate: null },
  { key: '3', name: '豆包 2.1 Turbo', mode: '1', reasoning: [], rate: null },
  { key: 'seed-lite-7b', name: '豆包 2.1 Lite', mode: '3', reasoning: [], rate: '限时优惠' },
  { key: '5', name: '豆包 2.1 Pro', mode: '3', reasoning: [], rate: '0.65x' },
  { key: '9', name: '自动', mode: '3', reasoning: [], rate: '小额免费' }
]

// The desktop client's own menu is the authority. It carries two fields the
// network payload omits (`item_id`, `model_extra_params`) and it is the list the
// user is actually picking from, so a row that is absent here cannot be honoured
// by ANY request shape — that is what makes a stale cache dangerous: it offers
// models the server no longer routes, and the answer silently comes from the pool
// default instead.
const desktop = readDesktopMenu()
let cache = desktop !== undefined
  ? { at: Date.now(), models: desktop.models, pools: desktop.pools, source: 'desktop' }
  : { at: 0, models: FALLBACK_MODELS, pools: {}, source: 'fallback' }

/**
 * Persist the last good catalogue.
 *
 * Upstream has shipped a menu payload with no model rows at all; without this
 * the picker would collapse from ~20 models to the five hardcoded ones and stay
 * there until Doubao changed the payload back. The file is the fallback of last
 * resort, not the static list.
 */
function persist(models, pools) {
  try {
    mkdirSync(dirname(CATALOG_FILE()), { recursive: true })
    writeFileSync(CATALOG_FILE(), JSON.stringify({ at: Date.now(), models, pools: pools ?? {} }))
  } catch {}
}

function restore() {
  // The desktop menu outranks a cached copy. The cache exists for the case where
  // the menu cannot be read at all; letting it win would keep serving models the
  // client no longer offers, and those turns are answered by the pool default with
  // no error to notice.
  if (cache.source === 'desktop') return
  try {
    const parsed = JSON.parse(readFileSync(CATALOG_FILE(), 'utf8'))
    if (parsed && Array.isArray(parsed.models) && parsed.models.length > 0) {
      const pools = parsed.pools !== null && typeof parsed.pools === 'object' ? parsed.pools : {}
      cache = { at: parsed.at ?? 0, models: parsed.models, pools, source: 'cache' }
    }
  } catch {}
}

restore()


function looksLikeKey(value) {
  return typeof value === 'string' && /^[\w.-]{1,64}$/.test(value)
}

/**
 * Split a catalog tag into its multiplier and its wording.
 *
 * The menu returns one string per model and mixes two facts in it: the price
 * multiplier and a promotion label ("限时优惠 0.01x", "新上线 0.80x", "小额免费").
 * The picker has to show the number — comparing models is the whole reason the
 * picker exists — so the number is extracted here and the wording kept apart.
 * @param {string|null} text
 * @returns {{multiplier: number|undefined, tag: string|undefined}}
 */
export function splitRate(text) {
  if (typeof text !== 'string' || text.trim() === '') return { multiplier: undefined, tag: undefined }
  const match = /([0-9]+(?:\.[0-9]+)?)\s*[xX×]/.exec(text)
  const wording = text.replace(/([0-9]+(?:\.[0-9]+)?)\s*[xX×]/, '').trim()
  return {
    multiplier: match === null ? undefined : Number(match[1]),
    tag: wording === '' ? undefined : wording
  }
}

function rateOf(tags) {
  if (!Array.isArray(tags)) return null
  for (const tag of tags) {
    const text = typeof tag?.text === 'string' ? tag.text.trim() : ''
    if (text !== '') return text
  }
  return null
}

function effortsOf(config) {
  const options = config?.option_list
  if (!Array.isArray(options)) return []
  const out = []
  for (const option of options) {
    const level = typeof option?.level === 'number' ? option.level : undefined
    const name = typeof option?.name === 'string' ? option.name : undefined
    if (level === undefined || name === undefined || name === '') continue
    if (out.some((known) => known.level === level)) continue
    out.push({ level, name })
  }
  return out
}

/**
 * Pull model entries out of one brief_list payload.
 * @param {unknown} payload
 * @returns {object[]}
 */
export function parseBriefList(payload) {
  const entries = payload?.data?.entry_list
  if (!Array.isArray(entries)) return []
  const ordered = [
    ...entries.filter((entry) => entry?.action_bar_key === 'coco_deep_thinking'),
    ...entries.filter((entry) => entry?.action_bar_key !== 'coco_deep_thinking')
  ]
  const out = []
  for (const entry of ordered) {
    const items = entry?.active_switch_conf?.menu_conf_v2?.model_list?.item_list
      ?? entry?.active_switch_conf?.menu_conf?.item_list
    if (!Array.isArray(items)) continue
    for (const item of items) {
      const key = item?.model_item_key
      const name = item?.name
      if (!looksLikeKey(key) || typeof name !== 'string' || name.length < 2) continue
      if (out.some((known) => known.key === key)) continue
      // The menu states each model's own window; a single hardcoded number
      // would make a 256k model report 128k and trigger early compaction.
      const declaredWindow = Number(item?.model_extra_params?.total_window_size)
      out.push({
        key,
        name,
        mode: typeof item.default_mode === 'string' ? item.default_mode : '1',
        // `default_mode: "3"` is the menu grouping 「工作任务」 models live in, and
        // it is what decides whether a turn is answered by the task agent. Kept
        // as its own boolean so callers do not re-implement the comparison and
        // so a future mode value cannot silently read as task mode.
        taskMode: (typeof item.default_mode === 'string' ? item.default_mode : '1') === '3',
        rate: rateOf(item.tag_list),
    ...splitRate(rateOf(item.tag_list)),
        reasoning: effortsOf(item.reasoning_effort_config),
        ...Number.isFinite(declaredWindow) && declaredWindow > 0 ? { contextWindow: declaredWindow } : {}
      })
    }
  }
  return out
}

/**
 * Refresh the catalogue over HTTP. Never throws; a failure keeps the cache.
 * @param {object} credentials
 * @param {{force?: boolean}} [options]
 */
export async function refreshCatalog(credentials, options = {}) {
  if (!credentials?.ok) return cache.models
  if (!options.force && Date.now() - cache.at < TTL_MS) return cache.models
  try {
    const response = await fetch(buildUrl(BRIEF_LIST_ENDPOINT, credentials), {
      method: 'POST',
      headers: buildHeaders(credentials),
      body: JSON.stringify({ language_code: 'zh', bot_id: '7338286299411103781' }),
      signal: AbortSignal.timeout(20000)
    })
    if (!response.ok) return cache.models
    const models = parseBriefList(await response.json())
    // A network refresh only ever REPLACES the catalogue when it produced rows, and
    // never downgrades a desktop menu: the network payload currently comes back with
    // an empty `item_list` for this account, while the client still has a full menu.
    if (models.length > 0 && cache.source !== 'desktop') {
      cache = { at: Date.now(), models, pools: cache.pools ?? {}, source: 'menu' }
      persist(models, cache.pools)
    }
  } catch {
    /* keep the previous catalogue */
  }
  return cache.models
}

/** The catalogue to use right now (cached; callers refresh explicitly). */
/**
 * Add the derived multiplier to one model row.
 *
 * Applied at READ time, not only at parse time: a catalog cached before this
 * field existed would otherwise keep serving rows with no multiplier for the
 * whole warm window, and the picker would show a bare name with no price until
 * the next refresh. Deriving it from `rate` costs one regex per row.
 * @param {object} model
 * @returns {object}
 */
function withMultiplier(model) {
  if (model === null || typeof model !== 'object') return model
  if (typeof model.multiplier === 'number' || model.rate === null || model.rate === undefined) return model
  const parsed = splitRate(model.rate)
  return Object.assign({}, model, parsed)
}

export function currentModels() {
  return cache.models.map(withMultiplier)
}


export function catalogSource() {
  return cache.source
}

export function invalidateCatalog() {
  cache = { at: 0, models: FALLBACK_MODELS, source: 'fallback' }
  restore()
}

/**
 * Whether a model key belongs to a pool the server will actually look in.
 *
 * A key outside every pool is not "a model that may answer": the request is
 * accepted and answered by the pool default, so the user gets a reply from a
 * model they did not choose and no error to notice. Reporting it lets the shim
 * say so instead of pretending.
 * @param {string} key
 * @param {string} mode
 * @returns {boolean|undefined} undefined when no pool data is available
 */
export function keyInPool(key, mode) {
  const pool = cache.pools?.[mode]
  if (!Array.isArray(pool)) return undefined
  return pool.includes(key)
}

/** Every key a pool accepts, for diagnostics. */
export function poolKeys(mode) {
  const pool = cache.pools?.[mode]
  return Array.isArray(pool) ? [...pool] : []
}

export function findModel(key) {
  const models = cache.models
  if (key === undefined) return withMode(models[0])
  // A catalogue persisted by an older build has no `taskMode`; deriving it from
  // `mode` here means an upgrade does not depend on a refresh happening first,
  // and a model the menu introduces tomorrow is classified by the same rule
  // rather than by a list this file would have to keep in sync.
  return withMode(models.find((model) => model.key === key) ?? { key, name: key, mode: '3', rate: null, reasoning: [] })
}

/** One catalogue row with its derived mode flag. */
function withMode(model) {
  if (model === undefined) return model
  return { ...model, taskMode: model.taskMode === true || model.mode === '3' }
}