import { readFileSync } from 'node:fs'
const src = readFileSync(process.argv[2] ?? 'C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao/lib/client.js', 'utf8')
const firstRenderGate = src.includes("if (status === undefined) return null")
console.log(firstRenderGate ? 'FAIL pill hidden before first fetch' : 'PASS pill renders before first fetch')
console.log(src.includes('const signedIn = status !== undefined && status.signedIn === true') ? 'PASS null-safe status' : 'FAIL null-unsafe status')
