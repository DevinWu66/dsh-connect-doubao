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
// fetch never resolves: this is exactly the state the user saw ("读取中…" forever).
globalThis.fetch = () => new Promise(() => {})
let captured
globalThis.window = { __ModuleLoader__: { load: (r) => { captured = r } }, location: { origin: 'http://127.0.0.1:1' } }
globalThis.document = { head: { appendChild: () => {} }, createElement: () => ({ dataset: {}, textContent: '' }), querySelector: () => null }
new Function('window', source)(globalThis.window)
const ex = captured.factory(() => react)
const regs = []
ex.apply({
  effect: (fn) => { fn(); return () => {} },
  locale: { register: () => () => {}, bind: () => (k) => k },
  slots: { inject: (n, cb) => cb(), register: (s, c) => { regs.push({ s, c }); return () => {} } }
})
const reg = regs.find((r) => r.s.name === 'conversation.input.right')
cursor = 0
state.length = 0
const tree = reg.c({ t: (k) => k, useProjection: () => ({ next: { provider: 'doubao' } }) })
const walk = (n, out) => {
  if (n === null || n === undefined) return
  if (Array.isArray(n)) { n.forEach((c) => walk(c, out)); return }
  if (typeof n === 'string') { out.push(n); return }
  if (typeof n !== 'object') return
  if (typeof n.type === 'function') { walk(n.type({ ...n.props, children: n.children }), out); return }
  walk(n.children, out)
}
const out = []
walk(tree, out)
console.log('pill before any response:', tree === null ? 'NULL (wrong)' : JSON.stringify(out.slice(0, 4)))
