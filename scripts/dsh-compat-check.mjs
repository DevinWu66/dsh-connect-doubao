// Offline compatibility check against the DSH 0.3 llm-pi-ai adapter.
// Starts a loopback OpenAI-compatible server, wires the plugin's provider and
// profiles into the real PiAiAdapter, and exercises list/resolve/stream.
import { createServer } from 'node:http'
import { createDoubaoProfiles, createDoubaoProvider, PiAiAdapter } from '../lib/pi-ai.js'
import { imageToolDefinition } from '../lib/index.js'
import { assertSupportedJsonSchema, validateJsonSchemaValue } from '@deepseek-ai/dsh-tools'

let failed = 0
const check = (name, ok, detail) => {
  if (ok) { console.log('ok   ' + name); return }
  failed += 1
  console.log('FAIL ' + name + (detail === undefined ? '' : ' -> ' + detail))
}

const catalog = [
  { key: '0', name: '豆包 2.1 Pro', mode: '1', taskMode: false, rate: null, multiplier: 0.01, reasoning: [{ level: 3, name: '低' }, { level: 5, name: '高' }], contextWindow: 128000 },
  { key: 'person-minimax-m4', name: 'MiniMax M4', mode: '3', taskMode: true, itemId: '10001', extraParams: { memory_profile: '300k_230', total_window_size: '300000' }, rate: null, reasoning: [{ level: 3, name: '低' }, { level: 5, name: '高' }], contextWindow: 300000 },
]
const token = 'shim-test-token'
let captured
const server = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  let body = undefined
  try { body = JSON.parse(raw) } catch {}
  captured = { method: req.method, url: req.url, headers: req.headers, body }
  if (req.method !== 'POST' || !String(req.url).endsWith('/chat/completions')) {
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'not found' } }))
    return
  }
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' })
  const id = 'chatcmpl-compat', created = 1
  const send = (value) => res.write('data: ' + JSON.stringify(value) + '\n\n')
  send({ id, object: 'chat.completion.chunk', created, model: '0', choices: [{ index: 0, delta: { role: 'assistant', content: '你好' }, finish_reason: null }] })
  send({ id, object: 'chat.completion.chunk', created, model: '0', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })
  res.write('data: [DONE]\n\n')
  res.end()
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const address = server.address()
const port = typeof address === 'object' && address !== null ? address.port : 0
const baseUrl = 'http://127.0.0.1:' + String(port) + '/v1'

try {
  const provider = createDoubaoProvider({ shim: { baseUrl, apiKey: token }, providerId: 'doubao', displayName: '豆包（Doubao）', catalog: () => catalog })
  const wiring = createDoubaoProfiles({ providerId: 'doubao', displayName: '豆包（Doubao）', shim: { apiKey: token }, provider, effort: () => 'high' })
  const adapter = new PiAiAdapter({ profiles: () => wiring.profiles, resolveApiKey: wiring.resolveApiKey, auth: wiring.auth })

  const info = adapter.providerInfo('doubao')
  check('providerInfo keeps route id and display name', info.id === 'doubao' && info.name === '豆包（Doubao）', JSON.stringify(info))

  const models = await adapter.listModels('doubao')
  check('listModels returns both catalog rows', models.length === 2 && models.some((m) => m.id === '0') && models.some((m) => m.id === 'person-minimax-m4'), JSON.stringify(models))
  const first = models.find((m) => m.id === '0')
  check('label carries multiplier inside model name', first?.name === '豆包 2.1 Pro · x0.01', first?.name)
  check('text-only modality is declared', Array.isArray(first?.inputModalities) && first.inputModalities.length === 1 && first.inputModalities[0] === 'text', JSON.stringify(first?.inputModalities))

  const resolved = await adapter.resolveModel('doubao', 'person-minimax-m4')
  check('resolveModel carries context window', resolved?.context?.contextWindow === 300000, JSON.stringify(resolved?.context))
  const effortIds = Array.isArray(resolved?.reasoning?.efforts) ? resolved.reasoning.efforts.map((e) => e.id) : []
  check('reasoning efforts include off/low/high only', effortIds.includes('off') && effortIds.includes('low') && effortIds.includes('high') && !effortIds.includes('medium'), JSON.stringify(effortIds))

  const retry = adapter.providerRetryPolicy('doubao')
  check('provider retry policy reaches the host', retry?.maxRetries === 1, JSON.stringify(retry))
  const pricing = adapter.imageRequestPricing('doubao', '0')
  check('imageRequestPricing works for text-only model', pricing !== undefined && typeof pricing.priceImages === 'function')
  const target = adapter.imageRequestTarget('doubao', '0', { width: 10, height: 10, bytes: 100 })
  check('imageRequestTarget accepts DSH 0.3 image ref', typeof target?.width === 'number' && typeof target?.height === 'number', JSON.stringify(target))

  const chunks = []
  for await (const chunk of adapter.stream({
    provider: 'doubao',
    model: '0',
    messages: [{ role: 'user', content: [{ type: 'text', text: '只回答你好' }] }],
    reasoningEffort: 'high',
  })) chunks.push(chunk)
  const text = chunks.filter((c) => c.type === 'text-delta').map((c) => c.text).join('')
  const finish = chunks.find((c) => c.type === 'finish')
  check('stream returns assistant text', text === '你好', JSON.stringify(text))
  check('stream finishes with stop', finish?.reason?.kind === 'stop', JSON.stringify(finish?.reason))
  check('request reaches the shim with bearer token', captured?.headers?.authorization === 'Bearer ' + token, captured?.headers?.authorization)
  check('request body carries selected model and stream flag', captured?.body?.model === '0' && captured?.body?.stream === true, JSON.stringify({ model: captured?.body?.model, stream: captured?.body?.stream }))
  check('request body carries high reasoning effort', String(captured?.body?.reasoning_effort) === 'high' || String(captured?.body?.reasoning_effort) === '5', String(captured?.body?.reasoning_effort))

  const profile = wiring.profiles.get('doubao')
  check('profile carries DSH 0.3 defaulted image budget fields', profile.maxRequestImageBytes === 20 * 1024 * 1024 && profile.maxRequestImages === 50 && profile.imageOffloadCountQuantum === 10 && profile.requestImageBudgetCount === 20 && profile.requestImagePixelBudget === 2048 * 2048, JSON.stringify(profile))

  const tool = imageToolDefinition()
  let schemasOk = true
  try {
    assertSupportedJsonSchema(tool.parameters)
    assertSupportedJsonSchema(tool.output.schema)
  } catch (error) {
    schemasOk = false
    console.log('schema error: ' + String(error?.message ?? error))
  }
  check('image tool schemas pass DSH 0.3 validator', schemasOk)
  check('image tool parameters require prompt', validateJsonSchemaValue(tool.parameters, {}, '').length > 0 && validateJsonSchemaValue(tool.parameters, { prompt: 'cat' }, '').length === 0)
  const toolValue = { images: ['https://example.invalid/a.png'], reply: 'done', note: 'note' }
  check('image tool output validates canonical value', validateJsonSchemaValue(tool.output.schema, toolValue, '').length === 0)
  const rendered = typeof tool.output?.render === 'function' ? tool.output.render({}, toolValue) : undefined
  check('image tool output.render returns a text content block', Array.isArray(rendered) && rendered[0]?.type === 'text' && rendered[0].text.includes('https://example.invalid/a.png'), JSON.stringify(rendered))
} catch (error) {
  failed += 1
  console.log('FAIL threw ' + String(error?.stack ?? error))
} finally {
  await new Promise((resolve) => server.close(resolve))
}
console.log(failed === 0 ? 'DSH_COMPAT_CHECK_OK' : 'DSH_COMPAT_CHECK_FAILED ' + failed)
process.exit(failed === 0 ? 0 : 1)
