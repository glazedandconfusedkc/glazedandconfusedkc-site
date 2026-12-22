import type { Env } from './env'
import { week, type BakeDay } from '../shared/week'
import { kcToUtc } from '../shared/time'

export const weekKey = () => week.announce

export type DaySettings = { open?: boolean; limit?: number | null; flavorLimit?: number | null; ogLimit?: number | null; flavorSoldOut?: boolean; ogSoldOut?: boolean; cutoff?: string }
export type Settings = { orderingOpen: boolean; days: Record<string, DaySettings> }

export async function loadSettings(env: Env): Promise<Settings> {
  const rows = await env.DB.prepare('SELECT key, value FROM settings WHERE key = ? OR key LIKE ?').bind('ordering_open', `day:${weekKey()}:%`).all<{ key: string; value: string }>()
  const s: Settings = { orderingOpen: true, days: {} }
  for (const r of rows.results ?? []) {
    try {
      if (r.key === 'ordering_open') s.orderingOpen = JSON.parse(r.value) !== false
      else s.days[r.key.split(':').pop()!] = JSON.parse(r.value)
    } catch { /* ignore a bad row */ }
  }
  return s
}

export async function saveDaySettings(env: Env, dayId: string, patch: DaySettings) {
  const cur = (await loadSettings(env)).days[dayId] ?? {}
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(`day:${weekKey()}:${dayId}`, JSON.stringify({ ...cur, ...patch })).run()
}

export async function setOrderingOpen(env: Env, open: boolean) {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind('ordering_open', JSON.stringify(open)).run()
}

type Count = { rolls: number; flavor: number; og: number }
export type Requested = Record<string, Count & { held?: Count }>   // totals INCLUDE held rolls

export type Hold = { id: number; created_at: number; bake_day_id: string; kind: string; label: string | null; qty_flavor: number; qty_og: number }
export async function activeHolds(env: Env): Promise<Hold[]> {
  return (await env.DB.prepare('SELECT * FROM holds WHERE week_key = ? AND released_at IS NULL ORDER BY id').bind(weekKey()).all<Hold>()).results ?? []
}

export async function requestedByDay(env: Env): Promise<Requested> {
  const rows = await env.DB.prepare(
    "SELECT bake_day_id AS d, SUM(rolls) AS rolls, SUM(qty_flavor) AS f, SUM(qty_og) AS o FROM orders WHERE week_key = ? AND status != 'canceled' AND test = 0 GROUP BY bake_day_id",
  ).bind(weekKey()).all<{ d: string; rolls: number; f: number; o: number }>()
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
  reason: '' | 'closed' | 'sold_out' | 'cutoff' | 'past' | 'not_open'
  cutoff: string
}

export function dayStates(now: number, settings: Settings, req: Requested, previewLive = false): { phase: Phase; orderingOpen: boolean; days: DayState[] } {
  const phase = previewLive ? 'live' : phaseAt(now)
  const orderingOpen = phase === 'live' && settings.orderingOpen
  const days = week.bakeDays.map((day): DayState => {
    const s = settings.days[day.id] ?? {}
    const limit = s.limit !== undefined ? s.limit : day.limit
    const used = req[day.id] ?? { rolls: 0, flavor: 0, og: 0 }
    const remaining = limit == null ? null : Math.max(0, limit - used.rolls)
    const flavorLimit = s.flavorLimit !== undefined ? s.flavorLimit : day.flavorLimit
    const ogLimit = s.ogLimit !== undefined ? s.ogLimit : day.ogLimit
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
      reason: d.reason,
      left: d.available && d.remaining != null && d.remaining <= week.lowAt ? d.remaining : null,
      flavorSoldOut: d.flavorSoldOut,
      flavorLeft: d.available && d.flavorRemaining != null && d.flavorRemaining <= week.lowAt ? d.flavorRemaining : null,
      ogSoldOut: d.ogSoldOut,
      ogLeft: d.available && d.ogRemaining != null && d.ogRemaining <= week.lowAt ? d.ogRemaining : null,
    })),
  }
}
