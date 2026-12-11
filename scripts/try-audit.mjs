import { readFileSync } from 'node:fs'
const target = process.argv[2] ?? 'C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao/lib/client.js'
const src = readFileSync(target, 'utf8')
// Every try inside a handler must be paired with a catch: a finally-only block
// swallows the error and the control then looks dead rather than broken.
const tryCount = (src.match(/(^|[^\w])try \{/g) || []).length
const catchCount = (src.match(/\} catch \(/g) || []).length
const finallyCount = (src.match(/\} finally \{/g) || []).length
console.log('try', tryCount, 'catch', catchCount, 'finally', finallyCount)
console.log(catchCount === tryCount ? 'BALANCED' : 'UNGUARDED ' + (tryCount - catchCount))