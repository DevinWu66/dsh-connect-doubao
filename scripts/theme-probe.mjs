import { readFileSync } from 'node:fs'
const src = readFileSync(process.argv[2] ?? 'C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao/lib/client.js', 'utf8')
const fnMatch = /function themeOf\(\) \{[\s\S]*?\n    \}/.exec(src)
if (fnMatch === null) { console.log('FAIL themeOf not found'); process.exit(1) }
const factory = new Function('document', 'getComputedStyle', fnMatch[0] + '; return themeOf')
const cases = [
  { body: 'rgb(16,16,18)', html: 'rgb(16,16,18)', want: 'dark' },
  { body: 'rgb(250,250,250)', html: 'rgb(250,250,250)', want: 'light' },
  // The common real case: body is transparent, the wrapper carries the colour.
  { body: 'rgba(0,0,0,0)', html: 'rgb(255,255,255)', want: 'light' },
  { body: 'rgba(0,0,0,0)', html: 'rgb(20,22,26)', want: 'dark' },
  { body: 'rgba(255,255,255,0.3)', html: 'rgb(18,18,20)', want: 'dark' }
]
let failed = 0
for (const c of cases) {
  const map = { body: { backgroundColor: c.body }, html: { backgroundColor: c.html } }
  const doc = { body: map.body, documentElement: map.html }
  const got = factory(doc, (node) => ({ backgroundColor: node.backgroundColor }))()
  const ok = got === c.want
  if (!ok) failed += 1
  console.log((ok ? 'PASS ' : 'FAIL ') + 'body=' + c.body + ' html=' + c.html + ' -> ' + got)
}
const bare = factory(undefined, () => ({ backgroundColor: 'rgb(0,0,0)' }))()
console.log((bare === 'dark' ? 'PASS ' : 'FAIL ') + 'no document -> ' + bare)
console.log('failed', failed)
