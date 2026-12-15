#!/usr/bin/env node
/**
 * Install this checkout into a DSH profile:
 *   1. copy the runtime files into <profile>/.local-packages/<name>
 *   2. link <profile>/node_modules/<name> to that copy
 *   3. add <name> to dependencies and dsh.profile.bundles in the profile manifest
 *
 * Usage: node scripts/install-to-profile.cjs [--profile <name>] [--profile-dir <dir>]
 * The default profile is DSH_PROFILE or the desktop profile under ~/.dsh/profiles.
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const args = process.argv.slice(2)
const valueOf = (flag) => {
  const at = args.indexOf(flag)
  return at >= 0 && at + 1 < args.length ? args[at + 1] : undefined
}

const explicitDir = valueOf('--profile-dir')
const profileArg = explicitDir ?? process.env.DSH_PROFILE ?? valueOf('--profile') ?? 'desktop'
const profileDir = explicitDir !== undefined || path.isAbsolute(profileArg) || profileArg.includes('/') || profileArg.includes('\\')
  ? path.resolve(explicitDir ?? profileArg)
  : path.join(os.homedir(), '.dsh', 'profiles', profileArg)
const profileManifest = path.join(profileDir, 'package.json')
if (!fs.existsSync(profileManifest)) {
  console.error('DSH profile not found: ' + profileDir)
  process.exit(1)
}

const dest = path.join(profileDir, '.local-packages', pkg.name)
fs.mkdirSync(path.dirname(dest), { recursive: true })
fs.rmSync(dest, { recursive: true, force: true })
fs.mkdirSync(dest, { recursive: true })
for (const item of ['package.json', 'cordis.patch.yml', 'README.md', 'LICENSE', 'lib']) {
  const from = path.join(root, item)
  if (!fs.existsSync(from)) continue
  fs.cpSync(from, path.join(dest, item), { recursive: true })
}

const link = path.join(profileDir, 'node_modules', pkg.name)
fs.mkdirSync(path.dirname(link), { recursive: true })
try { fs.rmSync(link, { recursive: true, force: true }) } catch {}
fs.symlinkSync(dest, link, 'junction')

const before = fs.readFileSync(profileManifest, 'utf8').replace(/^\uFEFF/, '')
const manifest = JSON.parse(before)
manifest.dependencies = { ...(manifest.dependencies ?? {}), [pkg.name]: 'file:./.local-packages/' + pkg.name }
manifest.dsh = { ...(manifest.dsh ?? {}) }
manifest.dsh.profile = { ...(manifest.dsh.profile ?? {}) }
const bundles = Array.isArray(manifest.dsh.profile.bundles) ? [...manifest.dsh.profile.bundles] : []
if (!bundles.includes(pkg.name)) bundles.push(pkg.name)
manifest.dsh.profile.bundles = bundles
const next = JSON.stringify(manifest, null, 2) + '\n'
if (next !== before) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  fs.copyFileSync(profileManifest, profileManifest + '.bak-doubao-' + stamp)
  const temp = profileManifest + '.tmp-' + process.pid
  fs.writeFileSync(temp, next, 'utf8')
  try { fs.renameSync(temp, profileManifest) } catch {
    fs.writeFileSync(profileManifest, next, 'utf8')
    try { fs.rmSync(temp, { force: true }) } catch {}
  }
}
console.log('installed ' + pkg.name + '@' + pkg.version + ' -> ' + dest)
console.log('linked ' + link)
console.log('activated ' + pkg.name + ' in ' + path.basename(profileDir) + ' profile bundles')
