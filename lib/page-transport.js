/**
 * Page-backed transport: send the chat request from INSIDE a real Doubao tab.
 *
 * Why this exists. Doubao signs every /chat/completion request with `a_bogus`
 * (plus a fresh `msToken`), computed by an obfuscated in-page script that reads
 * the request URL and body. A request built in Node has no valid signature, and
 * upstream answers 710022004 `type:"verify"` — a risk decision, not a rate
 * limit. Measured directly: the same body from Node fails every time; the same
 * body from `page.evaluate` in a logged-in tab answers normally.
 *
 * So the transport does not reimplement the signature. It keeps one headless
 * tab of the real app open and lets the page's own fetch do the signing. The
 * trade-off is a browser process on the machine — the same one the login flow
 * already uses — and that is cheaper than a permanently broken chat.
 *
 * @module dsh-connect-doubao/page-transport
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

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

/** How long an idle tab is kept warm before the browser is closed. */
const IDLE_CLOSE_MS = 5 * 60 * 1000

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

export function profileDir() {
  return join(process.env.USERPROFILE ?? process.env.HOME ?? '.', '.dsh', 'doubao-browser-profile')
}


/** The DevTools endpoint a live browser published for this profile, if any. */
function readEndpoint() {
  try {
    const raw = readFileSync(join(profileDir(), 'DevToolsActivePort'), 'utf8').split('\n')
    const port = Number(raw[0])
    const path = (raw[1] ?? '').trim()
    if (!Number.isInteger(port) || port <= 0) return undefined
    return 'ws://127.0.0.1:' + port + (path === '' ? '/devtools/browser' : path)
  } catch {
    return undefined
  }
}

let browser
let page
let opening
let idleTimer
let chain = Promise.resolve()

function touch() {
  if (idleTimer !== undefined) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    idleTimer = undefined
    void shutdown()
  }, IDLE_CLOSE_MS)
  idleTimer.unref?.()
}

export async function shutdown() {
  const current = browser
  browser = undefined
  page = undefined
  chain = Promise.resolve()
  try {
    await current?.close()
  } catch {}
}

/**
 * Open (or reuse) one headless tab of the logged-in app.
 * @returns {Promise<object>} the page
 */
async function ensurePage() {
  if (page !== undefined) {
    touch()
    return page
  }
  if (opening !== undefined) return opening
  opening = (async () => {
    const puppeteer = await loadPuppeteer()
    if (puppeteer === undefined) throw new Error('page transport needs puppeteer-core')
    const executablePath = findBrowser()
    if (executablePath === undefined) throw new Error('page transport needs Chrome or Edge')
    try {
      browser = await puppeteer.launch({
        executablePath,
        headless: true,
        userDataDir: profileDir(),
        args: ['--disable-blink-features=AutomationControlled']
      })
    } catch (error) {
      // A crashed run can leave a browser holding this profile; Chromium
      // then refuses to start a second one. Reusing the live endpoint is
      // better than failing every turn until the user finds the stray
      // process by hand.
      const endpoint = readEndpoint()
      if (endpoint === undefined || !/already running/i.test(String(error && error.message))) throw error
      browser = await puppeteer.connect({ browserWSEndpoint: endpoint })
    }
    const pages = await browser.pages()
    const tab = pages[0] ?? (await browser.newPage())
    await tab.goto('https://www.doubao.com/chat/', { waitUntil: 'domcontentloaded', timeout: 60000 })
    // The signing script boots with the app bundle; a request sent before it is
    // ready has no signature and fails exactly like a Node request would.
    await tab.waitForFunction('typeof window.fetch === "function"', { timeout: 30000 })
    page = tab
    browser.once('disconnected', () => {
      browser = undefined
      page = undefined
    })
    touch()
    return tab
  })()
  try {
    return await opening
  } finally {
    opening = undefined
  }
}

/**
 * Send one chat body from inside the page and stream its raw frames back.
 *
 * Requests are serialized: one tab, one conversation-creating POST at a time.
 * Concurrency here would interleave two conversations in the same tab, which
 * upstream answers with stale acknowledgements.
 *
 * @param {string} bodyJson the request body, already serialized
 * @param {(text: string) => void} onChunk called with each raw frame block
 * @param {AbortSignal} [signal]
 * @returns {Promise<{status: number}>}
 */
export function chat(bodyJson, onChunk, signal, query) {
  const run = async () => {
    const tab = await ensurePage()
    const handle = `__dshDoubaoChunk_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
    const chunks = []
    await tab.exposeFunction(handle, (text) => {
      chunks.push(text)
      try { onChunk(text) } catch {}
    })
    try {
      const queryString = query === undefined ? '' : new URLSearchParams(query).toString()
      const result = await tab.evaluate(async (raw, name, abortAt, queryString) => {
        const controller = new AbortController()
        const timer = abortAt > 0 ? setTimeout(() => controller.abort(), abortAt) : undefined
        try {
          const endpoint = queryString === '' ? '/chat/completion' : '/chat/completion?' + queryString
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'agw-js-conv': 'str, str' },
            body: raw,
            signal: controller.signal
          })
          if (response.body === null) return { status: response.status }
          const reader = response.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          for (;;) {
            const step = await reader.read()
            if (step.done) break
            buffer += decoder.decode(step.value, { stream: true })
            // Hand each complete frame over as soon as it exists, so the reply
            // streams instead of arriving as one lump at the end.
            for (;;) {
              const at = buffer.search(/\r?\n\r?\n/)
              if (at < 0) break
              const block = buffer.slice(0, at)
              buffer = buffer.slice(at).replace(/^\r?\n\r?\n/, '')
              await window[name](block)
            }
          }
          if (buffer !== '') await window[name](buffer)
          return { status: response.status }
        } finally {
          if (timer !== undefined) clearTimeout(timer)
        }
      }, bodyJson, handle, 300000, queryString)
      if (signal !== undefined && signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
      return result
    } finally {
      try {
        await tab.evaluate((name) => { delete window[name] }, handle)
      } catch {}
    }
  }
  const next = chain.then(run, run)
  chain = next.catch(() => {})
  return next
}
