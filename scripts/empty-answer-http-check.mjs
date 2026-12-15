// End-to-end check of the empty-answer guard: a real DoubaoShim, a real HTTP
// request, and a stubbed page transport that replays a thinking-only reply.
// Without the guard this answered finish_reason 'stop' with zero content blocks,
// which the host recorded as a completed turn — the blank answer a user saw.
import { mkdtempSync, copyFileSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const lib = new URL('../lib/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const work = mkdtempSync(join(tmpdir(), 'doubao-shim-'))
for (const name of readdirSync(lib)) {
  if (!name.endsWith('.js')) continue
  if (name === 'page-transport.js') continue
  copyFileSync(join(lib, name), join(work, name))
}

// The stub speaks the same contract as the real transport: it hands raw frame
// blocks to onChunk. THINK_ONLY switches the reply between a thinking-only
// answer and a normal one.
writeFileSync(join(work, 'page-transport.js'), [
  'export let lastPrompt = \'\'',
  'export async function chat(bodyJson, onChunk) {',
  '  const body = JSON.parse(bodyJson)',
  '  lastPrompt = JSON.stringify(body)',
  '  const thinking = { block_type: 10040, block_id: \'b1\', content: { text_block: { text: \'先设计鹈鹕的形象，再画自行车\' } } }',
  '  const prose = { block_type: 10000, block_id: \'b2\', content: { text_block: { text: \'好的，已生成。\' } } }',
  '  const frames = []',
  '  const push = (event, data) => frames.push(\'event: \' + event + \'\\ndata: \' + JSON.stringify(data) + \'\\n\\n\')',
  '  if (globalThis.__THINK_ONLY__ !== false) {',
  '    push(\'STREAM_MSG_NOTIFY\', { content: { content_block: [thinking] } })',
  '  } else {',
  '    push(\'STREAM_MSG_NOTIFY\', { content: { content_block: [thinking] } })',
  '    push(\'CHUNK_DELTA\', { text: \'好的，已生成。\' })',
  '    push(\'STREAM_MSG_NOTIFY\', { content: { content_block: [prose] } })',
  '  }',
  '  push(\'SSE_REPLY_END\', {})',
  '  for (const frame of frames) onChunk(frame)',
  '  return { status: 200 }',
  '}',
  'export async function shutdown() {}',
  ''
].join('\n'))

const { DoubaoShim } = await import('file://' + join(work, 'shim.js').replace(/\\/g, '/'))
const shim = new DoubaoShim({
  credentials: () => ({ ok: true, header: 'sid=stub' }),
  settings: () => ({ defaultModel: '5', effort: 'high', deepThink: true, systemPromptMode: 'brief' }),
  catalog: () => [{ key: '5', name: '豆包 2.1 Pro', mode: '1' }]
})
await shim.start()

const ask = async () => {
  const res = await fetch(shim.baseUrl + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + shim.apiKey },
    body: JSON.stringify({
      model: '5',
      stream: true,
      messages: [{ role: 'user', content: [{ type: 'text', text: '画一只骑自行车的鹈鹕' }] }]
    })
  })
  return await res.text()
}

let failed = 0
const check = (name, ok, detail) => {
  if (ok) { console.log('ok   ' + name); return }
  failed += 1
  console.log('FAIL ' + name + (detail === undefined ? '' : ' -> ' + String(detail).slice(0, 200)))
}

globalThis.__THINK_ONLY__ = true
const emptyTurn = await ask()
check('thinking-only reply reports an error frame', emptyTurn.includes('"error"'), emptyTurn.slice(0, 160))
check('the error names EMPTY_RESPONSE', emptyTurn.includes('EMPTY_RESPONSE'))
check('no finish_reason stop was sent', !emptyTurn.includes('"finish_reason":"stop"'))
check('the reasoning still reached the client', emptyTurn.includes('reasoning_content'))

globalThis.__THINK_ONLY__ = false
const normalTurn = await ask()
check('a normal reply still finishes with stop', normalTurn.includes('"finish_reason":"stop"'))
check('a normal reply carries no error frame', !normalTurn.includes('"error"'))
check('a normal reply streams its text', normalTurn.includes('好的，已生成'))

await shim.stop()
console.log(failed === 0 ? 'EMPTY_ANSWER_HTTP_OK' : 'EMPTY_ANSWER_HTTP_FAILED ' + failed)
process.exitCode = failed === 0 ? 0 : 1
