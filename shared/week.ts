// WHAT A WEEKLY DROP IS. Carlos fills these in from /admin (Weekly drop). Nothing in this file changes week to week.
// All times are Kansas City local time, 'YYYY-MM-DD HH:MM'. Daylight saving is handled in shared/time.ts.
import { kcToUtc } from './time'

export type Tier = { one: number; six: number; twelve: number }
export type Prices = { flavor: Tier; og: Tier; mixed: { six: number; twelve: number } }
export type Stop = { id: string; where: string; when: string }
export type DayLimits = { all: number | null; flavor: number | null; og: number | null }

/** What gets saved in the database for one weekly drop. */
export type DropDay = {
  date: string                      // 'YYYY-MM-DD'
  preorderOnly: boolean
  byText: boolean                   // true = "Carlos texts you the spot and time"
  stops: { where: string; when: string }[]
  limits: DayLimits                 // belongs to this date only; a new week always starts blank
  cutoff: string                    // order deadline, '' = 8 PM the night before
}
export type DropData = {
  flavorNo: number | null           // number in the Confused Cast; null = a brand-new flavor
  name: string; aka: string; note: string; blurb: string; build: string[]
  photo: string                     // built-in key ('milkrun') or an uploaded photo ('/photos/xxxx')
  ogPhoto: string                   // '' = the standard OG photo
  accent: string                    // key from PALETTE
  allergens: string[]               // on top of BASE_ALLERGENS
  allergensChecked: boolean
  updateCast: boolean               // also change this flavor's card in the Confused Cast
  prices: Prices
  days: DropDay[]
  closes: string                    // when the drop comes off the site; '' = 3 PM on the last bake day
}

/** The approved brand colors, each with the text color that stays readable on it. */
export const PALETTE: Record<string, { label: string; bg: string; ink: string }> = {
  charcoal: { label: 'Charcoal', bg: '#1d1a17', ink: '#fbf4e8' },
  espresso: { label: 'Espresso', bg: '#2a1209', ink: '#fbf4e8' },
  orange: { label: 'Orange', bg: '#e4561c', ink: '#2a1209' },
  rust: { label: 'Deep orange', bg: '#c4410f', ink: '#fffaf2' },
  yellow: { label: 'Yellow', bg: '#f6c21c', ink: '#2a1209' },
  teal: { label: 'Teal', bg: '#1fb2ad', ink: '#2a1209' },
  purple: { label: 'Purple', bg: '#7a3fc6', ink: '#fbf4e8' },
}
export const BASE_ALLERGENS = ['Wheat', 'Milk', 'Eggs', 'Soy']
export const EXTRA_ALLERGENS = ['Peanuts', 'Tree nuts', 'Sesame']
export const DEFAULT_PRICES: Prices = { flavor: { one: 6, six: 32, twelve: 60 }, og: { one: 5, six: 25, twelve: 48 }, mixed: { six: 29, twelve: 54 } }
export const maxPerItem = 48
export const lowAt = 6              // show "Only N left" at this many or fewer

export type BakeDay = { id: string; date: string; label: string; note: string; preorderOnly: boolean; stops: Stop[]; limits: DayLimits; cutoff: string }
/** A drop, worked out for the website and the order server. */
export type Week = {
  flavor: { no: number; name: string; aka: string; note: string; photo: string; blurb: string; accent: string; accentInk: string; build: string[] }
  ogPhoto: string; allergens: string[]; prices: Prices; ends: string; bakeDays: BakeDay[]
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
export const dayLabel = (date: string) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d)))
}
/** No deadline typed in: orders close at 8 PM the night before, so nobody orders after the pickup has passed. */
export const deadlineOf = (d: { date: string; cutoff: string }) => {
  if (d.cutoff || !d.date) return d.cutoff
  const x = new Date(`${d.date}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - 1)
  return `${x.toISOString().slice(0, 10)} 20:00`
}
/** 'YYYY-MM-DD HH:MM' as customers read it: 'Fri, Jan 1, 8 PM'. */
export const byLabel = (at: string) => {
  const [h, m] = at.slice(11).split(':').map(Number)
  return `${dayLabel(at.slice(0, 10))}, ${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`
}
export const closesAt = (d: DropData) => d.closes || (d.days.length ? `${[...d.days].map((x) => x.date).sort().pop()} 15:00` : '')

export function toWeek(d: DropData, no: number): Week {
  const c = PALETTE[d.accent] ?? PALETTE.charcoal
  return {
    flavor: { no, name: d.name, aka: d.aka, note: d.note, photo: d.photo, blurb: d.blurb, accent: c.bg, accentInk: c.ink, build: d.build },
    ogPhoto: d.ogPhoto, allergens: [...BASE_ALLERGENS, ...d.allergens], prices: d.prices, ends: closesAt(d),
    bakeDays: [...d.days].sort((a, b) => a.date.localeCompare(b.date)).map((x) => {
      const stops: Stop[] = x.byText ? [{ id: 'text', where: 'Pickup spot by text', when: 'Time set by text' }]
        : x.stops.map((s) => ({ id: slug(`${s.where} ${s.when}`), where: s.where, when: s.when }))
      const spots = x.byText ? 'Spot and time by text.' : `${stops.map((s) => `${s.where} ${s.when}`).join(' or ')}.`
      return { id: x.date, date: x.date, label: dayLabel(x.date), note: `${x.preorderOnly ? 'Pre-order only. ' : ''}${spots}`.replace(/\.\.$/, '.'), preorderOnly: x.preorderOnly, stops, limits: x.limits, cutoff: deadlineOf(x) }
    }),
  }
}

export const emptyDrop = (): DropData => ({
  flavorNo: null, name: '', aka: '', note: '', blurb: '', build: [], photo: '', ogPhoto: '', accent: 'charcoal',
  allergens: [], allergensChecked: false, updateCast: false, prices: structuredClone(DEFAULT_PRICES), days: [], closes: '',
})

/** Turns whatever arrives into a safe, well-formed drop. Never throws. */
export function cleanDrop(raw: unknown): DropData {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const t = (v: unknown, max: number) => String(v ?? '').replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
  const n = (v: unknown) => { const x = Math.floor(Number(v)); return v === '' || v == null || !Number.isFinite(x) ? null : Math.max(0, Math.min(500, x)) }
  const usd = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0 }
  const when = (v: unknown) => { const s = String(v ?? '').replace('T', ' ').slice(0, 16); return Number.isFinite(kcToUtc(s)) && s.length === 16 ? s : '' }
  const tier = (p: any): Tier => ({ one: usd(p?.one), six: usd(p?.six), twelve: usd(p?.twelve) })
  const photo = (v: unknown) => (/^(\/photos\/[a-z0-9]{8,40}|[a-z0-9]{2,30})$/.test(String(v ?? '')) ? String(v) : '')
  return {
    flavorNo: Number.isInteger(r.flavorNo) && r.flavorNo > 0 ? r.flavorNo : null,
    name: t(r.name, 28), aka: t(r.aka, 50), note: t(r.note, 30), blurb: t(r.blurb, 160),
    build: (Array.isArray(r.build) ? r.build : []).map((x: unknown) => t(x, 40)).filter(Boolean).slice(0, 6),
    photo: photo(r.photo), ogPhoto: photo(r.ogPhoto), accent: PALETTE[r.accent] ? r.accent : 'charcoal',
    allergens: EXTRA_ALLERGENS.filter((a) => Array.isArray(r.allergens) && r.allergens.includes(a)),
    allergensChecked: r.allergensChecked === true, updateCast: r.updateCast === true,
    prices: { flavor: tier(r.prices?.flavor), og: tier(r.prices?.og), mixed: { six: usd(r.prices?.mixed?.six), twelve: usd(r.prices?.mixed?.twelve) } },
    days: (Array.isArray(r.days) ? r.days : []).slice(0, 5).map((d: any): DropDay => ({
      date: /^\d{4}-\d{2}-\d{2}$/.test(d?.date) && Number.isFinite(kcToUtc(d.date)) ? d.date : '',
      preorderOnly: d?.preorderOnly === true, byText: d?.byText === true,
      stops: (Array.isArray(d?.stops) ? d.stops : []).slice(0, 4).map((s: any) => ({ where: t(s?.where, 40), when: t(s?.when, 30) })).filter((s: any) => s.where || s.when),
      limits: { all: n(d?.limits?.all), flavor: n(d?.limits?.flavor), og: n(d?.limits?.og) }, cutoff: when(d?.cutoff),
    })),
    closes: when(r.closes),
  }
}

export const hasLimit = (l: DayLimits) => l.all != null || (l.flavor != null && l.og != null)

export type Problem = { at: string; msg: string }
/** Everything that must be right before a drop can go out. `at` tells the editor which section to jump to. */
export function checkDrop(d: DropData, o: { now: number; goesOut: number; alreadyLive: boolean }): Problem[] {
  const p: Problem[] = [], add = (at: string, msg: string) => p.push({ at, msg })
  if (d.name.length < 2) add('flavor', 'Give the flavor a name.')
  if (!d.aka) add('flavor', 'Say what it is in a few words, like "Cookies & cream cinnamon roll".')
  if (!d.blurb) add('flavor', 'Write the one-line description.')
  if (!d.build.length) add('flavor', 'List at least one topping.')
  if (!d.allergensChecked) add('flavor', 'Check the allergens and tick the box.')
  if (!d.photo) add('photo', 'Add a photo of the roll.')
  if (!d.days.length) add('days', 'Add at least one bake day.')
  const seen = new Set<string>()
  d.days.forEach((x, i) => {
    const who = x.date ? dayLabel(x.date) : `Bake day ${i + 1}`
    if (!x.date) { add('days', `${who}: pick a date.`); return }
    if (seen.has(x.date)) add('days', `${who} is listed twice.`)
    seen.add(x.date)
    if (!o.alreadyLive && kcToUtc(`${x.date} 23:59`) < Math.max(o.now, o.goesOut)) add('days', `${who} is over before this drop goes out. Fix the date.`)
    if (!x.byText && !x.stops.length) add('days', `${who}: add a pickup spot, or choose "I'll text them".`)
    if (!x.byText && x.stops.some((s) => !s.where || !s.when)) add('days', `${who}: every pickup spot needs a place and a time.`)
    if (new Set(x.stops.map((s) => slug(`${s.where} ${s.when}`))).size !== x.stops.length) add('days', `${who}: the same pickup spot is listed twice.`)
    if (!hasLimit(x.limits)) add('days', `${who}: set how many rolls you're baking. Limits never carry over.`)
    if (x.cutoff && kcToUtc(x.cutoff) > kcToUtc(`${x.date} 23:59`)) add('days', `${who}: the order deadline is after the bake day.`)
    if (!o.alreadyLive && kcToUtc(deadlineOf(x)) <= o.goesOut) add('days', x.cutoff ? `${who}: the order deadline is before the drop goes out.` : `${who}: orders close at 8 PM the night before, and that's before the drop goes out. Set a later order deadline.`)
  })
  const ends = kcToUtc(closesAt(d))
  if (d.days.length && d.days.every((x) => x.date)) {
    if (ends < kcToUtc([...seen].sort().pop()!)) add('days', 'The drop comes down before the last bake day.')
    else if (!o.alreadyLive && ends <= o.goesOut) add('days', 'The drop would come down before it goes out.')
  }
  const all: [string, number][] = [['Flavor single', d.prices.flavor.one], ['Flavor half dozen', d.prices.flavor.six], ['Flavor dozen', d.prices.flavor.twelve], ['OG single', d.prices.og.one], ['OG half dozen', d.prices.og.six], ['OG dozen', d.prices.og.twelve], ['Mixed half dozen', d.prices.mixed.six], ['Mixed dozen', d.prices.mixed.twelve]]
  for (const [k, v] of all) if (!Number.isInteger(v) || v < 1 || v > 500) add('prices', `${k}: use a whole dollar price from $1 to $500.`)
  for (const [k, x] of [['Flavor', d.prices.flavor], ['OG', d.prices.og]] as const) if (x.six > x.one * 6 || x.twelve > x.six * 2) add('prices', `${k}: the box costs more than buying the rolls one by one. Check for a typo.`)
  return p
}

export const contact = {
  phone: '(816) 366-8318',
  tel: '+18163668318',
  email: 'glazedandconfusedkc@gmail.com',
  instagram: 'glazedandconfused.kc',
  instagramUrl: 'https://www.instagram.com/glazedandconfused.kc/',
  facebookUrl: 'https://www.facebook.com/profile.php?id=61595462633655',
}

// Founder section. When the portrait is ready, add img/carlos.webp and set portrait: '/img/carlos.webp'.
export const founder = { portrait: '/img/carlos.webp', portraitAlt: 'Carlos Perez, chef and founder of Glazed & Confused KC' }

// Web3Forms public access key (designed to be public; used ONLY as a browser fallback if our
// order server can't be reached, so a request is never silently lost).
export const web3formsKey = 'e91a8455-fa63-4fc6-a707-c33f9ef72cc3'
