/**
 * Browser sign-in: open a real Chromium window on the Doubao login page, wait
 * for the session cookies, and seal them.
 *
 * The point of using a real browser is that the resulting cookies belong to the
 * same identity as the UA and client params captured from that window. Anything
 * else is a mismatched install, which is what Doubao's risk control rejects.
 *
 * @module dsh-connect-doubao/login
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { saveCredentials } from './credentials.js'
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

/**
 * Open the sign-in window and capture the session.
 * @param {{timeoutMs?: number, profileDir?: string, onStatus?: (message: string) => void}} [options]
 * @returns {Promise<{ok: boolean, message: string, cookieCount?: number}>}
 */
export async function signIn(options = {}) {
  const puppeteer = await loadPuppeteer()
  if (puppeteer === undefined) return { ok: false, message: '找不到 puppeteer-core：请在本机 Chrome 旁边安装 puppeteer-core，或手动导出一份 cookie 到 ~/.dsh/doubao-credentials-browser.dpapi。' }
  const executablePath = findBrowser()
  if (executablePath === undefined) return { ok: false, message: '找不到 Chrome 或 Edge：请安装一个，或用 CHROME_PATH 指定浏览器可执行文件路径。' }
  const timeoutMs = options.timeoutMs ?? 300000
  const userDataDir = options.profileDir ?? join(process.env.USERPROFILE ?? process.env.HOME ?? '.', '.dsh', 'doubao-browser-profile')
  const status = options.onStatus ?? (() => {})
  let browser
  try {
    status('正在打开豆包登录页…')
    browser = await puppeteer.launch({
      executablePath,
      headless: false,
      userDataDir,
      defaultViewport: null,
      args: ['--start-maximized', '--disable-blink-features=AutomationControlled']
    })
    const pages = await browser.pages()
    const page = pages[0] ?? (await browser.newPage())
    await page.goto('https://www.doubao.com/chat/', { waitUntil: 'domcontentloaded', timeout: 60000 })
    status('请在弹出的窗口里扫码登录…')
    const deadline = Date.now() + timeoutMs
    for (;;) {
      if (Date.now() > deadline) return { ok: false, message: '等待扫码超时（' + Math.round(timeoutMs / 1000) + ' 秒），请重试。' }
      const cookies = await page.cookies('https://www.doubao.com')
      const map = new Map(cookies.map((cookie) => [cookie.name, cookie.value]))
      if (REQUIRED.every((name) => typeof map.get(name) === 'string' && map.get(name) !== '')) {
        saveCredentials(map)
        const captured = await page.evaluate(() => ({
          userAgent: navigator.userAgent,
          referer: location.href,
          secChUa: 'https://www.doubao.com/chat/',
          query: Object.fromEntries(new URLSearchParams(location.search))
        }))
        saveFingerprint({
          userAgent: captured.userAgent,
          referer: 'https://www.doubao.com/chat/',
          secChUa: "\"Chromium\";v=\"147\", \"Not.A/Brand\";v=\"8\"",
          query: captured.query
        })
        return { ok: true, message: '登录成功，已保存会话（' + map.size + ' 个 cookie）。', cookieCount: map.size }
      }
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
  } catch (error) {
    return { ok: false, message: '登录流程失败：' + String(error?.message ?? error) }
  } finally {
    try {
      await browser?.close()
    } catch {}
  }
}
