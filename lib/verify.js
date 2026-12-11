/**
 * Clearing a risk-control challenge (710022004).
 *
 * Doubao answers a suspicious request with a slider puzzle instead of an
 * answer, and retrying cannot pass it: the proof-of-human has to happen in a
 * real browser with a real pointer. What this module adds is the plumbing
 * around that one human action:
 *
 * 1. it opens the SAME browser profile the cookies came from, so the puzzle
 *    belongs to the session that is actually blocked;
 * 2. it polls the cookie jar while the window is open — passing a challenge
 *    rotates session cookies, and reusing the pre-challenge ones is what makes
 *    a person solve the same puzzle twice;
 * 3. it stops as soon as the jar changes (solved) or the window closes
 *    (abandoned), instead of sniffing DOM that changes every release;
 * 4. it never claims success it did not observe.
 *
 * @module dsh-connect-doubao/verify
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { readCredentials, saveCredentials } from './credentials.js'
import { saveFingerprint } from './fingerprint.js'

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium'
].filter(Boolean)

const REQUIRED = ['sessionid', 'sessionid_ss', 'sid_tt', 'uid_tt']
const POLL_MS = 3000

function findBrowser() {
  for (const candidate of CHROME_CANDIDATES) {
    if (typeof candidate === 'string' && existsSync(candidate)) return candidate
  }
  return undefined
}

async function loadPuppeteer() {
  for (const specifier of ['puppeteer-core', 'puppeteer']) {
    try {
      const loaded = await import(specifier)
      const api = loaded.default ?? loaded
      if (typeof api.launch === 'function') return api
    } catch {}
  }
  return undefined
}

/** The browser profile the login flow uses, so both paths share one jar. */
export function profileDir() {
  return join(process.env.USERPROFILE ?? process.env.HOME ?? '.', '.dsh', 'doubao-browser-profile')
}

async function readJar(page) {
  const cookies = await page.cookies('https://www.doubao.com')
  const map = new Map(cookies.map((cookie) => [cookie.name, cookie.value]))
  if (!REQUIRED.every((name) => typeof map.get(name) === 'string' && map.get(name) !== '')) return undefined
  return {
    map,
    header: [...map.entries()].map(([name, value]) => name + '=' + value).join('; ')
  }
}

/**
 * Open Doubao in a real browser and wait for the slider to be passed.
 * @param {{timeoutMs?: number, onStatus?: (message: string) => void}} [options]
 * @returns {Promise<{ok: boolean, message: string, cookieCount?: number, cookiesChanged?: boolean}>}
 */
export async function verifyChallenge(options = {}) {
  const puppeteer = await loadPuppeteer()
  if (puppeteer === undefined) return { ok: false, message: '找不到 puppeteer-core，无法打开用于过滑块的浏览器。' }
  const executablePath = findBrowser()
  if (executablePath === undefined) return { ok: false, message: '找不到 Chrome 或 Edge，无法打开用于过滑块的浏览器。' }
  const status = options.onStatus ?? (() => {})
  const timeoutMs = options.timeoutMs ?? 600000
  const before = (() => {
    const read = readCredentials()
    return read.ok ? read.credentials.header : ''
  })()
  let browser
  try {
    status('正在打开豆包…在这个窗口里完成滑块验证即可，插件会自动发现。')
    browser = await puppeteer.launch({
      executablePath,
      headless: false,
      userDataDir: profileDir(),
      defaultViewport: null,
      args: ['--start-maximized', '--disable-blink-features=AutomationControlled']
    })
    const pages = await browser.pages()
    const page = pages[0] ?? (await browser.newPage())
    try {
      await page.goto('https://www.doubao.com/chat/', { waitUntil: 'domcontentloaded', timeout: 60000 })
    } catch {}

    let closed = false
    browser.once('disconnected', () => { closed = true })
    const deadline = Date.now() + timeoutMs
    for (;;) {
      if (closed) return { ok: false, message: '浏览器窗口被关掉了；如果滑块已经过了，再点一次「过滑块」即可重新抓取 cookie。' }
      if (Date.now() > deadline) return { ok: false, message: '等待超时（' + Math.round(timeoutMs / 60000) + ' 分钟）。' }
      let jar
      try {
        jar = await readJar(page)
      } catch {
        jar = undefined
      }
      if (jar !== undefined && jar.header !== before) {
        saveCredentials(jar.map)
        try {
          const captured = await page.evaluate(() => navigator.userAgent)
          saveFingerprint({ userAgent: captured })
        } catch {}
        return {
          ok: true,
          message: '滑块已通过：会话 cookie 已刷新（' + jar.map.size + ' 个），冷却已解除。',
          cookieCount: jar.map.size,
          cookiesChanged: true
        }
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
    }
  } catch (error) {
    return { ok: false, message: '过滑块流程失败：' + String(error && error.message ? error.message : error) }
  } finally {
    try {
      await browser?.close()
    } catch {}
  }
}
