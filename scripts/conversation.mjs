import { DoubaoAdapter } from '../lib/adapter.js'
import { loadCredentials } from '../lib/credentials.js'
import { refreshCatalog, currentModels } from '../lib/catalog.js'
import { conversationCount } from '../lib/conversation.js'
const creds = loadCredentials()
await refreshCatalog(creds, { force: true })
const settings = { defaultModel: '0', effort: 'low', deepThink: false, contextWindow: 128000, maxTokens: 8192 }
const adapter = new DoubaoAdapter({ catalog: () => currentModels(), credentials: () => creds, settings: () => settings })
const msgs = [{ role: 'user', content: [{ type: 'text', text: '记住数字 42，只回答"好"' }] }]
let out = ''
for await (const c of adapter.stream({ provider:'doubao', model:'0', messages: msgs, reasoningEffort: 'low' })) if (c.type === 'text-delta') out += c.text
console.log('TURN1', JSON.stringify(out), 'conv', conversationCount())
msgs.push({ role: 'assistant', content: [{ type: 'text', text: out }] })
msgs.push({ role: 'user', content: [{ type: 'text', text: '我刚才让你记住的数字是多少？只回答数字' }] })
let out2 = ''
for await (const c of adapter.stream({ provider:'doubao', model:'0', messages: msgs, reasoningEffort: 'low' })) if (c.type === 'text-delta') out2 += c.text
console.log('TURN2', JSON.stringify(out2), 'conv', conversationCount())
