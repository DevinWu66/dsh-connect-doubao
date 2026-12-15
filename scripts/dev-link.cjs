#!/usr/bin/env node
/**
 * Link the peer packages this plugin imports from the local DSH runtime into
 * this repository so Node can resolve them during development and tests.
 *
 * DSH 0.3 ships its runtime inside resources/app.asar. Point DSH_RUNTIME_ROOT
 * (or --runtime=<dir>) at an extracted copy of app.asar/dsh. A sibling
 * ../.dsh-host-030rc2/dsh extraction is picked up automatically for local work.
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const profile = process.env.DSH_PROFILE || path.join(os.homedir(), '.dsh', 'profiles', 'desktop')
const argRuntime = process.argv.slice(2).find((arg) => arg.startsWith('--runtime='))?.slice('--runtime='.length)

const candidates = [
  process.env.DSH_RUNTIME_ROOT,
  argRuntime,
  path.join(root, '..', '.dsh-host-030rc2', 'dsh'),
  path.join(root, '..', '.dsh-host', 'dsh'),
  'D:/DSH_DESKTOP/resources/app/dsh',
  'D:/DSH_DESKTOP/resources/app.asar.unpacked/dsh',
].filter((value) => typeof value === 'string' && value !== '')

const runtime = candidates.find((dir) => fs.existsSync(path.join(dir, 'node_modules', '@deepseek-ai', 'dsh-llm', 'package.json')))
if (runtime === undefined) {
  console.error('DSH runtime not found. Set DSH_RUNTIME_ROOT or pass --runtime=<extracted app.asar/dsh>')
  process.exit(1)
}

const targets = {
  'puppeteer-core': path.join(profile, 'node_modules', 'puppeteer-core'),
  '@deepseek-ai/dsh-llm': path.join(runtime, 'node_modules', '@deepseek-ai', 'dsh-llm'),
  '@deepseek-ai/dsh-llm-pi-ai': path.join(runtime, 'node_modules', '@deepseek-ai', 'dsh-llm-pi-ai'),
  '@deepseek-ai/dsh-tools': path.join(runtime, 'node_modules', '@deepseek-ai', 'dsh-tools'),
  '@deepseek-ai/schemastery': path.join(runtime, 'node_modules', '@deepseek-ai', 'schemastery'),
  '@earendil-works/pi-ai': path.join(runtime, 'node_modules', '@earendil-works', 'pi-ai'),
}

for (const [name, target] of Object.entries(targets)) {
  const dest = path.join(root, 'node_modules', name)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  try { fs.rmSync(dest, { recursive: true, force: true }) } catch {}
  if (!fs.existsSync(path.join(target, 'package.json'))) {
    console.log('skip (missing)', name, target)
    continue
  }
  fs.symlinkSync(target, dest, 'junction')
  console.log('linked', name, '->', target)
}
