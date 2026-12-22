import type { Env } from './env'
import { week, limits, type BakeDay } from '../shared/week'
import { isProd } from './util'
import { kcToUtc } from '../shared/time'

/**
 * Orders, limits and set-aside rolls are all filed under the exact bake DATE (the week_key column holds it).
 * So nothing can leak from one week into the next, and moving the announce time never loses count.
 */
export const dateOf = (dayId: string) => week.bakeDays.find((d) => d.id === dayId)?.date ?? ''
export const weekDates = () => week.bakeDays.map((d) => d.date)
export const inDates = () => `(${week.bakeDays.map(() => '?').join(', ')})`

export type DaySettings = { open?: boolean; limit?: number | null; flavorLimit?: number | null; ogLimit?: number | null; flavorSoldOut?: boolean; ogSoldOut?: boolean; cutoff?: string }
export type Settings = { orderingOpen: boolean; days: Record<string, DaySettings> }

export async function loadSettings(env: Env): Promise<Settings> {
  const rows = await env.DB.prepare(`SELECT key, value FROM settings WHERE key = 'ordering_open' OR key IN ${inDates()}`).bind(...weekDates().map((d) => `day:${d}`)).all<{ key: string; value: string }>()
  // The real site starts with ordering OFF. It only opens when Carlos turns it on in /admin.
  const s: Settings = { orderingOpen: !isProd(env), days: {} }
  for (const r of rows.results ?? []) {
    try {
      if (r.key === 'ordering_open') s.orderingOpen = JSON.parse(r.value) !== false
      else { const d = week.bakeDays.find((x) => `day:${x.date}` === r.key); if (d) s.days[d.id] = JSON.parse(r.value) }
    } catch { /* ignore a bad row */ }
  }
  return s
}

export async function saveDaySettings(env: Env, dayId: string, patch: DaySettings) {
  const cur = (await loadSettings(env)).days[dayId] ?? {}
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(`day:${dateOf(dayId)}`, JSON.stringify({ ...cur, ...patch })).run()
}

export async function setOrderingOpen(env: Env, open: boolean) {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind('ordering_open', JSON.stringify(open)).run()
}

type Count = { rolls: number; flavor: number; og: number }
export type Requested = Record<string, Count & { held?: Count }>   // totals INCLUDE held rolls

export type Hold = { id: number; created_at: number; bake_day_id: string; kind: string; label: string | null; qty_flavor: number; qty_og: number }
export async function activeHolds(env: Env): Promise<Hold[]> {
  return (await env.DB.prepare(`SELECT * FROM holds WHERE week_key IN ${inDates()} AND released_at IS NULL ORDER BY id`).bind(...weekDates()).all<Hold>()).results ?? []
}

export async function requestedByDay(env: Env): Promise<Requested> {
  const rows = await env.DB.prepare(
    `SELECT bake_day_id AS d, SUM(rolls) AS rolls, SUM(qty_flavor) AS f, SUM(qty_og) AS o FROM orders WHERE week_key IN ${inDates()} AND status != 'canceled' AND test = 0 GROUP BY bake_day_id`,
  ).bind(...weekDates()).all<{ d: string; rolls: number; f: number; o: number }>()
  const out: Requested = {}
  for (const r of rows.results ?? []) out[r.d] = { rolls: r.rolls ?? 0, flavor: r.f ?? 0, og: r.o ?? 0 }
  for (const h of await activeHolds(env)) {
    const d = (out[h.bake_day_id] ??= { rolls: 0, flavor: 0, og: 0 })
    const held = (d.held ??= { rolls: 0, flavor: 0, og: 0 })
    for (const c of [d, held]) { c.flavor += h.qty_flavor; c.og += h.qty_og; c.rolls += h.qty_flavor + h.qty_og }
  }
  return out
}

export type Phase = 'before' | 'live' | 'after'
export function phaseAt(now: number): Phase {
  if (now < kcToUtc(week.announce)) return 'before'
  if (now > kcToUtc(week.ends)) return 'after'
  return 'live'
}

export type DayState = {
  day: BakeDay
  open: boolean
  limit: number | null
  remaining: number | null        // rolls left under the production limit (null = no limit)
  flavorLimit: number | null
  ogLimit: number | null
  flavorRemaining: number | null
  ogRemaining: number | null
  used: Count
  held: Count
  flavorSoldOut: boolean
  ogSoldOut: boolean
  available: boolean
  reason: '' | 'no_limit' | 'closed' | 'sold_out' | 'cutoff' | 'past' | 'not_open'
  cutoff: string
}

export function dayStates(now: number, settings: Settings, req: Requested, previewLive = false): { phase: Phase; orderingOpen: boolean; days: DayState[] } {
  const phase = previewLive ? 'live' : phaseAt(now)
  const orderingOpen = phase === 'live' && settings.orderingOpen
  const days = week.bakeDays.map((day): DayState => {
    const s = settings.days[day.id] ?? {}
    const base = limits[day.date] ?? {}
    const limit = s.limit !== undefined ? s.limit : base.all ?? null
    const used = req[day.id] ?? { rolls: 0, flavor: 0, og: 0 }
    const remaining = limit == null ? null : Math.max(0, limit - used.rolls)
    const flavorLimit = s.flavorLimit !== undefined ? s.flavorLimit : base.flavor ?? null
    const ogLimit = s.ogLimit !== undefined ? s.ogLimit : base.og ?? null
    const flavorRemaining = flavorLimit == null ? null : Math.max(0, flavorLimit - used.flavor)
    const ogRemaining = ogLimit == null ? null : Math.max(0, ogLimit - used.og)
    const flavorSoldOut = !!s.flavorSoldOut || flavorRemaining === 0
    const ogSoldOut = !!s.ogSoldOut || ogRemaining === 0
    const cutoff = s.cutoff !== undefined ? s.cutoff : day.cutoff
    const open = s.open !== false
    let reason: DayState['reason'] = ''
    if (!orderingOpen) reason = 'not_open'
    else if (now > kcToUtc(`${day.date} 23:59`)) reason = 'past'
    else if (cutoff && now > kcToUtc(cutoff)) reason = 'cutoff'
    else if (!open) reason = 'closed'
    // No limit set = not on sale. A forgotten number must never mean "sell forever".
    else if (limit == null && (flavorLimit == null || ogLimit == null)) reason = 'no_limit'
    else if (remaining === 0 || (flavorSoldOut && ogSoldOut)) reason = 'sold_out'
    return { day, open, limit, remaining, flavorLimit, ogLimit, flavorRemaining, ogRemaining, used, held: used.held ?? { rolls: 0, flavor: 0, og: 0 }, flavorSoldOut, ogSoldOut, available: reason === '', reason, cutoff }
  })
  return { phase, orderingOpen, days }
}

/** What the public page sees. Exact counts are only shown when low, so the page never brags or misleads. */
export function publicView(st: ReturnType<typeof dayStates>) {
  return {
    phase: st.phase,
    orderingOpen: st.orderingOpen,
    days: st.days.map((d) => ({
      id: d.day.id,
      available: d.available,
      reason: d.reason === 'no_limit' ? 'not_open' : d.reason,
      left: d.available && d.remaining != null && d.remaining <= week.lowAt ? d.remaining : null,
      flavorSoldOut: d.flavorSoldOut,
      flavorLeft: d.available && d.flavorRemaining != null && d.flavorRemaining <= week.lowAt ? d.flavorRemaining : null,
      ogSoldOut: d.ogSoldOut,
      ogLeft: d.available && d.ogRemaining != null && d.ogRemaining <= week.lowAt ? d.ogRemaining : null,
    })),
  }
}
