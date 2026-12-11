import { readFileSync } from 'node:fs'
const src = readFileSync("C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao" + '/lib/client.js', 'utf8')
const checks = {
  'dropdown offers off': src.includes("'off', 'low', 'medium', 'high', 'xhigh', 'max'"),
  'effort labels localized': src.includes("t('effort.' + id)"),
  'deepThink ties effort': src.includes("writeSetting('effort', next ? 'high' : 'off')"),
  'deepThink reads effort': src.includes("settings.effort !== 'off'"),
}
let failed = 0
for (const [k, v] of Object.entries(checks)) { if (!v) failed += 1; console.log((v ? 'PASS ' : 'FAIL ') + k) }
console.log('failed', failed)
