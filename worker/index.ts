import type { Env } from './env'
import { week } from '../shared/week'
import { json, logEvent, isProd } from './util'
import { createOrder, previewAllowed } from './orders'
import { loadSettings, requestedByDay, dayStates, publicView } from './availability'
import { vote } from './votes'
import { handleAdmin } from './admin'
import { retryPending } from './notify'

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url)
    try {
      if (url.pathname === '/api/availability' && req.method === 'GET') {
        const st = dayStates(Date.now(), await loadSettings(env), await requestedByDay(env), previewAllowed(req, env))
        if (week.practice && isProd(env)) { st.orderingOpen = false; st.days.forEach((d) => { d.available = false; d.reason = 'not_open' }) }
        return json(publicView(st))
      }
      if (url.pathname === '/api/order' && req.method === 'POST') return await createOrder(req, env, ctx)
      if (url.pathname === '/api/vote' && req.method === 'POST') return await vote(req, env)
      if (url.pathname.startsWith('/api/')) return json({ ok: false, error: 'Not found' }, 404)
      if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return await handleAdmin(req, env)
    } catch (e) {
      await logEvent(env, 'server_error', { path: url.pathname, error: String(e) })
      if (url.pathname.startsWith('/api/')) return json({ ok: false, error: 'Something went wrong on our side. Please text us your order.' }, 500)
      return new Response('Something went wrong.', { status: 500 })
    }
    return env.ASSETS.fetch(req)
  },

  // Every 5 minutes: retry any order notification that failed or got stuck.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(retryPending(env).catch((e) => logEvent(env, 'retry_crash', String(e))))
  },
}
