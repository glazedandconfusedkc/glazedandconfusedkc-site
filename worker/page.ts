import type { Env } from './env'
import { siteData } from './drops'
import { logEvent } from './util'

const HEADERS: Record<string, string> = {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()', 'x-frame-options': 'SAMEORIGIN',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://api.web3forms.com; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
}

/** The home page with this week's drop already inside it, so a publish shows up on the very next visit. */
export async function homePage(req: Request, env: Env, data?: unknown): Promise<Response> {
  const page = await env.ASSETS.fetch(new Request(new URL('/', req.url)))
  if (!page.ok) return page
  let html = await page.text(), d = data
  // If the database is down the page still opens; it then shows the brand, the Cast and "text us".
  if (!d) try { d = await siteData(env) } catch (e) { await logEvent(env, 'site_data_failed', String(e)) }
  if (d) html = html.replace('<div id="root"></div>', () => `<div id="root"></div><script type="application/json" id="gc-data">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>`)
  return new Response(html, { headers: { ...HEADERS, ...(data ? { 'x-robots-tag': 'noindex' } : {}) } })
}
