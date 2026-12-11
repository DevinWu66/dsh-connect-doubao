const fs = require('node:fs'), path = require('node:path')
const root = "C:/Users/devin/Documents/deepseek-harness/default-workspace/dsh-connect-doubao"
const targets = {
  'puppeteer-core': 'C:/Users/devin/.dsh/profiles/desktop/node_modules/puppeteer-core',
  '@deepseek-ai/dsh-llm': 'D:/DSH_DESKTOP/resources/app/dsh/node_modules/@deepseek-ai/dsh-llm',
  '@deepseek-ai/dsh-llm-pi-ai': 'D:/DSH_DESKTOP/resources/app/dsh/node_modules/@deepseek-ai/dsh-llm-pi-ai',
  '@deepseek-ai/schemastery': 'D:/DSH_DESKTOP/resources/app/dsh/node_modules/@deepseek-ai/schemastery',
  '@earendil-works/pi-ai': 'D:/DSH_DESKTOP/resources/app/dsh/node_modules/@earendil-works/pi-ai'
}
for (const [name, target] of Object.entries(targets)) {
  const dest = path.join(root, 'node_modules', name)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  try { fs.rmSync(dest, { recursive: true, force: true }) } catch {}
  if (!fs.existsSync(target)) { console.log('missing', target); continue }
  fs.symlinkSync(target, dest, 'junction')
  console.log('linked', name)
}
