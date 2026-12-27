// What can be ordered right now. Limits and deadlines live in the drop, under each bake day's exact date.
// The quick switches (open, sold out) live in `settings`, also by date. So nothing carries into another week.
import type { Env } from './env'
import { isProd } from './util'
import { hasLimit, lowAt, maxPerItem, type BakeDay } from '../shared/week'
import { kcToUtc } from '../shared/time'
import type { Current } from './drops'

export type DaySwitches = { open?: boolean; flavorSoldOut?: boolean; ogSoldOut?: boolean }
export type Settings = { orderingOpen: boolean; days: Record<string, DaySwitches> }
const marks = (a: unknown[]) => `(${a.map(() => '?').join(', ') || 'NULL'})`

export async function loadSettings(env: Env, dates: string[]): Promise<Settings> {
  const rows = await env.DB.prepare(`SELECT key, value FROM settings WHERE key = 'ordering_open' OR key IN ${marks(dates)}`).bind(...dates.map((d) => `day:${d}`)).all<{ key: string; value: string }>()
  // The real site starts with ordering OFF. It only opens when Carlos turns it on in /admin.
  const s: Settings = { orderingOpen: !isProd(env), days: {} }
  for (const r of rows.results ?? []) {
    try {
      if (r.key === 'ordering_open') s.orderingOpen = JSON.parse(r.value) !== false
      else s.days[r.key.slice(4)] = JSON.parse(r.value)
    } catch { /* ignore a bad row */ }
  }
  return s
}
const put = (env: Env, key: string, value: unknown) =>
  env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, JSON.stringify(value)).run()
export const saveSwitches = (env: Env, date: string, s: DaySwitches) => put(env, `day:${date}`, s)
export const setOrderingOpen = (env: Env, open: boolean) => put(env, 'ordering_open', open)

type Count = { rolls: number; flavor: number; og: number }
export type Requested = Record<string, Count & { held?: Count }>   // by date; totals INCLUDE rolls set aside

export type Hold = { id: number; created_at: number; bake_day_id: string; kind: string; label: string | null; qty_flavor: number; qty_og: number }
export async function activeHolds(env: Env, dates: string[]): Promise<Hold[]> {
  return (await env.DB.prepare(`SELECT * FROM holds WHERE week_key IN ${marks(dates)} AND released_at IS NULL ORDER BY id`).bind(...dates).all<Hold>()).results ?? []
}

export async function requestedByDay(env: Env, dates: string[]): Promise<Requested> {
  const rows = await env.DB.prepare(
    `SELECT week_key AS d, SUM(rolls) AS rolls, SUM(qty_flavor) AS f, SUM(qty_og) AS o FROM orders WHERE week_key IN ${marks(dates)} AND status != 'canceled' AND test = 0 GROUP BY week_key`,
  ).bind(...dates).all<{ d: string; rolls: number; f: number; o: number }>()
  const out: Requested = {}
  for (const r of rows.results ?? []) out[r.d] = { rolls: r.rolls ?? 0, flavor: r.f ?? 0, og: r.o ?? 0 }
  for (const h of await activeHolds(env, dates)) {
    const d = (out[h.bake_day_id] ??= { rolls: 0, flavor: 0, og: 0 })
    const held = (d.held ??= { rolls: 0, flavor: 0, og: 0 })
    for (const c of [d, held]) { c.flavor += h.qty_flavor; c.og += h.qty_og; c.rolls += h.qty_flavor + h.qty_og }
  }
  return out
}

export type DayState = {
  day: BakeDay
  open: boolean
  limit: number | null; flavorLimit: number | null; ogLimit: number | null
  remaining: number | null; flavorRemaining: number | null; ogRemaining: number | null
  used: Count; held: Count
  flavorSoldOut: boolean; ogSoldOut: boolean
  available: boolean
  reason: '' | 'no_limit' | 'closed' | 'sold_out' | 'cutoff' | 'past' | 'not_open'
  cutoff: string
}
export type States = { live: boolean; orderingOpen: boolean; masterOn: boolean; switches: Settings['days']; days: DayState[] }

export function dayStates(now: number, cur: Current | null, settings: Settings, req: Requested): States {
  const master = { masterOn: settings.orderingOpen, switches: settings.days }
  if (!cur) return { live: false, orderingOpen: false, days: [], ...master }
  const live = now >= cur.publishAt && now <= kcToUtc(cur.week.ends)
  const orderingOpen = live && settings.orderingOpen
  const left = (limit: number | null, used: number) => (limit == null ? null : Math.max(0, limit - used))
  const days = cur.week.bakeDays.map((day): DayState => {
    const s = settings.days[day.date] ?? {}, { all: limit, flavor: flavorLimit, og: ogLimit } = day.limits
    const { held = { rolls: 0, flavor: 0, og: 0 }, ...used } = req[day.date] ?? { rolls: 0, flavor: 0, og: 0 }
    const remaining = left(limit, used.rolls), flavorRemaining = left(flavorLimit, used.flavor), ogRemaining = left(ogLimit, used.og)
    const flavorSoldOut = !!s.flavorSoldOut || flavorRemaining === 0, ogSoldOut = !!s.ogSoldOut || ogRemaining === 0
    const open = s.open !== false, cutoff = day.cutoff
    let reason: DayState['reason'] = ''
    if (!orderingOpen) reason = 'not_open'
    else if (now > kcToUtc(`${day.date} 23:59`)) reason = 'past'
    else if (cutoff && now > kcToUtc(cutoff)) reason = 'cutoff'
    else if (!open) reason = 'closed'
    // No limit set = not on sale. A forgotten number must never mean "sell forever".
    else if (!hasLimit(day.limits)) reason = 'no_limit'
    else if (remaining === 0 || (flavorSoldOut && ogSoldOut)) reason = 'sold_out'
    return { day, open, limit, remaining, flavorLimit, ogLimit, flavorRemaining, ogRemaining, used, held, flavorSoldOut, ogSoldOut, available: reason === '', reason, cutoff }
  })
  return { live, orderingOpen, days, ...master }
}

export async function statesFor(env: Env, cur: Current | null, now = Date.now()): Promise<States> {
  const dates = cur?.week.bakeDays.map((d) => d.date) ?? []
  return dayStates(now, cur, await loadSettings(env, dates), await requestedByDay(env, dates))
}

/**
 * What the public page sees. `left` is only filled in when stock is low, so the page never brags or misleads.
 * `most` is the biggest order that fits, so the form can warn before someone sends too many.
 */
export function publicView(st: States, dropId: number) {
  const low = (d: DayState, n: number | null) => (d.available && n != null && n <= lowAt ? n : null)
  const fits = (n: number | null) => (n == null ? null : Math.min(n, 2 * maxPerItem))
  return {
    dropId, live: st.live, orderingOpen: st.orderingOpen,
    days: st.days.map((d) => ({
      id: d.day.id, available: d.available, reason: d.reason === 'no_limit' ? 'not_open' : d.reason,
      left: low(d, d.remaining), flavorSoldOut: d.flavorSoldOut, flavorLeft: low(d, d.flavorRemaining), ogSoldOut: d.ogSoldOut, ogLeft: low(d, d.ogRemaining),
      most: { all: fits(d.remaining), flavor: fits(d.flavorRemaining), og: fits(d.ogRemaining) },
    })),
  }
}
