/**
 * Interactive sign-in for the persistent profile (AMAZON_PROFILE_DIR).
 *
 * Opens the same Chrome, with the same flags and profile the server uses, on the order-history page and waits for a
 * person to sign in (run it on a display, e.g. over noVNC). "Keep me signed in" is ticked automatically. Once the
 * orders page loads it saves a backup copy of the cookies to COOKIES_OUT (if set) and exits 0.
 * Exit 4 = nobody signed in before LOGIN_TIMEOUT_MS (default 30 minutes).
 * The server must not be running on the same profile at the same time (Chrome locks the profile).
 */
import fs from 'fs'
import path from 'path'
import { AMAZON_PROFILE_DIR, getAmazonDomain } from './config.js'
import { launchPersistentBrowser } from './utils.js'

const TIMEOUT_MS = parseInt(process.env.LOGIN_TIMEOUT_MS || '1800000', 10)
const COOKIES_OUT = process.env.COOKIES_OUT || ''

function saveCookieBackup(cookies: Awaited<ReturnType<import('puppeteer').Browser['cookies']>>) {
  const jar = cookies
    .filter(c => c.domain.includes('amazon.'))
    .map(c => ({
      domain: c.domain,
      expirationDate: c.expires > 0 ? c.expires : undefined,
      hostOnly: !c.domain.startsWith('.'),
      httpOnly: c.httpOnly,
      name: c.name,
      path: c.path,
      sameSite: c.sameSite,
      secure: c.secure,
      session: c.session,
      storeId: null,
      value: c.value,
    }))
  const tmp = path.join(path.dirname(COOKIES_OUT), `.${path.basename(COOKIES_OUT)}.tmp`)
  fs.writeFileSync(tmp, JSON.stringify(jar, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, COOKIES_OUT)
  return jar.length
}

async function main() {
  if (!AMAZON_PROFILE_DIR) throw new Error('AMAZON_PROFILE_DIR is not set')
  const ordersUrl = `https://www.${getAmazonDomain()}/-/en/gp/css/order-history`
  const browser = await launchPersistentBrowser()
  const page = (await browser.pages())[0] || (await browser.newPage())
  await page.goto(ordersUrl, { waitUntil: 'domcontentloaded' }).catch(() => {})
  console.error('[login] Waiting for you to sign in...')

  const deadline = Date.now() + TIMEOUT_MS
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 3000))
    try {
      const state = await page.evaluate(() => {
        const remember = document.querySelector<HTMLInputElement>('input[name="rememberMe"]')
        if (remember && !remember.checked && !(window as any).__rememberTicked) {
          remember.click()
          ;(window as any).__rememberTicked = true
        }
        const onSignIn = location.pathname.startsWith('/ap/') || !!document.querySelector('#ap_password, #ap_email')
        const text = document.body?.innerText?.toLowerCase() || ''
        return { onSignIn, ordersPage: /order/i.test(location.pathname) && text.includes('your orders') }
      })
      if (state.ordersPage && !state.onSignIn) {
        const count = COOKIES_OUT ? saveCookieBackup(await browser.cookies()) : 0
        console.error(`[login] OK - signed in${COOKIES_OUT ? `, backed up ${count} cookies` : ''}.`)
        await browser.close()
        process.exit(0)
      }
    } catch {
      // the page is navigating; try again on the next tick
    }
  }
  console.error('[login] TIMEOUT - sign-in not completed.')
  await browser.close()
  process.exit(4)
}

main().catch(error => {
  console.error(`[login] failed: ${error?.message || error}`)
  process.exit(1)
})
