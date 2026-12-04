import fs from 'fs'
import puppeteer from 'puppeteer'
import { AMAZON_COOKIES, AMAZON_PROFILE_DIR, AMAZON_USER_AGENT, CHROME_PATH, COOKIES_FILE_PATH, IS_BROWSER_VISIBLE } from './config.js'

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
    sharedBrowser = null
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

async function getSharedBrowser(): Promise<puppeteer.Browser> {
  if (!sharedBrowser) {
    sharedBrowser = launchPersistentBrowser().catch(error => {
      sharedBrowser = null
      throw error
    })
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
