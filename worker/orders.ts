import type { Env } from './env'
import { week, maxPerItem } from '../shared/week'
import { bestPrice, mixedNote, normalizePhone } from '../shared/pricing'
import { json, ipHash, logEvent, isProd, sameOrigin } from './util'
import { loadSettings, requestedByDay, dayStates, weekKey } from './availability'
import { notifyOrder } from './notify'

type Body = {
  qtyFlavor?: unknown; qtyOg?: unknown; dayId?: unknown; stopId?: unknown
  name?: unknown; phone?: unknown; idemKey?: unknown; company?: unknown; startedAt?: unknown
}

const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN)
const fail = (error: string, status = 400, extra: Record<string, unknown> = {}) => json({ ok: false, error, ...extra }, status)

/** Preview of a not-yet-live week is allowed only on the test site, and those orders are marked TEST. */
export function previewAllowed(req: Request, env: Env) {
  return !isProd(env) && req.headers.get('x-gc-preview') === '1'
}

export async function createOrder(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!sameOrigin(req)) return fail('Orders must come from the website.', 403)
  let b: Body
  try { b = await req.json() } catch { return fail('Something went wrong reading your order. Please try again.') }

  // Spam traps: a hidden field people never fill in, and a minimum time on the form.
  if (typeof b.company === 'string' && b.company.trim() !== '') return fail('Your order could not be sent. Please text us instead.', 400)
  const started = int(b.startedAt)
  if (Number.isFinite(started) && Date.now() - started < 2500) return fail('That was fast! Please check your order and press Send again.', 400)

  const idemKey = typeof b.idemKey === 'string' && /^[a-zA-Z0-9-]{16,64}$/.test(b.idemKey) ? b.idemKey : ''
  if (!idemKey) return fail('Please refresh the page and try again.')

  // Same form session sent twice (double tap, bad signal): return the first order, send nothing new.
  const again = await env.DB.prepare('SELECT order_no, rolls, total FROM orders WHERE idem_key = ?').bind(idemKey).first<{ order_no: string; rolls: number; total: number }>()
  if (again) return json({ ok: true, duplicate: true, orderNo: again.order_no, rolls: again.rolls, total: again.total })

  const ip = await ipHash(req, env)
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM orders WHERE ip_hash = ? AND created_at > ?').bind(ip, Date.now() - 10 * 60 * 1000).first<{ n: number }>()
  if ((recent?.n ?? 0) >= 5) return fail('Too many orders from this connection in a few minutes. Please text us to add more.', 429)

  // Validate every field on the server: the page's checks are for convenience only.
  const qf = int(b.qtyFlavor ?? 0), qo = int(b.qtyOg ?? 0)
  if (!Number.isFinite(qf) || !Number.isFinite(qo) || qf < 0 || qo < 0 || qf > maxPerItem || qo > maxPerItem) return fail(`Choose between 0 and ${maxPerItem} of each roll.`)
  const rolls = qf + qo
  if (rolls === 0) return fail('Add at least one roll.')
  const name = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : ''
  if (name.length < 2 || name.length > 60 || /[<>]/.test(name)) return fail('Add your name (2 to 60 characters).', 400, { field: 'name' })
  const phone = normalizePhone(typeof b.phone === 'string' ? b.phone : '')
  if (!phone) return fail('Add a valid 10-digit US phone number so Carlos can text you.', 400, { field: 'phone' })

  const preview = previewAllowed(req, env)
  const st = dayStates(Date.now(), await loadSettings(env), await requestedByDay(env), preview)
  if (!st.orderingOpen) return fail('Ordering is closed right now. Follow us on Instagram for the next drop, or text us.', 409, { reason: 'closed' })
  const ds = st.days.find((d) => d.day.id === b.dayId)
  if (!ds) return fail('Pick a bake day.', 400, { field: 'day' })
  if (!ds.available) {
    const why = { sold_out: 'is sold out', closed: 'is closed for orders', cutoff: 'is past the order deadline', past: 'has passed', not_open: 'is not open yet', '': '' }[ds.reason]
    return fail(`${ds.day.label} ${why}. Please pick another day or text us.`, 409, { reason: ds.reason })
  }
  const stop = ds.day.stops.find((s) => s.id === b.stopId) ?? (ds.day.stops.length === 1 ? ds.day.stops[0] : undefined)
  if (!stop) return fail('Pick a pickup spot.', 400, { field: 'stop' })
  if (qf > 0 && ds.flavorSoldOut) return fail(`${week.flavor.name} is sold out for ${ds.day.label}.`, 409, { reason: 'flavor_sold_out' })
  if (qo > 0 && ds.ogSoldOut) return fail(`The OG is sold out for ${ds.day.label}.`, 409, { reason: 'og_sold_out' })
  if (ds.flavorRemaining != null && qf > ds.flavorRemaining) return fail(`Only ${ds.flavorRemaining} ${week.flavor.name} left for ${ds.day.label}.`, 409, { reason: 'flavor_limit', left: ds.flavorRemaining })
  if (ds.remaining != null && rolls > ds.remaining) return fail(`Only ${ds.remaining} rolls left for ${ds.day.label}.`, 409, { reason: 'limit', left: ds.remaining })

  // Likely accidental repeat: same phone, same day, same rolls in the last 15 minutes.
  const dup = await env.DB.prepare(
    "SELECT order_no, rolls, total FROM orders WHERE phone = ? AND week_key = ? AND bake_day_id = ? AND qty_flavor = ? AND qty_og = ? AND status != 'canceled' AND created_at > ? LIMIT 1",
  ).bind(phone, weekKey(), ds.day.id, qf, qo, Date.now() - 15 * 60 * 1000).first<{ order_no: string; rolls: number; total: number }>()
  if (dup) return json({ ok: true, duplicate: true, orderNo: dup.order_no, rolls: dup.rolls, total: dup.total })

  const price = bestPrice(qf, qo)
  const now = Date.now()
  // Insert only if it still fits under the production limit (checked inside the same statement).
  const limit = ds.limit ?? 1_000_000
  const ins = await env.DB.prepare(
    `INSERT INTO orders (idem_key, created_at, week_key, flavor_no, flavor_name, bake_day_id, bake_day_label, bake_date, stop_id, stop_where, stop_when,
       name, phone, qty_flavor, qty_og, rolls, total, price_note, ip_hash, test)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COALESCE(SUM(rolls), 0) FROM orders WHERE week_key = ? AND bake_day_id = ? AND status != 'canceled' AND test = 0) + ? <= ?
     ON CONFLICT(idem_key) DO NOTHING
     RETURNING id`,
  ).bind(
    idemKey, now, weekKey(), week.flavor.no, week.flavor.name, ds.day.id, ds.day.label, ds.day.date, stop.id, stop.where, stop.when,
    name, phone, qf, qo, rolls, price.total, mixedNote(price), ip, preview ? 1 : 0,
    weekKey(), ds.day.id, preview ? 0 : rolls, limit,
  ).first<{ id: number }>()
  if (!ins) {
    const existing = await env.DB.prepare('SELECT order_no, rolls, total FROM orders WHERE idem_key = ?').bind(idemKey).first<{ order_no: string; rolls: number; total: number }>()
    if (existing) return json({ ok: true, duplicate: true, orderNo: existing.order_no, rolls: existing.rolls, total: existing.total })
    return fail(`Sorry, ${ds.day.label} just filled up. Please pick another day or text us.`, 409, { reason: 'limit' })
  }
  const orderNo = String(ins.id).padStart(4, '0')
  await env.DB.prepare('UPDATE orders SET order_no = ? WHERE id = ?').bind(orderNo, ins.id).run()

  // The order is saved. Now send email + SMS in the background (each on its own); the retry timer covers failures.
  ctx.waitUntil(notifyOrder(env, ins.id).catch((e) => logEvent(env, 'notify_crash', String(e))))

  return json({ ok: true, orderNo, rolls, total: price.total, priceNote: mixedNote(price), status: 'pending', test: preview })
}
