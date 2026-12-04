import fs from 'fs'
import puppeteer from 'puppeteer'
import { AMAZON_COOKIES, AMAZON_PROFILE_DIR, BROWSER_IDLE_CLOSE_MS, AMAZON_USER_AGENT, CHROME_PATH, COOKIES_FILE_PATH, IS_BROWSER_VISIBLE } from './config.js'

/** Get the current timestamp like "2024-06-06_15-30-45" */
export function getTimestamp() {
  const now = new Date()
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(
    now.getSeconds()
  )}`
}

export function loadAmazonCookiesFile() {
  if (fs.existsSync(COOKIES_FILE_PATH)) {
    try {
      const json = JSON.parse(fs.readFileSync(COOKIES_FILE_PATH, 'utf-8'))
      console.error('[INFO] Loaded Amazon cookies from file')
      return json.map((cookie: any) => ({
        ...cookie,
        sameSite: cookie.sameSite || 'Lax',
      }))
    } catch (error: any) {
      throw new Error(`Error reading or parsing amazonCookies.json: ${error.message}`)
    }
  } else {
    throw new Error(
      `No amazonCookies.json file found at ${COOKIES_FILE_PATH}. Please create it by logging into Amazon and exporting your cookies.`
    )
  }
}

const AUTH_COOKIES = ['at-acbca', 'at-main', 'sess-at-acbca', 'sess-at-main', 'x-acbca', 'x-main']

let sharedBrowser: Promise<puppeteer.Browser> | null = null

export async function launchPersistentBrowser(): Promise<puppeteer.Browser> {
  const browser = await puppeteer.launch({
    headless: !IS_BROWSER_VISIBLE,
    userDataDir: AMAZON_PROFILE_DIR,
    executablePath: CHROME_PATH || undefined,
    devtools: false,
    // No --disable-web-security here: real browsers never run with it.
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', '--password-store=basic', '--window-size=1366,900'],
    ignoreDefaultArgs: ['--enable-automation'],
    defaultViewport: null,
  })
  browser.on('disconnected', () => {
    if (closing) return
    sharedBrowser = null
    openPages.clear()
    console.error('[WARN] Persistent browser disconnected; it will be relaunched on the next request')
  })
  // Seed an empty profile from the cookie file once; after that the profile is the source of truth.
  const existing = await browser.cookies()
  const signedIn = existing.some(c => c.domain.includes('amazon.') && AUTH_COOKIES.includes(c.name))
  if (!signedIn && AMAZON_COOKIES?.length > 0) {
    await browser.setCookie(...AMAZON_COOKIES)
    console.error('[INFO] Profile had no Amazon session; seeded it from the cookie file')
  } else {
    console.error(`[INFO] Using the persistent profile's own Amazon session (${existing.length} cookies)`)
  }
  return browser
}

// Idle close: Chrome costs ~500 MB and the server is idle most of the day. Close it when nothing has used it for
// BROWSER_IDLE_CLOSE_MS; the profile keeps the session, so the next call just relaunches it.
const openPages = new Set<puppeteer.Page>()
let lastUsed = Date.now()
let closing: Promise<void> | null = null
let idleTimer: NodeJS.Timeout | null = null
// A caller that never closes its tab would keep Chrome open forever; past this, close anyway.
const LEAKED_TAB_MS = 30 * 60 * 1000

function startIdleWatch() {
  if (idleTimer || !(BROWSER_IDLE_CLOSE_MS > 0)) return
  idleTimer = setInterval(() => {
    const idle = Date.now() - lastUsed
    if (!sharedBrowser || closing) return
    if ((openPages.size === 0 && idle >= BROWSER_IDLE_CLOSE_MS) || idle >= Math.max(LEAKED_TAB_MS, BROWSER_IDLE_CLOSE_MS)) {
      void closeSharedBrowser(`idle for ${Math.round(idle / 60000)} min, ${openPages.size} tab(s) open`)
    }
  }, Math.min(60 * 1000, BROWSER_IDLE_CLOSE_MS))
  idleTimer.unref()
}

async function closeSharedBrowser(reason: string) {
  const pending = sharedBrowser
  if (!pending) return
  sharedBrowser = null
  openPages.clear()
  closing = (async () => {
    try {
      // A graceful close lets Chrome write the latest cookies to the profile.
      await (await pending).close()
      console.error(`[INFO] Closed the persistent browser (${reason}); it relaunches on the next request`)
    } catch (error: any) {
      console.error(`[WARN] Closing the persistent browser failed: ${error?.message || error}`)
    } finally {
      closing = null
    }
  })()
  await closing
}

async function getSharedBrowser(): Promise<puppeteer.Browser> {
  lastUsed = Date.now()
  // Never start a second Chrome on the profile while the old one is still shutting down (profile lock).
  while (closing) await closing
  if (!sharedBrowser) {
    sharedBrowser = launchPersistentBrowser().catch(error => {
      sharedBrowser = null
      throw error
    })
    startIdleWatch()
  }
  return sharedBrowser
}

async function preparePage(page: puppeteer.Page): Promise<void> {
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'webdriver', {
      get: () => undefined,
    })
  })
  if (AMAZON_USER_AGENT) await page.setUserAgent(AMAZON_USER_AGENT)
}

export async function createBrowserAndPage(): Promise<{ browser: puppeteer.Browser; page: puppeteer.Page }> {
  if (AMAZON_PROFILE_DIR) {
    const browser = await getSharedBrowser()
    const page = await browser.newPage()
    openPages.add(page)
    page.once('close', () => {
      openPages.delete(page)
      lastUsed = Date.now()
    })
    await preparePage(page)
    // Callers close what they were given when they finish. Hand them a handle that closes only their tab,
    // so the shared browser (and the session in it) stays open.
    const handle = {
      close: async () => {
        if (!page.isClosed()) await page.close()
      },
    } as unknown as puppeteer.Browser
    return { browser: handle, page }
  }

  const browser = await puppeteer.launch({
    headless: !IS_BROWSER_VISIBLE,
    executablePath: CHROME_PATH || undefined,
    devtools: false,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-web-security', '--disable-blink-features=AutomationControlled'],
    ignoreDefaultArgs: ['--enable-automation'],
    defaultViewport: null,
  })

  if (AMAZON_COOKIES?.length > 0) {
    await browser.setCookie(...AMAZON_COOKIES)
    console.error('[INFO] Set Amazon cookies in the browser')
  } else {
    console.error('[WARN] No Amazon cookies found, proceeding without them')
  }

  const page = await browser.newPage()
  await preparePage(page)
  await page.setViewport({ width: 1366, height: 768 })

  return { browser, page }
}

export async function downloadImageAsBase64(url: string): Promise<string> {
  const response = await fetch(url)
  const arrayBuffer = await response.arrayBuffer()
  const buffer = Buffer.from(arrayBuffer)
  const b64 = buffer.toString('base64')
  return `${b64}`
}

export async function throwIfNotLoggedIn(page: puppeteer.Page): Promise<void> {
  const isLoginPage = (await page.$('#ap_email')) !== null || (await page.$('#signInSubmit')) !== null
  if (isLoginPage) {
    throw new Error('You need to be logged in to access this feature. Please log in to Amazon first and then try again.')
  }
}
