import { loadAmazonCookiesFile } from './utils.js'

const __dirname = new URL('.', import.meta.url).pathname

export const IS_BROWSER_VISIBLE = process.env.IS_BROWSER_VISIBLE === 'true'

/** Use local mock files instead of live scraping */
export const USE_MOCKS = process.env.USE_MOCKS === 'true'

/** Export live scraping HTML to mocks for future use */
export const EXPORT_LIVE_SCRAPING_FOR_MOCKS = process.env.EXPORT_LIVE_SCRAPING_FOR_MOCKS === 'true'

/**
 * Persistent browser profile. When set, one long-lived Chrome keeps this profile open, so cookies Amazon rotates
 * during browsing are kept and every request comes from the same "device". The cookie file is then only used once,
 * to seed an empty profile. Leave unset for the original behaviour (a fresh browser per request, cookies from file).
 */
export const AMAZON_PROFILE_DIR = process.env.AMAZON_PROFILE_DIR || ''

/** Chrome binary to use (pin the same build everywhere the profile is opened). Empty = Puppeteer's default. */
export const CHROME_PATH = process.env.CHROME_PATH || ''

// Persistent mode: close the shared Chrome after this long with no tool calls (it relaunches on the next one,
// same profile). 0 keeps it open forever.
export const BROWSER_IDLE_CLOSE_MS = Number(process.env.BROWSER_IDLE_CLOSE_MS ?? 10 * 60 * 1000)

/**
 * User agent override. With a persistent profile the default is no override, so the user agent, client hints and
 * platform all match the real browser. Without one, the old fixed desktop user agent is kept.
 */
export const AMAZON_USER_AGENT =
  process.env.AMAZON_USER_AGENT ??
  (AMAZON_PROFILE_DIR
    ? ''
    : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36')

export const COOKIES_FILE_PATH = `${__dirname}/../amazonCookies.json`

export const AMAZON_COOKIES: {
  domain: string
  expirationDate: number
  hostOnly: boolean
  httpOnly: boolean
  name: string
  path: string
  sameSite: 'Strict' | 'Lax' | 'None' | undefined
  secure: boolean
  session: boolean
  storeId: string | null
  value: string
}[] = loadAmazonCookiesFile()

/**
 * Extract the Amazon domain from cookies.
 * Returns the domain without the leading dot, such as "amazon.ca".
 */
export function getAmazonDomain(): string {
  if (!AMAZON_COOKIES || AMAZON_COOKIES.length === 0) {
    console.error('[WARN] No cookies found, using default amazon.com domain')
    return 'amazon.com'
  }

  const amazonCookie = AMAZON_COOKIES.find(cookie => cookie.domain && cookie.domain.startsWith('.amazon.'))

  if (amazonCookie) {
    const domain = amazonCookie.domain.startsWith('.') ? amazonCookie.domain.substring(1) : amazonCookie.domain
    console.error(`[INFO] Detected Amazon domain from cookies: ${domain}`)
    return domain
  }

  const fallbackCookie = AMAZON_COOKIES.find(cookie => cookie.domain && cookie.domain.includes('amazon'))

  if (fallbackCookie) {
    let domain = fallbackCookie.domain
    if (domain.startsWith('.')) domain = domain.substring(1)
    if (domain.startsWith('www.')) domain = domain.substring(4)
    console.error(`[INFO] Detected Amazon domain from cookies (fallback): ${domain}`)
    return domain
  }

  console.error('[WARN] Could not detect Amazon domain from cookies, using default amazon.com')
  return 'amazon.com'
}
