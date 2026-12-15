/**
 * DSH Connect Doubao: the Doubao web models as a DeepSeek Harness provider.
 *
 * The plugin owns one provider route (`doubao`), one adapter, and a small HTTP
 * surface the settings card talks to. It never invents a login: it reuses the
 * browser session sealed in ~/.dsh/doubao-credentials-browser.dpapi, and the
 * request identity captured beside it.
 *
 * @module dsh-connect-doubao
 */
import z from '@deepseek-ai/schemastery'
import { riskRemaining } from './risk.js'
import { DoubaoShim } from './shim.js'
import { createDoubaoProfiles, createDoubaoProvider, PiAiAdapter } from './pi-ai.js'
import { currentModels, refreshCatalog } from './catalog.js'
import { loadCredentials } from './credentials.js'
import { PROVIDER, PROVIDER_NAME, SETTINGS_NS } from './paths.js'
import { registerRoutes } from './routes.js'
import { enabledIds, readSettings, readStored } from './store.js'
import { activeAccount, listAccounts, removeAccount, setActiveAccount } from './accounts.js'
import { drawImage } from './image-tool.js'
import { usableAccounts } from './credentials.js'
import { shutdown as closePageTransport } from './page-transport.js'

export const name = 'dsh-connect-doubao'
export const inject = ['llm']

const asVolatile = (schema) => (typeof schema.volatile === 'function' ? schema.volatile() : schema)

export const Config = z.object({
  enabledModelIds: asVolatile(z.array(z.string()).default([])).description('模型选择器里展示的豆包模型 id；留空表示展示菜单里的全部模型。'),
  defaultModel: asVolatile(z.string().default('0')).description('未显式指定模型时使用的 model_item_key。'),
  effort: asVolatile(z.string().default('high')).description('思考强度：low / mid / high / xhigh / max。'),
  deepThink: asVolatile(z.boolean().default(true)).description('是否允许深度思考（need_deep_think）。'),
  toolEmulation: asVolatile(z.boolean().default(true)).description('用 doubao-tool 围栏模拟工具调用，让豆包驱动本工作区的工具。'),
  contextWindow: asVolatile(z.number().step(1).min(1024).default(128000)).description('声明的上下文窗口 token 数。'),
  maxTokens: asVolatile(z.number().step(1).min(1).default(8192)).description('声明的单次输出上限。')
})

/** Volatile fields arrive as live references after a commit; read through them. */
function unwrap(value) {
  if (value !== null && typeof value === 'object' && typeof value.get === 'function') return value.get()
  return value
}

/** Config defaults, then whatever the card saved (the card owns the live values). */
function mergedSettings(config) {
  const fromConfig = {}
  for (const [key, value] of Object.entries(config ?? {})) {
    if (key === 'enabledModelIds' && Array.isArray(value)) {
      fromConfig[key] = [...value].map(unwrap)
      continue
    }
    fromConfig[key] = unwrap(value)
  }
  // Form writes win: they are the newest intent. The plugin's own file fills
  // whatever the host did not carry, and DEFAULTS covers the rest.
  return { ...readSettings(), ...readStored(), ...fromConfig }
}

/** The model catalogue, filtered by the saved selection. */
function catalogForPicker() {
  const models = currentModels()
  const ids = enabledIds()
  if (ids === undefined) return models
  const filtered = models.filter((model) => ids.includes(model.key))
  return filtered.length > 0 ? filtered : models
}

/**
 * Mount the provider, its catalogue refresh and its HTTP surface.
 * @param {object} ctx
 */
export function apply(ctx, config) {
  /**
 * The saved effort, clamped to what the chosen model actually publishes.
 *
 * A level the model does not offer is rejected by the adapter at request time
 * with a message naming the model — which reads as "this model is broken" even
 * though the cause is a setting the user cannot see from there. Clamping here
 * keeps the request legal and degrades predictably: an unsupported depth falls
 * back to the nearest one the model does publish.
 * @param {object} values merged settings
 * @param {object[]} models catalog rows
 * @returns {string}
 */
function effectiveEffort(values, models) {
  const saved = typeof values.effort === 'string' && values.effort !== '' ? values.effort : 'high'
  if (saved === 'off' || saved === 'minimal') return saved
  const wanted = saved === 'mid' ? 'medium' : saved
  const modelKey = typeof values.defaultModel === 'string' ? values.defaultModel : '0'
  const row = Array.isArray(models) ? models.find((model) => model.key === modelKey) : undefined
  const tiers = row !== undefined && Array.isArray(row.reasoning) ? row.reasoning : []
  if (tiers.length === 0) return wanted
  const levels = new Set(tiers.map((tier) => tier.level))
  const wireOf = { low: 3, medium: 4, high: 5, xhigh: 6, max: 7 }
  if (levels.has(wireOf[wanted])) return wanted
  // Walk down, then up: a model that publishes only 低/高/最高 should answer 中
  // with 低 rather than with an error.
  const order = ['low', 'medium', 'high', 'xhigh', 'max']
  const at = order.indexOf(wanted)
  for (let i = at - 1; i >= 0; i -= 1) if (levels.has(wireOf[order[i]])) return order[i]
  for (let i = at + 1; i < order.length; i += 1) if (levels.has(wireOf[order[i]])) return order[i]
  return 'high'
}
const settings = () => mergedSettings(config)
  let release

  const settingsNs = () => ctx.fiber?.entry?.options?.id ?? SETTINGS_NS
  let releaseDirectory

  /**
   * The loopback shim + pi-ai adapter.
   *
   * Registering a hand-written adapter meant owning the protocol: streaming
   * deltas, tool_calls, finish reasons, usage. Every bug the user hit came from
   * that surface. Now the plugin only signs requests (inside a real page) and
   * hands a plain OpenAI stream to `dsh-llm-pi-ai`, which already speaks it.
   */
  let shim
  let registration

  const ensureRegistration = () => {
    if (registration === undefined) {
      // Wire asynchronously: the shim needs a listening port before a model can
      // name its baseUrl, and re-registering once it is ready is cheaper than
      // blocking the plugin's apply.
      void startRegistration()
      return
    }
    release?.()
    release = registration()
    // Declaring the route in the configurable-provider directory is what makes
    // it appear on the host's own Models page. `settingsNs` must equal the
    // Loader entry id verbatim; a bare package name silently reads as
    // "not configured" and the directory entry never surfaces.
    if (typeof ctx.llm.registerConfigurableProviders === 'function') {
      releaseDirectory?.()
      releaseDirectory = ctx.llm.registerConfigurableProviders([{
        provider: PROVIDER,
        displayName: PROVIDER_NAME,
        settingsNs: settingsNs(),
        settingsPath: [],
        declared: false
      }])
    }
    ctx.effect(() => () => {
      release?.()
      release = undefined
    })
  }

  /** Boot the shim, then register the pi-ai adapter against its URL. */
  const startRegistration = async () => {
    try {
      shim = await new DoubaoShim({
        credentials: () => loadCredentials(),
        settings,
        catalog: catalogForPicker
      }).start()
      registration = () => {
        const provider = createDoubaoProvider({
          shim: { baseUrl: shim.baseUrl, apiKey: shim.apiKey },
          providerId: PROVIDER,
          displayName: PROVIDER_NAME,
          catalog: catalogForPicker
        })
        const wiring = createDoubaoProfiles({
          providerId: PROVIDER,
          displayName: PROVIDER_NAME,
          shim: { apiKey: shim.apiKey },
          provider,
          // Read live on every request: the card writes settings.effort and the
          // next turn must use it without re-registering the adapter.
          effort: () => effectiveEffort(settings(), catalogForPicker())
        })
        return ctx.llm.registerAdapter([PROVIDER], new PiAiAdapter({
          profiles: () => wiring.profiles,
          resolveApiKey: wiring.resolveApiKey,
          auth: wiring.auth
        }))
      }
      release?.()
      release = registration()
      if (typeof ctx.llm.registerConfigurableProviders === 'function') {
        releaseDirectory?.()
        releaseDirectory = ctx.llm.registerConfigurableProviders([{
          provider: PROVIDER,
          displayName: PROVIDER_NAME,
          settingsNs: settingsNs(),
          settingsPath: [],
          declared: false
        }])
      }
      ctx.logger?.info?.('dsh-connect-doubao: shim listening on ' + shim.baseUrl)
    } catch (error) {
      ctx.logger?.warn?.('dsh-connect-doubao: shim startup failed', error)
    }
  }

  ctx.effect(() => {
    ensureRegistration()
    return () => {
      release?.()
      release = undefined
      releaseDirectory?.()
      releaseDirectory = undefined
      // The shim owns a listening socket and a headless browser; without this a
      // reload leaves both behind for good.
      if (shim !== undefined) {
        void shim.stop().catch(() => {})
        shim = undefined
      } else {
        void closePageTransport()
      }
    }
  })

  ctx.on?.('loader/volatile-update', () => {
    try {
      ensureRegistration()
    } catch (error) {
      ctx.logger?.warn?.('dsh-connect-doubao: provider re-registration failed', error)
    }
  })

  // Warm the catalogue, then keep it warm. A menu refresh never adds or removes
  // a row on its own — it updates names and prices — so a change here is safe to
  // apply to the running provider.
  const refreshAndPublish = async (options) => {
    try {
      await refreshCatalog(loadCredentials(), options)
      ensureRegistration()
    } catch {}
  }
  Promise.resolve().then(() => refreshAndPublish())

  ctx.effect(() => {
    let stopped = false
    let timer
    let failures = 0
    const intervalMs = 6 * 3600 * 1000
    const schedule = () => {
      if (stopped) return
      // Jitter by up to 10% (capped at 15 minutes) so many installs do not all
      // hit the menu endpoint on the same minute, and back off on failure.
      const backoff = failures === 0 ? 0 : Math.min(intervalMs, 5 * 60000 * Math.pow(3, failures - 1))
      const jitter = Math.random() * Math.min(intervalMs * 0.1, 15 * 60000)
      timer = setTimeout(async () => {
        try {
          await refreshCatalog(loadCredentials(), { force: true })
          failures = 0
          ensureRegistration()
        } catch {
          failures += 1
        }
        schedule()
      }, intervalMs + jitter + backoff)
      timer.unref?.()
    }
    schedule()
    return () => {
      stopped = true
      if (timer !== undefined) clearTimeout(timer)
    }
  }, 'dsh-connect-doubao: catalogue refresh')

  ctx.inject(['settings'], (settingsCtx) => {
    try {
      settingsCtx.effect(() => settingsCtx.settings.configure({ auto: true }, ctx.fiber))
    } catch (error) {
      ctx.logger?.warn?.('dsh-connect-doubao: settings presentation registration failed', error)
    }
  })

  /**
   * Register the image tool.
   *
   * `doubao_draw_image` is the only capability here that spends the account's
   * own quota on the model's initiative, so it stays behind the saved switch:
   * with toolEmulation or imageTool off the tool is never registered, and the
   * model cannot ask for something it cannot see.
   */
  ctx.inject(['tools'], (toolCtx) => {
    try {
      const register = () => {
        if (settings().imageTool !== true) return () => {}
        return toolCtx.tools.register(imageToolDefinition())
      }
      toolCtx.effect(register, 'dsh-connect-doubao: image tool')
    } catch (error) {
      ctx.logger?.warn?.('dsh-connect-doubao: image tool registration failed', error)
    }
  })

  ctx.inject(['webServer'], (webCtx) => {
    try {
      webCtx.effect(() => registerRoutes(webCtx, {
        providers: () => ctx.llm.listProviders(),
        risk: () => riskRemaining(),
        onChanged: () => {
          try {
            ensureRegistration()
          } catch (error) {
            ctx.logger?.warn?.('dsh-connect-doubao: provider refresh after a settings write failed', error)
          }
        }
      }))
    } catch (error) {
      ctx.logger?.warn?.('dsh-connect-doubao: web route registration failed', error)
    }
  })
}


/**
 * The raw ToolDefinition for `doubao_draw_image` in the shape DSH 0.3's
 * `tools.register()` accepts.
 *
 * DSH 0.3 validates `output` at registration: `output.render` is mandatory, and
 * both `parameters` and `output.schema` are plain JSON Schema (property
 * optionality is the parent object's `required` array, not `required: true`).
 * `defineTool()` would compile the shorthand, but this plugin registers
 * directly and avoids adding a dsh-tools dependency just for that.
 * @returns {object} a fresh ToolDefinition
 */
export function imageToolDefinition() {
  return {
    name: 'doubao_draw_image',
    description: '用豆包生图画一张图并返回图片 URL。会真实消耗豆包额度。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        prompt: { type: 'string', description: '画面描述（主体、风格、构图、光线）。' }
      },
      required: ['prompt']
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          images: { type: 'array', items: { type: 'string' } },
          reply: { type: 'string' },
          note: { type: 'string' }
        },
        required: ['images']
      },
      render: (_args, value) => {
        const images = Array.isArray(value?.images) ? value.images : []
        const parts = []
        if (typeof value?.reply === 'string' && value.reply !== '') parts.push(value.reply)
        if (images.length > 0) parts.push(images.join('\n'))
        if (typeof value?.note === 'string' && value.note !== '') parts.push(value.note)
        return [{ type: 'text', text: parts.length > 0 ? parts.join('\n\n') : '豆包没有返回图片。' }]
      }
    },
    execute: async (args, exec) => {
      const usable = usableAccounts()
      const session = usable.length > 0 ? usable[0].credentials : loadCredentials()
      if (!session.ok) throw new Error('豆包未登录：先运行 dsh-connect-doubao login')
      const result = await drawImage(session, String(args?.prompt ?? ''), exec?.signal)
      return {
        images: result.images,
        reply: result.reply,
        note: result.images.length === 0 ? '豆包没有返回图片（可能是内容策略或额度不足）。' : '图片链接约 24 小时后失效，请及时保存。'
      }
    }
  }
}

export default { name, inject, Config, apply }