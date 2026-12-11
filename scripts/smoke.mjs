import { DoubaoAdapter } from '../lib/adapter.js'
import { loadCredentials } from '../lib/credentials.js'
import { refreshCatalog, currentModels, catalogSource } from '../lib/catalog.js'
import { buildPrompt, parseToolCalls, TOOL_FENCE } from '../lib/prompt.js'

const creds = loadCredentials()
console.log('creds.ok', creds.ok, creds.reason ?? '')
await refreshCatalog(creds, { force: true })
console.log('catalog', catalogSource(), currentModels().length)

const models = currentModels()
const settings = { enabledModelIds: [], defaultModel: '0', effort: 'high', deepThink: true, toolEmulation: true, contextWindow: 128000, maxTokens: 8192 }
const adapter = new DoubaoAdapter({
  catalog: () => models,
  credentials: () => creds,
  settings: () => settings
})

console.log('listModels', (await adapter.listModels('doubao')).slice(0, 3))
console.log('resolveModel', await adapter.resolveModel('doubao', '0'))

// 1) plain text turn
const chunks = []
for await (const chunk of adapter.stream({
  provider: 'doubao', model: '0',
  messages: [{ role: 'user', content: [{ type: 'text', text: '只回答两个字：你好' }] }],
  reasoningEffort: 'low'
})) chunks.push(chunk)
const text = chunks.filter(c => c.type === 'text-delta').map(c => c.text).join('')
const think = chunks.filter(c => c.type === 'reasoning-delta').map(c => c.text).join('')
const finish = chunks.find(c => c.type === 'finish')
const usage = chunks.find(c => c.type === 'usage')
console.log('TURN1 text=', JSON.stringify(text), 'thinkLen=', think.length, 'finish=', JSON.stringify(finish?.reason), 'usage=', JSON.stringify(usage?.usage))

// 2) tool emulation turn
const toolDefs = [{
  name: 'read_file',
  description: '读取一个文本文件',
  parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }
}]
const chunks2 = []
for await (const chunk of adapter.stream({
  provider: 'doubao', model: '0',
  messages: [{ role: 'user', content: [{ type: 'text', text: '用 read_file 读取 C:/tmp/a.txt，不要解释。' }] }],
  tools: toolDefs,
  reasoningEffort: 'low'
})) chunks2.push(chunk)
const calls = chunks2.filter(c => c.type === 'block-end' && c.block?.type === 'tool-call').map(c => c.block)
const text2 = chunks2.filter(c => c.type === 'text-delta').map(c => c.text).join('')
console.log('TURN2 text=', JSON.stringify(text2).slice(0,200), 'calls=', JSON.stringify(calls).slice(0,300), 'finish=', JSON.stringify(chunks2.find(c=>c.type==='finish')?.reason))

// 3) parser unit checks
console.log('parseToolCalls', JSON.stringify(parseToolCalls('好的\n\n\`\`\`' + TOOL_FENCE + '\n{"name":"read_file","arguments":{"path":"C:/tmp/a.txt"}}\n\`\`\`', toolDefs, i => 'c'+i)))
console.log('buildPrompt', JSON.stringify(buildPrompt([{ role: 'system', content: [{type:'text',text:'S'}] }, { role: 'user', content: [{type:'text',text:'U'}] }])))
