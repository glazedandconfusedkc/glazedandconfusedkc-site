import type { Env } from './env'
import { maxPerItem, hasLimit, type Stop } from '../shared/week'
import { EXTRA_ICING, bestPrice, mixedNote, normalizePhone } from '../shared/pricing'
import { json, ipHash, logEvent, sameOrigin } from './util'
import { statesFor, activeHolds, type DayState } from './availability'
import { currentDrop, getDrop, asCurrent, type Current } from './drops'
import { notifyOrder } from './notify'
import { pushOrder } from './push'

type Body = {
  qtyFlavor?: unknown; qtyOg?: unknown; dayId?: unknown; stopId?: unknown
  dropId?: unknown; total?: unknown; name?: unknown; phone?: unknown; idemKey?: unknown; note?: unknown; company?: unknown; startedAt?: unknown
}

const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN)
const fail = (error: string, status = 400, extra: Record<string, unknown> = {}) => json({ ok: false, error, ...extra }, status)

/** What the customer sees after sending, read back from what was really saved. */
export type Receipt = { flavorName: string; qtyFlavor: number; qtyOg: number; day: string; stopId: string; where: string; when: string }
export type Existing = { orderNo: string; rolls: number; total: number; receipt: Receipt }
/** Order numbers start at 0010, so nobody sees they're first or second in line. */
const FIRST_NO = 10
const pad = (id: number) => String(id + FIRST_NO - 1).padStart(4, '0')

async function findExisting(env: Env, where: string, ...args: unknown[]): Promise<Existing | null> {
  const r = await env.DB.prepare(`SELECT id, rolls, total, flavor_name, qty_flavor, qty_og, bake_day_label, stop_id, stop_where, stop_when FROM orders WHERE ${where} LIMIT 1`).bind(...args)
    .first<{ id: number; rolls: number; total: number; flavor_name: string; qty_flavor: number; qty_og: number; bake_day_label: string; stop_id: string; stop_where: string; stop_when: string }>()
  return r ? { orderNo: pad(r.id), rolls: r.rolls, total: r.total, receipt: { flavorName: r.flavor_name, qtyFlavor: r.qty_flavor, qtyOg: r.qty_og, day: r.bake_day_label, stopId: r.stop_id, where: r.stop_where, when: r.stop_when } } : null
}

const SAME_ORDER = "phone = ? AND week_key = ? AND bake_day_id = ? AND qty_flavor = ? AND qty_og = ? AND status != 'canceled' AND created_at > ?"

type NewOrder = {
  cur: Current; idemKey: string; qf: number; qo: number; name: string; phone: string; ds: DayState; stop: Stop
  ip: string | null; source: 'web' | 'manual' | 'backup' | 'walkup'; dupWindowMs: number; note?: string
  customerNote?: string; fromHolds?: Taken[]
}
/** Set-aside rolls a walk-up sale used: [hold id, flavor rolls, OG rolls]. */
type Taken = [number, number, number]

/**
 * The ONLY way an order gets saved, whether it came from the website, was typed in by Carlos, or came from a
 * backup email. One database statement checks the day limit, the flavor limit, the OG limit (each counting
 * rolls set aside by hand) AND that it isn't a repeat, so two orders at the same instant can't oversell.
 *
 * The one exception is a walk-up sale: those rolls already left the table, so it is always recorded (and Carlos gets
 * a warning if it puts him over a limit). It uses up the rolls set aside for walk-ups in the same transaction.
 */
export async function insertOrder(env: Env, o: NewOrder): Promise<{ ok: true; id: number; orderNo: string; price: ReturnType<typeof bestPrice> } | { ok: false; existing: Existing | null }> {
  const { cur, ds, stop, qf, qo } = o, { week } = cur
  const price = bestPrice(qf, qo, week.prices), rolls = qf + qo, now = Date.now(), wk = ds.day.date, day = ds.day.id, none = 1_000_000, walkup = o.source === 'walkup'
  const since = now - o.dupWindowMs
  const taken = (col: string, hold: string) =>
    `(SELECT COALESCE(SUM(${col}), 0) FROM orders WHERE week_key = ? AND bake_day_id = ? AND status != 'canceled' AND test = 0)
     + (SELECT COALESCE(SUM(${hold}), 0) FROM holds WHERE week_key = ? AND bake_day_id = ? AND released_at IS NULL)`
  const notify = o.source === 'web' ? 'pending' : 'none'   // Carlos typed it in himself, so no alert to Carlos
  const res = await env.DB.batch<{ id: number }>([
    env.DB.prepare(
      `INSERT INTO orders (idem_key, created_at, week_key, flavor_no, flavor_name, bake_day_id, bake_day_label, bake_date, stop_id, stop_where, stop_when,
         name, phone, qty_flavor, qty_og, rolls, total, price_note, ip_hash, source, email_status, sms_status, admin_note, drop_id, prices,
         customer_note, from_holds, status, paid)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE ${taken('rolls', 'qty_flavor + qty_og')} + ? <= ?
         AND (? = 0 OR ${taken('qty_flavor', 'qty_flavor')} + ? <= ?)
         AND (? = 0 OR ${taken('qty_og', 'qty_og')} + ? <= ?)
         AND NOT EXISTS (SELECT 1 FROM orders WHERE ${SAME_ORDER})
       ON CONFLICT(idem_key) DO NOTHING
       RETURNING id`,
    ).bind(
      o.idemKey, now, wk, week.flavor.no, week.flavor.name, day, ds.day.label, ds.day.date, stop.id, stop.where, stop.when,
      o.name, o.phone, qf, qo, rolls, price.total, mixedNote(price), o.ip, o.source, notify, notify, o.note ?? null, cur.id, JSON.stringify(week.prices),
      o.customerNote || null, o.fromHolds?.length ? JSON.stringify(o.fromHolds) : null, walkup ? 'completed' : 'pending', walkup ? 1 : 0,
      wk, day, wk, day, rolls, (walkup ? null : ds.limit) ?? none,
      qf, wk, day, wk, day, qf, (walkup ? null : ds.flavorLimit) ?? none,
      qo, wk, day, wk, day, qo, (walkup ? null : ds.ogLimit) ?? none,
      o.phone, wk, day, qf, qo, since,
    ),
    // A new sale has no order number yet, so a double tap can't use up the set-aside rolls twice.
    ...(o.fromHolds ?? []).map(([id, f, g]) => env.DB.prepare('UPDATE holds SET qty_flavor = MAX(0, qty_flavor - ?), qty_og = MAX(0, qty_og - ?) WHERE id = ? AND released_at IS NULL AND EXISTS (SELECT 1 FROM orders WHERE idem_key = ? AND order_no IS NULL)').bind(f, g, id, o.idemKey)),
    env.DB.prepare(`UPDATE orders SET order_no = printf('%04d', id + ${FIRST_NO - 1}) WHERE idem_key = ? AND order_no IS NULL`).bind(o.idemKey),
  ])
  const id = res[0].results?.[0]?.id
  if (id) return { ok: true, id, orderNo: pad(id), price }
  return {
    ok: false,
    existing: (await findExisting(env, 'idem_key = ?', o.idemKey)) ?? (await findExisting(env, SAME_ORDER, o.phone, wk, day, qf, qo, since)),
  }
}

/** A walk-up sale: no name or phone, saved as picked up and paid. Uses rolls set aside for walk-ups first. */
export async function addWalkup(env: Env, f: FormData): Promise<{ id?: number; msg: string }> {
  const qf = int(String(f.get('qtyFlavor') || '0')), qo = int(String(f.get('qtyOg') || '0'))
  if (!Number.isFinite(qf) || !Number.isFinite(qo) || qf > maxPerItem || qo > maxPerItem || qf + qo === 0) return { msg: `NOT saved: tap + to add 1 to ${maxPerItem} rolls.` }
  const idemKey = String(f.get('key') ?? '')
  if (!/^[a-f0-9-]{36}$/.test(idemKey)) return { msg: 'NOT saved: reload the page and try again.' }
  const [dropId, dayId, stopId] = String(f.get('pickup') ?? '').split('|')
  const row = await getDrop(env, Number(dropId) || 0)
  if (!row?.live) return { msg: 'NOT saved: that drop isn\'t published.' }
  const cur = asCurrent(row), ds = (await statesFor(env, cur)).days.find((d) => d.day.id === dayId), stop = ds?.day.stops.find((s) => s.id === stopId)
  if (!ds || !stop) return { msg: 'NOT saved: pick where you\'re selling.' }
  let needF = qf, needO = qo
  const fromHolds: Taken[] = []
  for (const h of (await activeHolds(env, [ds.day.date])).filter((x) => x.kind === 'walkup')) {
    const a = Math.min(needF, h.qty_flavor), b = Math.min(needO, h.qty_og)
    if (a + b) { fromHolds.push([h.id, a, b]); needF -= a; needO -= b }
  }
  const how = f.get('how') === 'app' ? 'Paid by app' : 'Cash'
  const r = await insertOrder(env, { idemKey, qf, qo, name: 'Walk-up', phone: '', cur, ds, stop, ip: null, source: 'walkup', dupWindowMs: -86400000, note: how, fromHolds })
  if (!r.ok) return { msg: 'Already saved. Nothing was added twice.' }
  const after = (await statesFor(env, cur)).days.find((d) => d.day.id === dayId)!
  const over = Math.max(after.limit != null ? after.used.rolls - after.limit : 0, after.flavorLimit != null ? after.used.flavor - after.flavorLimit : 0, after.ogLimit != null ? after.used.og - after.ogLimit : 0)
  return { id: r.id, msg: `Sold ${qf + qo} for $${r.price.total}, ${how.toLowerCase()}.${over > 0 ? ` HEADS UP: that's ${over} over your limit for ${ds.day.label}. Make sure the pre-orders are still covered.` : ''}` }
}

/** Change an order's status, paid mark, note, what the customer was told, or cups of extra icing (which moves the total). Canceling a walk-up sale puts its set-aside rolls back. */
export async function changeOrder(env: Env, id: number, to: { status?: string; paid?: number; note?: string; extra?: number; told?: string | null; amount?: number | null }) {
  const was = await env.DB.prepare('SELECT status, paid, order_no, name, from_holds, extra_icing, total, told, paid_amount, bake_date, stop_id FROM orders WHERE id = ?').bind(id).first<{ told: string | null; paid_amount: number | null; bake_date: string; stop_id: string; status: string; paid: number; order_no: string; name: string; from_holds: string | null; extra_icing: number; total: number }>()
  if (!was) return null
  const status = to.status ?? was.status, sign = status === was.status ? 0 : status === 'canceled' ? 1 : was.status === 'canceled' ? -1 : 0
  const extra = to.extra ?? was.extra_icing
  const taken: Taken[] = sign && was.from_holds ? JSON.parse(was.from_holds) : []
  // Every line checks the old status, so a double tap changes nothing and the rolls move only once.
  const res = await env.DB.batch([
    ...taken.map(([h, f, o]) => env.DB.prepare('UPDATE holds SET qty_flavor = MAX(0, qty_flavor + ?), qty_og = MAX(0, qty_og + ?) WHERE id = ? AND released_at IS NULL AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = ?)').bind(sign * f, sign * o, h, id, was.status)),
    env.DB.prepare(`UPDATE orders SET status = ?, paid = COALESCE(?, paid), admin_note = COALESCE(?, admin_note), told = CASE WHEN ? THEN ? ELSE told END, paid_amount = CASE WHEN ? THEN ? ELSE paid_amount END,
        total = total + ? * (? - extra_icing), extra_icing = ? WHERE id = ? AND status = ? AND extra_icing = ?`)
      .bind(status, to.paid ?? null, to.note ?? null, to.told !== undefined ? 1 : 0, to.told ?? null, to.amount !== undefined ? 1 : 0, to.amount ?? null, EXTRA_ICING, extra, extra, id, was.status, was.extra_icing),
  ])
  return res[res.length - 1].meta.changes ? was : null
}

/** Carlos types in an order (from a text, or from a backup email). Same limits as the website. */
export async function addOrderByHand(env: Env, f: FormData): Promise<string> {
  const qf = int(String(f.get('qtyFlavor') || '0')), qo = int(String(f.get('qtyOg') || '0'))
  if (!Number.isFinite(qf) || !Number.isFinite(qo) || qf > maxPerItem || qo > maxPerItem || qf + qo === 0) return `NOT saved: enter 1 to ${maxPerItem} rolls.`
  const name = String(f.get('name') ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
  const phone = normalizePhone(String(f.get('phone') ?? ''))
  if (name.length < 2 || !phone) return 'NOT saved: a name and a 10-digit phone number are needed. For rolls without a customer, use "Set rolls aside" instead.'
  // Uses the drop that was on screen, so a texted order for last week still gets last week's flavor and prices.
  const [dropId, dayId, stopId] = String(f.get('pickup') ?? '').split('|')
  const row = await getDrop(env, Number(dropId) || 0)
  if (!row?.live) return 'NOT saved: that drop isn\'t published.'
  const cur = asCurrent(row), st = await statesFor(env, cur)
  const ds = st.days.find((d) => d.day.id === dayId), stop = ds?.day.stops.find((s) => s.id === stopId)
  if (!ds || !stop) return 'NOT saved: pick a bake day and pickup spot.'
  if (!hasLimit(ds.day.limits)) return `NOT saved: set a roll limit for ${ds.day.label} first.`
  const code = String(f.get('code') ?? '').trim().toLowerCase()
  if (code && !/^[a-z0-9]{8}$/.test(code)) return 'NOT saved: the backup code is the 8 letters and numbers in the backup email.'
  if (code) {
    const had = await findExisting(env, 'substr(idem_key, 1, 8) = ?', code)
    if (had) return `Already saved as #${had.orderNo}. Nothing was added, so it isn't counted twice.`
  }
  const r = await insertOrder(env, {
    idemKey: `${code || crypto.randomUUID().slice(0, 8)}-hand-${crypto.randomUUID()}`, qf, qo, name, phone, cur, ds, stop,
    ip: null, source: code ? 'backup' : 'manual', dupWindowMs: 14 * 86400000, note: String(f.get('note') ?? '').slice(0, 200),
  })
  if (r.ok) return `Saved as #${r.orderNo}: ${qf + qo} rolls, $${r.price.total}. It now counts against ${ds.day.label}.`
  if (r.existing) return `Already saved as #${r.existing.orderNo} (same phone, day and rolls). Nothing was added.`
  return `NOT saved: that doesn't fit in what's left for ${ds.day.label}. Raise the limit or release rolls you set aside first.`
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
  const again = await findExisting(env, 'idem_key = ?', idemKey)
  if (again) return json({ ok: true, duplicate: true, ...again })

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

  // Optional. Carlos reads it before he confirms, so it never changes the price or the count by itself.
  const customerNote = typeof b.note === 'string' ? b.note.replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : ''

  const cur = await currentDrop(env), st = await statesFor(env, cur)
  // The page was open while Carlos published something new. Never mix one week's cart with another week's menu.
  if (cur && b.dropId != null && int(b.dropId) !== cur.id) return fail('The menu just changed. Nothing was sent. Refresh the page to see this week\'s rolls.', 409, { reason: 'changed' })
  if (!cur || !st.orderingOpen) return fail('Ordering is closed right now. Follow us on Instagram for the next drop, or text us.', 409, { reason: 'closed' })
  const { week } = cur
  const ds = st.days.find((d) => d.day.id === b.dayId)
  if (!ds) return fail('Pick a bake day.', 400, { field: 'day' })
  if (!ds.available) {
    const why = { sold_out: 'is sold out', closed: 'is closed for orders', cutoff: 'is past the order deadline', past: 'has passed', not_open: 'is not open yet', no_limit: 'is not open yet', '': '' }[ds.reason]
    return fail(`${ds.day.label} ${why}. Please pick another day or text us.`, 409, { reason: ds.reason })
  }
  const stop = ds.day.stops.find((s) => s.id === b.stopId) ?? (!b.stopId && ds.day.stops.length === 1 ? ds.day.stops[0] : undefined)
  if (!stop && b.stopId) return fail('That pickup spot or time just changed. Nothing was sent. Refresh the page and pick again.', 409, { reason: 'changed' })
  if (!stop) return fail('Pick a pickup spot.', 400, { field: 'stop' })
  if (qf > 0 && ds.flavorSoldOut) return fail(`${week.flavor.name} is sold out for ${ds.day.label}.`, 409, { reason: 'flavor_sold_out' })
  if (qo > 0 && ds.ogSoldOut) return fail(`The OG is sold out for ${ds.day.label}.`, 409, { reason: 'og_sold_out' })
  if (ds.flavorRemaining != null && qf > ds.flavorRemaining) return fail(`Only ${ds.flavorRemaining} ${week.flavor.name} left for ${ds.day.label}.`, 409, { reason: 'flavor_limit', left: ds.flavorRemaining })
  if (ds.ogRemaining != null && qo > ds.ogRemaining) return fail(`Only ${ds.ogRemaining} of The OG left for ${ds.day.label}.`, 409, { reason: 'og_limit', left: ds.ogRemaining })
  if (ds.remaining != null && rolls > ds.remaining) return fail(`Only ${ds.remaining} ${ds.remaining === 1 ? 'roll' : 'rolls'} left for ${ds.day.label}.`, 409, { reason: 'limit', left: ds.remaining })

  // The customer must pay exactly what they saw.
  const due = bestPrice(qf, qo, week.prices).total
  if (b.total != null && int(b.total) !== due) return fail('Prices were just updated. Nothing was sent. Refresh the page to see the new total.', 409, { reason: 'changed' })

  // Likely accidental repeat: same phone, same day, same rolls in the last 15 minutes.
  const dup = await findExisting(env, SAME_ORDER, phone, ds.day.date, ds.day.id, qf, qo, Date.now() - 15 * 60 * 1000)
  if (dup) return json({ ok: true, duplicate: true, ...dup })

  const ins = await insertOrder(env, { idemKey, qf, qo, name, phone, cur, ds, stop, ip, source: 'web', dupWindowMs: 15 * 60 * 1000, customerNote })
  if (!ins.ok) {
    if (ins.existing) return json({ ok: true, duplicate: true, ...ins.existing })
    return fail(`Sorry, those rolls for ${ds.day.label} just got taken. Please lower the number, pick another day or text us.`, 409, { reason: 'limit' })
  }
  const { price } = ins

  // The order is saved. Now send email + SMS in the background (each on its own); the retry timer covers failures.
  ctx.waitUntil(notifyOrder(env, ins.id).catch((e) => logEvent(env, 'notify_crash', String(e))))
  ctx.waitUntil(pushOrder(env, ins.id))

  return json({ ok: true, orderNo: ins.orderNo, rolls, total: price.total, priceNote: mixedNote(price), status: 'pending', receipt: { flavorName: week.flavor.name, qtyFlavor: qf, qtyOg: qo, day: ds.day.label, stopId: stop.id, where: stop.where, when: stop.when } satisfies Receipt })
}
