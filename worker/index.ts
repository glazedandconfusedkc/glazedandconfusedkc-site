import type { Env } from './env'
import { json, logEvent } from './util'
import { createOrder } from './orders'
import { statesFor, publicView } from './availability'
import { currentDrop, siteData } from './drops'
import { vote } from './votes'
import { handleAdmin } from './admin'
import { sendPhoto } from './photos'
import { homePage } from './page'
import { retryPending } from './notify'

/**
 * A script or style file that isn't there must be a real "not found". The normal fallback is the home page with a
 * one-year cache, so someone who opened the site in the middle of an update would keep a blank page until they cleared their browser.
 */
async function asset(req: Request, env: Env): Promise<Response> {
  const r = await env.ASSETS.fetch(req)
  if (!r.headers.get('content-type')?.includes('text/html')) return r
  return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } })
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url), path = url.pathname, get = req.method === 'GET' || req.method === 'HEAD'
    try {
      if (path === '/' && get) return await homePage(req, env)
      if (path.startsWith('/assets/')) return await asset(req, env)
      if (path === '/api/site' && get) return json(await siteData(env))
      if (path === '/api/availability' && get) {
        const cur = await currentDrop(env)
        return json(publicView(await statesFor(env, cur), cur?.id ?? 0))
      }
      if (path === '/api/order' && req.method === 'POST') return await createOrder(req, env, ctx)
      if (path === '/api/vote' && req.method === 'POST') return await vote(req, env)
      if (path.startsWith('/api/')) return json({ ok: false, error: 'Not found' }, 404)
      if (path.startsWith('/photos/') && get) return await sendPhoto(env, path.slice(8))
      if (path === '/admin' || path.startsWith('/admin/')) return await handleAdmin(req, env)
    } catch (e) {
      await logEvent(env, 'server_error', { path, error: String(e) })
      if (path.startsWith('/api/') || path.startsWith('/admin/api/')) return json({ ok: false, error: path.startsWith('/admin') ? 'Something went wrong. Nothing was changed. Try again.' : 'Something went wrong on our side. Please text us your order.' }, 500)
      return new Response('Something went wrong. Try again in a minute.', { status: 500 })
    }
    return env.ASSETS.fetch(req)
  },

  // Every 5 minutes: retry any order notification that failed or got stuck.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(retryPending(env).catch((e) => logEvent(env, 'retry_crash', String(e))))
  },
}
