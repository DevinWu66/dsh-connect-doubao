import { readFileSync } from 'node:fs'

const state = []
let cursor = 0
const effects = []
function useState(initial) {
  const index = cursor++
  if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial
  return [state[index], (next) => { state[index] = typeof next === 'function' ? next(state[index]) : next }]
}
function useCallback(fn) { return fn }
function useEffect(fn) { effects.push(fn) }
function useRef(value) { return { current: value } }
const react = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState, useEffect, useCallback, useMemo: (fn) => fn(), useRef
}

let captured
globalThis.window = { __ModuleLoader__: { load: (record) => { captured = record } } }
const source = readFileSync('C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao/lib/client.js', 'utf8')
new Function('window', source)(globalThis.window)
const exports = captured.factory((name) => (name === 'react' ? react : react))
console.log('id', captured.id, '| exports', Object.keys(exports).join(','), '| inject', JSON.stringify(exports.inject))

const callbacks = []
const registrations = []
const ctx = {
  effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
  locale: {
    register: (ns) => { console.log('locale.register', ns); return () => {} },
    bind: () => (key, params) => (params ? key + JSON.stringify(params) : key)
  },
  slots: {
    inject: (name, cb) => { callbacks.push(name); return cb() },
    register: (spec, component) => { registrations.push({ spec, component }); return () => {} }
  }
}
exports.apply(ctx)
console.log('slots.inject asked:', callbacks.join(', '))
console.log('registered:', registrations.map((r) => r.spec.name + ' id=' + r.spec.id + ' order=' + r.spec.order + ' -> ' + r.component.name).join(' | '))

// render the settings card once with the stub hooks
const card = registrations.find((r) => r.spec.name === 'settings.section')
const injected = card.spec.inject()
console.log('injected props keys', Object.keys(injected).join(','))
cursor = 0
const tree = card.component(injected)
console.log('card root type', tree.type, 'children', tree.children.length)
const labels = []
const walk = (node) => {
  if (node === null || node === undefined || node === false) return
  if (Array.isArray(node)) { node.forEach(walk); return }
  if (typeof node !== 'object') { labels.push(String(node)); return }
  if (node.children) node.children.forEach(walk)
}
walk(tree)
console.log('text nodes sample', JSON.stringify(labels.slice(0, 12)))
// A real recursive renderer: invoking function components is the only way to
// execute the capability and diagnostic tabs, and an error thrown inside any of
// them would otherwise surface in the user's settings page instead of here.
const renderDeep = (node, out, depth) => {
  if (depth > 40) return
  if (node === null || node === undefined || node === false || node === true) return
  if (Array.isArray(node)) { for (const child of node) renderDeep(child, out, depth); return }
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return }
  if (typeof node !== 'object') return
  if (typeof node.type === 'function') {
    const produced = node.type(Object.assign({}, node.props, { children: node.children.length === 1 ? node.children[0] : node.children }))
    renderDeep(produced, out, depth + 1)
    return
  }
  if (node.type === 'button') out.push('[button]')
  if (node.type === 'input') out.push('[input]')
  if (node.type === 'select') out.push('[select]')
  renderDeep(node.children, out, depth + 1)
}

const cardSpec = registrations.find((r) => r.spec.name === 'settings.section')
for (const tabName of ['account', 'models', 'capability', 'diagnostic']) {
  cursor = 0
  state.length = 0
  let report = ''
  try {
    const tree = cardSpec.component(cardSpec.spec.inject())
    // Switch the tab by invoking the card again with the tab already set.
    state[0] = tabName
    const tabbed = cardSpec.component(cardSpec.spec.inject())
    const out = []
    renderDeep(tabbed, out, 0)
    report = out.filter((x) => x.startsWith('[')).length + ' controls, ' + out.length + ' nodes'
  } catch (e) { report = 'THREW ' + e.message }
  console.log('tab', tabName, '->', report)
}

// The stylesheet is the new surface: assert it is emitted once and is guarded.
let created = 0
const head = { appendChild: () => { created += 1 } }
globalThis.document = {
  head,
  createElement: () => ({ dataset: {}, textContent: '' }),
  querySelector: () => null
}
cursor = 0
state.length = 0
cardSpec.component(cardSpec.spec.inject())
console.log('stylesheets installed', created)
const cssSource = readFileSync("C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao" + '/lib/client.js', 'utf8')
const cssBlock = cssSource.slice(cssSource.indexOf('const CSS = ['), cssSource.indexOf(".join('\\n')", cssSource.indexOf('const CSS = [')))
const rules = (cssBlock.match(/'\./g) || []).length
console.log('css rules', rules, '| has keyframes', cssBlock.includes('@keyframes'), '| has reduced-motion', cssBlock.includes('prefers-reduced-motion'))
