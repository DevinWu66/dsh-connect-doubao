import { readFileSync } from 'node:fs'
const target = process.argv[2] ?? 'C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao/lib/client.js'
const source = readFileSync(target, 'utf8')
const state = []
let cursor = 0
const effects = []
const react = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (init) => { const i = cursor++; if (!(i in state)) state[i] = typeof init === 'function' ? init() : init; return [state[i], (v) => { state[i] = typeof v === 'function' ? v(state[i]) : v }] },
  useEffect: (fn) => { effects.push(fn) },
  useCallback: (f) => f,
  useRef: (v) => ({ current: v }),
  useMemo: (f) => f()
}
// A body the plugin's routes actually return, so the loaders complete instead of throwing.
const bodies = {
  '/plugins/dsh-connect-doubao/status': { ok: true, signedIn: true, daysLeft: 29, capturedIdentity: true, providers: [{ id: 'doubao' }], settings: { enabledModelIds: ['5'], defaultModel: '5', effort: 'high', systemPromptMode: 'brief' } },
  '/plugins/dsh-connect-doubao/quota': { ok: true, quota: { plan: '个人订阅', windows: [{ label: '', usedPercent: 8, usedAmount: '700', totalAmount: '9000', endTime: 1798193133075 }] } },
  '/plugins/dsh-connect-doubao/models': { ok: true, source: 'menu', models: [{ key: '5', name: '豆包 2.1 Pro', rate: '0.65x', multiplier: 0.65, rate2: null }, { key: '9', name: '自动', rate: '小额免费', tag: '小额免费' }] },
  '/plugins/dsh-connect-doubao/accounts': { ok: true, active: 'default', accounts: [{ id: 'default', label: '默认账号', present: true }] },
  '/plugins/dsh-connect-doubao/rate': { ok: true, rate: { active: true, model: '5', tps: 46.2, ttftMs: 2823, samples: 3 } }
}
globalThis.bodies = bodies
globalThis.fetch = async (url) => {
  const path = String(url).replace(/^https?:\/\/[^/]+/, '')
  const payload = bodies[path.split('?')[0]] ?? { ok: true }
  return { ok: true, status: 200, json: async () => payload }
}
let captured
globalThis.window = { __ModuleLoader__: { load: (r) => { captured = r } }, location: { origin: 'http://127.0.0.1:7093' } }
globalThis.document = { head: { appendChild: () => {} }, createElement: () => ({ dataset: {}, textContent: '' }), querySelector: () => null }
new Function('window', source)(globalThis.window)
const ex = captured.factory(() => react)
const regs = []
ex.apply({
  effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
  locale: { register: () => () => {}, bind: () => (k, p) => (p ? k + JSON.stringify(p) : k) },
  slots: { inject: (n, cb) => cb(), register: (s, c) => { regs.push({ s, c }); return () => {} } }
})
const card = regs.find((r) => r.s.name === 'settings.section').c
const flush = async () => { for (const fn of effects.splice(0)) { try { fn() } catch (e) { console.log('EFFECT THREW', e.message) } } await new Promise((r) => setTimeout(r, 30)) }
const resolve = (n) => (n !== null && typeof n === 'object' && !Array.isArray(n) && typeof n.type === 'function') ? n.type({ ...n.props, children: n.children.length === 1 ? n.children[0] : n.children }) : n
const walk = (n, out) => {
  const node = resolve(n)
  if (node === null || node === undefined || node === false) return
  if (Array.isArray(node)) { node.forEach((c) => walk(c, out)); return }
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return }
  if (typeof node !== 'object') return
  out.push(node)
  if (Array.isArray(node.children)) node.children.forEach((c) => walk(c, out))
}
let failed = 0
cursor = 0; state.length = 0
let tree
try { tree = card({ t: (k, p) => (p ? k + JSON.stringify(p) : k) }) } catch (e) { console.log('CARD THREW', e.message); failed += 1 }
await flush()
for (const tab of ['account', 'models', 'capability', 'diagnostic']) {
  state[0] = tab
  cursor = 0
  let out = []
  try { walk(card({ t: (k) => k }), out) } catch (e) { console.log('TAB', tab, 'THREW', e.message); failed += 1; continue }
  const body = out.filter((x) => typeof x === 'string')
  const leaked = body.filter((x) => x === 'state.loading')
  console.log('tab', tab, 'nodes', out.length, 'loadingLeft', leaked.length)
}
// The readout is a CHILD element, so the first walk is what invokes it and
// registers its effect. Only after that effect runs does a second walk see
// data — a single walk would always render the loading state and look broken.
const pill = regs.find((r) => r.s.name === 'conversation.input.right').c
// DSH 0.3 projection shape: { lastUsed, pending }. Pending outranks lastUsed.
const pillProps = { t: (k, p2) => (p2 ? k + JSON.stringify(p2) : k), useProjection: () => ({ lastUsed: null, pending: { provider: 'doubao', model: '5' } }) }
cursor = 0
state.length = 0
let pillTree
try { pillTree = pill(pillProps); walk(pillTree, []) } catch (e) { console.log('PILL THREW', e.message); failed += 1 }
await flush()
cursor = 0
try { pillTree = pill(pillProps) } catch (e) { console.log('PILL RETHROW', e.message); failed += 1 }
const pillOut = []
walk(pillTree, pillOut)
const pillText = pillOut.filter((x) => typeof x === 'string')
console.log('pill nodes', pillOut.length, 'text', JSON.stringify(pillText.slice(0, 5)))
if (pillOut.length === 0) { console.log('FAIL pill rendered nothing'); failed += 1 }
// The label must show the live rate while a turn streams.
if (!pillText.some((x) => String(x).includes('46.2'))) { console.log('FAIL live rate not shown'); failed += 1 } else { console.log('PASS live rate shown') }
cursor = 0
const otherTree = pill({ t: (k) => k, useProjection: () => ({ lastUsed: { provider: 'deepseek' }, pending: null }) })
console.log('pill other provider', otherTree === null ? 'null (correct)' : 'rendered (wrong)')
if (otherTree !== null) failed += 1
console.log('failed', failed)
process.exit(failed === 0 ? 0 : 1)
