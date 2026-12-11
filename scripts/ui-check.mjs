import { readFileSync } from 'node:fs'
const target = process.argv[2] ?? 'C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao/lib/client.js'
const source = readFileSync(target, 'utf8')
const state = []
let cursor = 0
const react = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (init) => { const i = cursor++; if (!(i in state)) state[i] = typeof init === 'function' ? init() : init; return [state[i], (v) => { state[i] = typeof v === 'function' ? v(state[i]) : v }] },
  useEffect: () => {}, useCallback: (f) => f, useRef: (v) => ({ current: v }), useMemo: (f) => f()
}
let captured
globalThis.window = { __ModuleLoader__: { load: (r) => { captured = r } } }
new Function('window', source)(globalThis.window)
const ex = captured.factory(() => react)
const regs = []
ex.apply({
  effect: (f) => { f(); return () => {} },
  locale: { register: () => () => {}, bind: () => (k) => k },
  slots: { inject: (n, cb) => cb(), register: (s, c) => { regs.push({ s, c }); return () => {} } }
})
const card = regs.find((r) => r.s.name === 'settings.section').c
const resolve = (node) => (node !== null && typeof node === 'object' && !Array.isArray(node) && typeof node.type === 'function')
  ? node.type({ ...node.props, children: node.children.length === 1 ? node.children[0] : node.children })
  : node
const texts = (node) => {
  const out = []
  const walk = (n) => {
    if (n === null || n === undefined || n === false || n === true) return
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (typeof n === 'string' || typeof n === 'number') { out.push(String(n)); return }
    if (typeof n !== 'object') return
    if (typeof n.type === 'function') { walk(resolve(n)); return }
    walk(n.children)
  }
  walk(node)
  return out
}
const collect = (node, out) => {
  const n = resolve(node)
  if (n === null || n === undefined || typeof n !== 'object') return
  if (Array.isArray(n)) { n.forEach((c) => collect(c, out)); return }
  out.push(n)
  if (Array.isArray(n.children)) n.children.forEach((c) => collect(c, out))
}
cursor = 0
state.length = 0
let tree = card({ t: (k) => k })
const EXPECT = { 'tab.account': 'account.section', 'tab.models': 'models.rateHint', 'tab.capability': 'cap.group.tools', 'tab.diagnostic': 'diag.group' }
let failed = 0
for (const [label, marker] of Object.entries(EXPECT)) {
  const nodes = []
  collect(tree, nodes)
  const button = nodes.find((n) => n.type === 'button' && texts(n).includes(label))
  if (button === undefined) { console.log('NO BUTTON', label); failed += 1; continue }
  button.props.onClick()
  cursor = 0
  tree = card({ t: (k) => k })
  const body = texts(tree)
  const ok = body.includes(marker)
  if (!ok) failed += 1
  console.log((ok ? 'PASS ' : 'FAIL ') + label + ' -> ' + marker)
}
const pillReg = regs.find((r) => r.s.name === 'conversation.input.right')
for (const [label, projection, wantNull] of [['other', { next: { provider: 'deepseek' } }, true], ['own', { next: { provider: 'doubao' } }, false], ['none', undefined, false]]) {
  cursor = 0
  state.length = 0
  const props = Object.assign({}, pillReg.s.inject(), { useProjection: () => projection })
  const out = pillReg.c(props)
  const ok = wantNull ? out === null : out !== null
  if (!ok) failed += 1
  console.log((ok ? 'PASS ' : 'FAIL ') + 'pill ' + label + ' -> ' + (out === null ? 'null' : 'element'))
}
const css = source.slice(source.indexOf('const CSS = ['), source.indexOf(".join('\\n')", source.indexOf('const CSS = [')))
console.log((css.includes('prefers-reduced-motion') ? 'PASS ' : 'FAIL ') + 'reduced-motion block')
console.log((css.includes(':active') ? 'PASS ' : 'FAIL ') + 'press feedback')
console.log((/scale\(0\)[^\d]/.test(css) ? 'FAIL ' : 'PASS ') + 'no scale(0) entrance')
console.log('failed', failed)
process.exit(failed === 0 ? 0 : 1)
