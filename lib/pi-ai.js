/**
 * The provider, as pi-ai sees it.
 *
 * `dsh-llm-pi-ai` expects a `Provider` object plus a `Profile` per route, and
 * turns both into a host LlmAdapter that is protocol-correct by construction:
 * streaming deltas, `tool_calls` with JSON-string arguments, usage objects and
 * replay metadata all come from pi-ai rather than from code written here.
 * That is the whole point of this module — the previous adapter re-implemented
 * those pieces and got them subtly wrong (tool calls flattened, finish kind
 * miscounted, cache structurally zero).
 *
 * The provider's models all point at the loopback shim, whose port is ephemeral,
 * so `getModels` rebuilds them on every read instead of caching a URL that may
 * no longer exist.
 *
 * @module dsh-connect-doubao/pi-ai
 */
import { createProvider } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import { resolveRetryPolicy } from '@deepseek-ai/dsh-llm'

export { PiAiAdapter }

/** No per-token price is knowable for a subscription quota; report zero. */
const NO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/**
 * pi-ai's credential seams, inert.
 *
 * The shim authenticates with a bearer token minted in-process, so there is no
 * pi-ai credential lifecycle to service: reads answer "nothing stored", which is
 * exactly what a route with an inline `apiKey` needs.
 */
const INERT_AUTH = {
  credentials: {
    async read() {},
    async list() { return [] },
    async modify() { throw new Error('dsh-connect-doubao: this route has no pi-ai credential lifecycle') },
    async delete() {}
  },
  authContext: {
    async env() {},
    async fileExists() { return false }
  }
}

/**
 * The label the picker renders for one model.
 *
 * The host draws `model.name` verbatim in the trigger, the root menu and every
 * option row, and offers no seam for extra text beyond one non-interactive
 * label cell that a `single` slot arbitrates — a cell other plugins already
 * claim. So the multiplier travels INSIDE the name: it is the one fact that
 * decides between two models with the same capability, and hiding it behind a
 * slot that may be shadowed is how it disappears without an error.
 *
 * Format follows the upstream menu: `Name · x0.01` with the promotion wording
 * after it. A model whose tag carries no multiplier (`小额免费`) prints the
 * wording alone rather than inventing `x0`.
 * @param {{name?: string, rate?: string|null, multiplier?: number, tag?: string}} info
 * @returns {string}
 */
function labelOf(info) {
  const base = typeof info.name === 'string' && info.name !== '' ? info.name : String(info.key ?? '')
  const parts = [base]
  if (typeof info.multiplier === 'number' && Number.isFinite(info.multiplier)) {
    // Two decimals: the smallest tier the menu publishes is 0.01x, and rounding
    // to one would print `x0.0` for it.
    parts.push('x' + info.multiplier.toFixed(2))
  }
  if (typeof info.tag === 'string' && info.tag !== '') parts.push(info.tag)
  return parts.join(' · ')
}

/**
 * pi-ai's thinking-level map for one model, built from the menu's own tiers.
 *
 * Without this map pi-ai advertises its generic five levels (minimal / low /
 * medium / high / xhigh) for EVERY model, which is what made the picker show
 * levels the model does not have: GLM publishes only 低/高/最高, Qwen only
 * 低/高/极高, and picking 中 on either of them sends a value upstream ignores.
 *
 * Levels the model does not declare are pinned to `null` (unsupported), which
 * is exactly how pi-ai filters them out of the picker. Declared levels carry
 * the numeric wire value upstream expects, so what the picker shows and what
 * the request carries cannot drift apart.
 * @param {object[]} tiers the catalog's `reasoning` array
 * @returns {Record<string, string|null>}
 */
export function thinkingLevelMapOf(tiers) {
  const map = { off: '0' }
  for (const id of ['minimal', 'low', 'medium', 'mid', 'high', 'xhigh', 'max']) map[id] = null
  if (!Array.isArray(tiers)) return map
  for (const tier of tiers) {
    if (tier === null || typeof tier !== 'object' || typeof tier.level !== 'number') continue
    const wire = String(tier.level)
    // A tier of 8 is the menu's 「自动」, which is a policy not a depth; it is
    // not offered as a depth because the user cannot reason about it.
    if (tier.level === 8) continue
    // `minimal` is left unsupported on purpose: upstream has no tier between
    // 「off」 and 低, so offering both would put two identical rows in the picker
    // and imply a distinction the request cannot express.
    if (tier.level === 3) map.low = wire
    else if (tier.level === 4) { map.medium = wire; map.mid = wire }
    else if (tier.level === 5) map.high = wire
    else if (tier.level === 6) map.xhigh = wire
    else if (tier.level === 7) map.max = wire
  }
  return map
}

/** One catalog row as a pi-ai model descriptor. */
function toPiModel(info, baseUrl, providerId) {
  const tiers = Array.isArray(info.reasoning) ? info.reasoning : []
  const offersThinking = tiers.some((tier) => tier !== null && typeof tier === 'object' && tier.level !== 8)
  return {
    id: info.key,
    name: labelOf(info),
    api: 'openai-completions',
    provider: providerId,
    baseUrl,
    input: ['text'],
    cost: NO_COST,
    contextWindow: info.contextWindow ?? 128000,
    maxTokens: 8192,
    // Declared only when the menu advertises real depth tiers; a model with
    // none would otherwise get pi-ai's generic five, which it cannot honour.
    reasoning: offersThinking,
    thinkingLevelMap: thinkingLevelMapOf(tiers),
    compat: { supportsReasoningEffort: offersThinking }
  }
}

/**
 * Build the pi-ai provider that serves the shim.
 * @param {{shim: {baseUrl: string, apiKey: string}, providerId: string, displayName: string, catalog: () => object[]}} options
 */
export function createDoubaoProvider(options) {
  const providerId = options.providerId
  const buildModels = () => options.catalog().map((info) => toPiModel(info, options.shim.baseUrl, providerId))
  return {
    ...createProvider({
      id: providerId,
      name: options.displayName,
      auth: {
        apiKey: {
          name: 'Doubao shim bearer token',
          async resolve({ credential }) {
            const key = credential?.key ?? options.shim.apiKey
            return key === undefined || key === '' ? undefined : { auth: { apiKey: key }, source: 'dsh-connect-doubao' }
          }
        }
      },
      models: buildModels(),
      api: openAICompletionsApi()
    }),
    getModels: () => buildModels()
  }
}

/**
 * Build the profiles map `PiAiAdapter` needs.
 *
 * `resolveApiKey` answers with the shim token for every request: the shim is the
 * only endpoint these routes ever reach, and it rejects anything else.
 * @param {{providerId: string, displayName: string, shim: {apiKey: string}, provider: object}} options
 */
/**
 * The saved effort, as a pi-ai level id.
 *
 * `mid` is this plugin's older spelling of `medium`; a profile saved before the
 * level ids were aligned would otherwise be rejected as an unknown tier and take
 * the whole route down, since a bad profile default fails the request.
 * @param {object} settings
 * @returns {string}
 */
function effortOf(value) {
  // Accepts either the saved settings object or the bare level string: the
  // caller passes `() => settings().effort`, and a function that answers with a
  // string is the shape every other seam in this plugin uses.
  const saved = typeof value === 'string' ? value : (value === null || value === undefined ? undefined : value.effort)
  if (typeof saved !== 'string' || saved === '') return 'high'
  if (saved === 'mid') return 'medium'
  return saved
}

/** One retry for the failures that a second attempt can plausibly clear. */
const RETRY_POLICY = resolveRetryPolicy(
  // `TIMEOUT` is deliberately NOT retryable. A retry here is not a cheap second
  // call: each attempt opens its OWN upstream conversation (`need_create_
  // conversation: true`), so one timed-out turn leaves two or three threads in
  // the account's history and bills the task runtime for each. If the budget is
  // genuinely too short the fix is the budget below, not another attempt.
  { mode: 'normal', maxRetries: 1, retryableCodes: ['EMPTY_RESPONSE', 'TRANSPORT'] },
  'dsh-connect-doubao retryPolicy'
)

export function createDoubaoProfiles(options) {
  // Live, not a snapshot: the card writes the setting and the very next request
  // has to use it, without re-registering the adapter.
  const readEffort = typeof options.effort === 'function' ? options.effort : () => undefined
  const profile = {
    provider: options.providerId,
    displayName: options.displayName,
    // Retry once, not the host default of five. Every attempt here is a full
    // transcript resend through the browser tab, and the failures that reach
    // this policy (empty answer, transport drop) do not improve by
    // being repeated five times — they only spend quota and make the user wait
    // minutes for the same blank result. CONTENT_REFUSED is deliberately absent:
    // the shim reports it as content_filter, which is not a retry choice at all.
    retryPolicy: RETRY_POLICY,
    // The host default is 300 s of silence. A 「工作任务」 turn legitimately runs
    // longer than that before its first token — measured 6 min 24 s on this
    // machine for an HTML-generation prompt — and the watchdog only counts frames
    // that carry content, so our 15 s keep-alive does not reset it. At 300 s the
    // turn was killed mid-flight, retried, and each attempt opened a new upstream
    // conversation. 15 min clears the observed worst case with room to spare.
    streamIdleTimeoutMs: 900000,
    // DSH 0.3's ResolvedPiAiProviderProfile carries its image-request budget
    // already defaulted. This route is text-only, but the adapter's
    // imageRequestTarget() reads these fields unconditionally, so keep them
    // explicit and identical to the host defaults.
    maxRequestImageBytes: 20 * 1024 * 1024,
    maxRequestImages: 50,
    imageOffloadCountQuantum: 10,
    requestImageBudgetCount: 20,
    requestImagePixelBudget: 2048 * 2048,
    configuredMaxTokens: new Map(),
    modelErrors: new Map(),
    get reasoning() {
      return effortOf(readEffort())
    },
    piProvider: options.provider
  }
  return {
    profiles: new Map([[options.providerId, profile]]),
    resolveApiKey: async () => options.shim.apiKey,
    auth: INERT_AUTH
  }
}
