// Weekly drops: drafts, publishing, scheduling, undo, and the Confused Cast.
import type { Env } from './env'
import { toWeek, cleanDrop, checkDrop, emptyDrop, dayLabel, hasLimit, PALETTE, DEFAULT_PRICES, type DropData, type DropDay, type Week } from '../shared/week'
import { kcToUtc, kcFormat, kcDate } from '../shared/time'
import { onePrice } from '../shared/pricing'
import type { CastFlavor } from '../shared/flavors'
import { logEvent } from './util'

export type DropRow = { id: number; draft: string | null; live: string | null; publish_at: number | null; rev: number; created_at: number; updated_at: number }
export type Current = { id: number; publishAt: number; data: DropData; week: Week }

const parse = (s: string | null): DropData => { try { return cleanDrop(JSON.parse(s ?? '{}')) } catch { return emptyDrop() } }
export const draftOf = (r: DropRow) => parse(r.draft ?? r.live)
export const liveOf = (r: DropRow) => (r.live ? parse(r.live) : null)
export const stateOf = (r: DropRow, now = Date.now()): 'draft' | 'scheduled' | 'out' => (!r.live || r.publish_at == null ? 'draft' : r.publish_at > now ? 'scheduled' : 'out')

/** The drop customers see right now: the newest one whose time has come. Scheduling needs no timer. */
export async function currentDrop(env: Env, now = Date.now()): Promise<Current | null> {
  const r = await env.DB.prepare('SELECT * FROM drops WHERE live IS NOT NULL AND publish_at <= ? ORDER BY publish_at DESC, id DESC LIMIT 1').bind(now).first<DropRow>()
  return r ? asCurrent(r) : null
}
export function asCurrent(r: DropRow): Current {
  const data = liveOf(r) ?? draftOf(r)
  return { id: r.id, publishAt: r.publish_at ?? 0, data, week: toWeek(data, data.flavorNo ?? 0) }
}
export const getDrop = (env: Env, id: number) => env.DB.prepare('SELECT * FROM drops WHERE id = ?').bind(id).first<DropRow>()
export async function listDrops(env: Env, limit = 40) {
  return (await env.DB.prepare('SELECT * FROM drops ORDER BY COALESCE(publish_at, 9e15) DESC, id DESC LIMIT ?').bind(limit).all<DropRow>()).results ?? []
}

// ---------- The Confused Cast ----------
export type FlavorRow = { no: number; name: string; name_key: string; aka: string | null; month: string | null; build: string; field: string | null; ink: string | null; photo: string | null; allergens: string; drop_id: number | null; blurb: string | null }
/** 'Milk Run', 'MilkRun!' and 'The Milkrun' are all the same flavor. */
export const nameKey = (n: string) => n.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^the(?=.{3})/, '')

export const allFlavors = async (env: Env) => (await env.DB.prepare('SELECT * FROM flavors ORDER BY no').all<FlavorRow>()).results ?? []
/** Only flavors customers have actually seen. A scheduled drop's new flavor stays secret. */
export async function publicCast(env: Env, now = Date.now()): Promise<CastFlavor[]> {
  const rows = (await env.DB.prepare(
    'SELECT f.* FROM flavors f LEFT JOIN drops d ON d.id = f.drop_id WHERE f.drop_id IS NULL OR (d.live IS NOT NULL AND d.publish_at <= ?) ORDER BY f.no',
  ).bind(now).all<FlavorRow>()).results ?? []
  return rows.map(castCard)
}
export const castCard = (f: FlavorRow): CastFlavor => ({ no: f.no, name: f.name, aka: f.aka ?? '', month: f.month ?? '', build: JSON.parse(f.build), field: f.field ?? '#2a1209', ink: f.ink ?? '#fbf4e8', photo: f.photo ?? '' })

function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

// ---------- Editing ----------
export type Result = { ok: true; msg: string; id?: number; rev?: number } | { ok: false; errors?: { at: string; msg: string }[]; warnings?: string[]; error?: string }
const STALE: Result = { ok: false, error: 'This drop was changed somewhere else (another tab or your phone). Reload the page, then make your change again.' }

/** Next week's drop: keeps prices (a one-week $5 flavor goes back to the usual flavor price), the OG photo and pickup spots. Never keeps limits, deadlines, flavor or photo. */
export async function newDrop(env: Env, fromId?: number): Promise<number> {
  const now = Date.now(), today = kcDate(now)
  const latest = await env.DB.prepare('SELECT * FROM drops WHERE live IS NOT NULL ORDER BY publish_at DESC, id DESC LIMIT 1').first<DropRow>()
  const from = fromId ? await getDrop(env, fromId) : null
  const d = emptyDrop(), last = latest ? liveOf(latest)! : null
  if (last) {
    d.prices = last.prices; d.ogPhoto = last.ogPhoto
    if (onePrice(last.prices)) {
      const past = (await env.DB.prepare('SELECT * FROM drops WHERE live IS NOT NULL ORDER BY publish_at DESC, id DESC LIMIT 12').all<DropRow>()).results ?? []
      const usual = past.map((x) => liveOf(x)!.prices).find((p) => !onePrice(p)) ?? DEFAULT_PRICES
      d.prices = { flavor: usual.flavor, og: last.prices.og, mixed: usual.mixed }
    }
    const lastDate = last.days.map((x) => x.date).sort().pop() ?? today
    d.days = last.days.map((x): DropDay => {
      let date = x.date
      do date = addDays(date, 7); while (date <= today || date <= lastDate)
      return { date, preorderOnly: x.preorderOnly, byText: x.byText, stops: x.stops, limits: { all: null, flavor: null, og: null }, cutoff: '' }
    }).sort((a, b) => a.date.localeCompare(b.date))
  }
  if (from) {
    const f = liveOf(from) ?? draftOf(from)
    Object.assign(d, { flavorNo: f.flavorNo, name: f.name, aka: f.aka, blurb: f.blurb, build: f.build, photo: f.photo, accent: f.accent, allergens: f.allergens, note: 'Back by request' })
  }
  const r = await env.DB.prepare('INSERT INTO drops (draft, created_at, updated_at) VALUES (?, ?, ?) RETURNING id').bind(JSON.stringify(d), now, now).first<{ id: number }>()
  return r!.id
}
const addDays = (date: string, n: number) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10) }

export async function saveDraft(env: Env, id: number, rev: number, raw: unknown): Promise<Result> {
  const r = await env.DB.prepare('UPDATE drops SET draft = ?, rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ? RETURNING rev').bind(JSON.stringify(cleanDrop(raw)), Date.now(), id, rev).first<{ rev: number }>()
  return r ? { ok: true, msg: 'Draft saved. Customers can\'t see it.', rev: r.rev } : STALE
}

/** Throw away unpublished changes. A drop that never went out disappears; a live one just loses its pending edits. */
export async function discardDraft(env: Env, id: number): Promise<Result> {
  const row = await getDrop(env, id)
  if (!row) return { ok: false, error: 'That drop is already gone.' }
  if (row.live) {
    await env.DB.prepare('UPDATE drops SET draft = NULL, rev = rev + 1, updated_at = ? WHERE id = ?').bind(Date.now(), id).run()
    return { ok: true, msg: 'Changes thrown away. The published drop is untouched.' }
  }
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM orders WHERE drop_id = ?').bind(id).first<{ n: number }>()
  if (n?.n) return { ok: false, error: `This drop has ${n.n} orders, so it can't be deleted. You can still edit and publish it.` }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM flavors WHERE drop_id = ?').bind(id),
    env.DB.prepare('DELETE FROM drops WHERE id = ? AND live IS NULL').bind(id),
  ])
  return { ok: true, msg: 'Draft deleted.' }
}

/**
 * Publish a draft, schedule it, or push changes to a drop that is already out. `when` = 'now' or KC time.
 * Problems stop it. Warnings are shown once and need a yes (`confirm`).
 */
export async function publish(env: Env, id: number, rev: number, when: string, confirm: boolean): Promise<Result> {
  const now = Date.now(), row = await getDrop(env, id)
  if (!row) return { ok: false, error: 'That drop no longer exists.' }
  if (row.rev !== rev) return STALE
  const state = stateOf(row, now), d = draftOf(row), before = liveOf(row)
  // Changes to a drop that's already out go out right away and keep its original start.
  const goesOut = state === 'out' ? row.publish_at! : when === 'now' ? now : kcToUtc(when)
  if (!Number.isFinite(goesOut)) return { ok: false, errors: [{ at: 'publish', msg: 'Pick a date and time for the announcement.' }] }
  if (state !== 'out' && when !== 'now' && goesOut <= now) return { ok: false, errors: [{ at: 'publish', msg: 'That time has already passed. Pick a later one, or publish now.' }] }
  const errors = checkDrop(d, { now, goesOut, alreadyLive: state === 'out' }), warnings: string[] = []

  // Cast: same name = same flavor, always. No duplicate cards.
  const flavors = await allFlavors(env), key = nameKey(d.name)
  const mine = flavors.find((f) => f.drop_id === id)
  let target = d.flavorNo ? flavors.find((f) => f.no === d.flavorNo) : undefined
  const sameName = flavors.find((f) => f.name_key === key)
  if (!key) d.name.length > 1 && errors.push({ at: 'flavor', msg: 'The flavor name needs letters or numbers.' })
  else if (sameName && target && sameName.no !== target.no) errors.push({ at: 'flavor', msg: `"${sameName.name}" is already another flavor in the Confused Cast (No. ${sameName.no}). Pick it from the list instead.` })
  else if (sameName) target = sameName
  else if (!target) {
    target = mine
    const near = flavors.find((f) => f.no !== mine?.no && key.length > 4 && distance(f.name_key, key) <= 2)
    if (near) warnings.push(`"${d.name}" looks a lot like "${near.name}" (No. ${near.no}). If it's the same roll, go back and pick it from the list. If it's really new, carry on.`)
  }

  if (target && target.drop_id !== id && !d.updateCast && target.name !== d.name) warnings.push(`This week it's called "${d.name}", but its Confused Cast card will still say "${target.name}". To change the card too, tick "Also update its Confused Cast card".`)

  // Bake days: one date belongs to one drop, or the limits would mix.
  const others = (await env.DB.prepare('SELECT * FROM drops WHERE live IS NOT NULL AND id != ? ORDER BY publish_at DESC LIMIT 12').bind(id).all<DropRow>()).results ?? []
  for (const o of others) {
    const od = liveOf(o)!
    for (const x of d.days) if (x.date && od.days.some((y) => y.date === x.date)) errors.push({ at: 'days', msg: `${dayLabel(x.date)} already belongs to ${od.name}. Use a different date, or remove it there first.` })
  }
  if (errors.length) return { ok: false, errors }

  // Things worth a second look.
  const cur = others.find((o) => o.publish_at! <= goesOut)
  if (state !== 'out' && cur) {
    const left = liveOf(cur)!.days.filter((x) => kcToUtc(`${x.date} 23:59`) > goesOut)
    if (left.length) warnings.push(`${liveOf(cur)!.name} still has a bake day on ${left.map((x) => dayLabel(x.date)).join(' and ')}. It comes off the website when this drop goes out. Orders you already have are safe.`)
  }
  const orders = (await env.DB.prepare("SELECT flavor_name, bake_date, stop_where, stop_when, SUM(rolls) AS rolls, COUNT(*) AS n FROM orders WHERE drop_id = ? AND status IN ('pending', 'confirmed') AND test = 0 GROUP BY flavor_name, bake_date, stop_where, stop_when").bind(id)
    .all<{ flavor_name: string; bake_date: string; stop_where: string; stop_when: string; rolls: number; n: number }>()).results ?? []
  if (orders.length) {
    const wk = toWeek(d, 0), sum = (f: (o: (typeof orders)[number]) => boolean) => orders.filter(f).reduce((a, o) => a + o.n, 0)
    const names = sum((o) => o.flavor_name !== d.name)
    if (names) warnings.push(`${names} open order${names > 1 ? 's' : ''} already say "${orders.find((o) => o.flavor_name !== d.name)!.flavor_name}". They keep that name, price and pickup. If the roll itself changed, text those customers.`)
    const gone = sum((o) => !wk.bakeDays.some((x) => x.date === o.bake_date && x.stops.some((s) => s.where === o.stop_where && s.when === o.stop_when)))
    if (gone) warnings.push(`${gone} open order${gone > 1 ? 's have' : ' has'} a bake day or pickup spot you changed or removed. The order keeps what the customer picked, so text them the new plan.`)
    for (const x of wk.bakeDays) { const r = orders.filter((o) => o.bake_date === x.date).reduce((a, o) => a + o.rolls, 0); if (x.limits.all != null && r > x.limits.all) warnings.push(`${x.label} already has ${r} rolls ordered, more than the ${x.limits.all} you entered.`) }
  }
  const ref = before ?? (cur ? liveOf(cur) : null)
  if (ref && JSON.stringify(ref.prices) !== JSON.stringify(d.prices)) warnings.push(`Prices changed: flavor $${ref.prices.flavor.one}/$${ref.prices.flavor.six}/$${ref.prices.flavor.twelve} is now $${d.prices.flavor.one}/$${d.prices.flavor.six}/$${d.prices.flavor.twelve}. OG $${ref.prices.og.one}/$${ref.prices.og.six}/$${ref.prices.og.twelve} is now $${d.prices.og.one}/$${d.prices.og.six}/$${d.prices.og.twelve}. ${onePrice(d.prices) ? 'Same price for both, so any 6 or 12 counts as a box and the mixed box price is off.' : `Mixed $${ref.prices.mixed.six}/$${ref.prices.mixed.twelve} is now $${d.prices.mixed.six}/$${d.prices.mixed.twelve}.`}`)
  if (warnings.length && !confirm) return { ok: false, warnings }

  // Save it all in one go.
  const isNew = !target, no = target?.no ?? Math.max(0, ...flavors.map((f) => f.no)) + 1
  const introduced = isNew || target!.drop_id === id
  const c = PALETTE[d.accent], month = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short' }).format(new Date(`${d.days.map((x) => x.date).sort()[0]}T12:00:00Z`))
  const card = [d.name, key, d.aka, JSON.stringify(d.build), c.bg, c.ink, d.photo, JSON.stringify(d.allergens), d.blurb]
  const touchCast = !isNew && (introduced || d.updateCast)
  const data = JSON.stringify({ ...d, flavorNo: no, updateCast: false })
  const ops = [
    env.DB.prepare('UPDATE drops SET live = ?, draft = NULL, publish_at = ?, rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ?').bind(data, goesOut, now, id, rev),
    env.DB.prepare('INSERT INTO drop_versions (drop_id, at, data, publish_at, cast_before) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM drops WHERE id = ? AND rev = ?)').bind(id, now, data, goesOut, touchCast ? JSON.stringify(target) : null, id, rev + 1),
  ]
  if (isNew) ops.push(env.DB.prepare('INSERT INTO flavors (no, name, name_key, aka, month, build, field, ink, photo, allergens, blurb, drop_id, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM drops WHERE id = ? AND rev = ?)')
    .bind(no, d.name, key, d.aka, month, card[3], c.bg, c.ink, d.photo, card[7], d.blurb, id, now, id, rev + 1))
  else if (touchCast) ops.push(env.DB.prepare('UPDATE flavors SET name = ?, name_key = ?, aka = ?, build = ?, field = ?, ink = ?, photo = ?, allergens = ?, blurb = ? WHERE no = ?').bind(...card, no))
  else ops.push(env.DB.prepare('UPDATE flavors SET allergens = ?, blurb = COALESCE(blurb, ?) WHERE no = ?').bind(card[7], d.blurb, no))
  const res = await env.DB.batch(ops)
  if (res[0].meta.changes !== 1) return STALE
  await logEvent(env, 'drop_published', { id, name: d.name, goesOut, state })
  const castNote = isNew ? ` ${d.name} joins the Confused Cast as No. ${no}${goesOut > now ? ' when it goes out' : ''}.` : ''
  return { ok: true, id, rev: rev + 1, msg: (state === 'out' ? 'Changes are live.' : goesOut > now ? `Scheduled. It goes out by itself ${kcFormat(goesOut)}.` : `${d.name} is live.`) + castNote }
}

/** Take a scheduled drop off the calendar. It becomes a draft again. */
export async function unschedule(env: Env, id: number): Promise<Result> {
  const r = await env.DB.prepare('UPDATE drops SET draft = COALESCE(draft, live), live = NULL, publish_at = NULL, rev = rev + 1, updated_at = ?1 WHERE id = ?2 AND live IS NOT NULL AND publish_at > ?1').bind(Date.now(), id).run()
  // It's a plain draft now, so its publish history starts over. Otherwise a later undo could put it back on the calendar.
  if (r.meta.changes) await env.DB.prepare('UPDATE drop_versions SET undone = 1 WHERE drop_id = ?').bind(id).run()
  return r.meta.changes ? { ok: true, msg: 'Taken off the schedule. It\'s a draft again.' } : { ok: false, error: 'That drop isn\'t scheduled (it may have just gone out). Use "Undo last publish" instead.' }
}

/**
 * Undo the last publish. If the drop was published before, that earlier version comes back. If this was its first
 * time out, it goes back to being a draft and the previous drop returns. Orders are never touched.
 * Roll limits and deadlines for dates that stay are kept as they are now, so an undo can't oversell.
 */
export async function undoPublish(env: Env, id: number): Promise<Result> {
  const row = await getDrop(env, id)
  if (!row?.live) return { ok: false, error: 'Nothing to undo: this drop isn\'t published.' }
  const v = (await env.DB.prepare('SELECT * FROM drop_versions WHERE drop_id = ? AND undone = 0 ORDER BY id DESC LIMIT 2').bind(id).all<{ id: number; data: string; publish_at: number; cast_before: string | null }>()).results ?? []
  const [last, prev] = v, now = Date.now(), current = liveOf(row)!
  const ops = []
  if (prev) {
    const p = parse(prev.data)
    for (const x of p.days) { const c = current.days.find((y) => y.date === x.date); if (c) { x.limits = c.limits; x.cutoff = c.cutoff } }
    ops.push(env.DB.prepare('UPDATE drops SET live = ?, publish_at = ?, draft = ?, rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ?').bind(JSON.stringify(p), prev.publish_at, row.draft ?? row.live, now, id, row.rev))
  } else ops.push(env.DB.prepare('UPDATE drops SET draft = COALESCE(draft, live), live = NULL, publish_at = NULL, rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ?').bind(now, id, row.rev))
  if (last) ops.push(env.DB.prepare('UPDATE drop_versions SET undone = 1 WHERE id = ?').bind(last.id))
  if (last?.cast_before) {
    const f = JSON.parse(last.cast_before) as FlavorRow
    ops.push(env.DB.prepare('UPDATE flavors SET name = ?, name_key = ?, aka = ?, build = ?, field = ?, ink = ?, photo = ?, allergens = ?, blurb = ? WHERE no = ?').bind(f.name, f.name_key, f.aka, f.build, f.field, f.ink, f.photo, f.allergens, f.blurb, f.no))
  }
  const res = await env.DB.batch(ops)
  if (res[0].meta.changes !== 1) return STALE
  await logEvent(env, 'drop_undone', { id })
  return { ok: true, msg: prev && prev.publish_at > now ? `Undone. It's back on the schedule for ${kcFormat(prev.publish_at)}.` : prev ? 'Undone. The version before it is live again, and your changes are saved as a draft.' : 'Undone. It\'s a draft again, and the website went back to the drop before it.' }
}

/** Change limits or the deadline for one bake day from the Inventory page. Takes effect right away. */
export async function setDay(env: Env, id: number, date: string, patch: Partial<Pick<DropDay, 'limits' | 'cutoff'>>): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    const row = await getDrop(env, id)
    if (!row) return false
    const apply = (s: string | null) => { if (!s) return null; const d = parse(s), x = d.days.find((y) => y.date === date); if (x) Object.assign(x, patch); return JSON.stringify(d) }
    const r = await env.DB.prepare('UPDATE drops SET live = ?, draft = ?, rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ?').bind(apply(row.live), apply(row.draft), Date.now(), id, row.rev).run()
    if (r.meta.changes) return true
  }
  return false
}
export { hasLimit }

/** Everything the public page needs. Says nothing about drafts or scheduled drops. */
export async function siteData(env: Env, now = Date.now()) {
  const cur = await currentDrop(env, now), cast = await publicCast(env, now)
  return { dropId: cur?.id ?? 0, live: !!cur && now <= kcToUtc(cur.week.ends), week: cur?.week ?? null, cast }
}
/** The same thing for a draft, for the preview page (admin only). */
export async function previewData(env: Env, id: number) {
  const row = await getDrop(env, id)
  if (!row) return null
  const d = draftOf(row), cast = await publicCast(env)
  const known = d.flavorNo ?? cast.find((f) => nameKey(f.name) === nameKey(d.name))?.no
  const no = known ?? Math.max(0, ...(await allFlavors(env)).map((f) => f.no)) + 1
  return { dropId: id, live: true, week: toWeek({ ...d, name: d.name || 'Flavor name' }, no), cast, preview: true }
}
