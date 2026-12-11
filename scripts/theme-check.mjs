import { readFileSync } from 'node:fs'
const src = readFileSync(process.argv[2] ?? 'C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao/lib/client.js', 'utf8')
const checks = {
  'theme probe exists': src.includes('function themeOf'),
  'card carries data-theme': src.includes("'data-theme': theme"),
  'color-scheme set inline': src.includes('colorScheme: theme'),
  'fields use theme vars': src.includes('var(--dsbd-field-bg)'),
  'dark palette declared': src.includes('[data-theme="dark"]'),
  'light palette declared': src.includes('[data-theme="light"]'),
  'option explodes tokens': src.includes('.dsbd-select option{background:var(--dsbd-field-bg)'),
  'no transparent field bg': !src.includes('background:transparent;color:inherit;width:180px'),
  'appearance reset on select': src.includes('-webkit-appearance:none'),
}
let failed = 0
for (const [k, v] of Object.entries(checks)) { if (!v) failed += 1; console.log((v ? 'PASS ' : 'FAIL ') + k) }
console.log('failed', failed)
