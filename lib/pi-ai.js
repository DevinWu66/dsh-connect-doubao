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

/** One catalog row as a pi-ai model descriptor. */
function toPiModel(info, baseUrl, providerId) {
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
    // Reasoning is declared only when the menu advertises tiers for the model;
    // claiming it otherwise makes pi-ai send a tier the model rejects.
    reasoning: Array.isArray(info.reasoning) && info.reasoning.length > 0,
    compat: { supportsReasoningEffort: Array.isArray(info.reasoning) && info.reasoning.length > 0 }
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
export function createDoubaoProfiles(options) {
  const profile = {
    provider: options.providerId,
    displayName: options.displayName,
    streamIdleTimeoutMs: 300000,
    configuredMaxTokens: new Map(),
    modelErrors: new Map(),
    reasoning: 'high',
    piProvider: options.provider
  }
  return {
    profiles: new Map([[options.providerId, profile]]),
    resolveApiKey: async () => options.shim.apiKey,
    auth: INERT_AUTH
  }
}
