import plugin from '../lib/index.js'
const registered = []
const routes = []
const disposers = []
const ctx = {
  logger: { warn: (...a) => console.log('WARN', ...a), info: () => {}, error: (...a) => console.log('ERR', ...a) },
  fiber: { entry: { options: { id: 'include:dsh-connect-doubao' } } },
  effect(fn) { const d = fn(); if (typeof d === 'function') disposers.push(d); return d },
  on(name, fn) { console.log('on', name) },
  inject(services, cb) {
    console.log('inject', services.join(','))
    const child = {
      effect: (fn) => { const d = fn(); if (typeof d === 'function') disposers.push(d); return d },
      settings: { configure: () => () => {} },
      tools: { register: () => () => {} },
      webServer: { register: (route) => { routes.push(route); return () => {} } }
    }
    cb(child)
  },
  llm: {
    registerAdapter(providers, adapter) { registered.push({ providers, adapter }); return () => {} },
    listProviders() { return [{ id: 'doubao', name: '豆包（Doubao）' }] },
    registerConfigurableProviders(entries) { console.log('directory', JSON.stringify(entries)); return () => {} }
  }
}
plugin.apply(ctx, {})

await new Promise((r) => setTimeout(r, 4000))
console.log('providers', registered.map(r => r.providers))
console.log('adapter methods', ['listModels','resolveModel','stream','providerInfo','prepareCall'].map(m => m + ':' + typeof registered[0].adapter[m]).join(' '))
console.log('routes', routes.map(r => r.kind + ' ' + r.path))
// hit the status route handler with a fake req/res
const status = routes.find(r => r.path.endsWith('/status'))
const res = { writeHead(s, h) { this.status = s }, end(body) { this.body = body } }
await status.handler({ method: 'GET', headers: { host: '127.0.0.1:9528' }, socket: { localAddress: '127.0.0.1' } }, res)
console.log('status', res.status, String(res.body).slice(0, 400))
const quota = routes.find(r => r.path.endsWith('/quota'))
const res2 = { writeHead(s) { this.status = s }, end(b) { this.body = b } }
await quota.handler({ method: 'GET', headers: { host: '127.0.0.1:9528' }, socket: { localAddress: '127.0.0.1' } }, res2)
console.log('quota', res2.status, String(res2.body).slice(0, 500))
for (const d of disposers) try { d() } catch (e) { console.log('dispose err', e.message) }