// Unit checks that don't need the server: KC time + daylight saving, schedule phases, pricing.
import { kcToUtc, kcFormat } from '../shared/time'
import { bestPrice, normalizePhone } from '../shared/pricing'
import { phaseAt, dayStates, loadSettings } from '../worker/availability'
import { week, prices, mixed } from '../shared/week'

let pass = 0, fail = 0
const check = (name: string, ok: boolean, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && d ? ' -> ' + d : ''}`) }

// Time: CST is UTC-6, CDT is UTC-5
check('Dec noon KC = 18:00 UTC (CST)', kcToUtc('2026-12-21 12:00') === Date.UTC(2026, 11, 21, 18, 0))
check('July noon KC = 17:00 UTC (CDT)', kcToUtc('2026-07-04 12:00') === Date.UTC(2026, 6, 4, 17, 0))
check('Day after spring-forward (Mar 9 2026) 9:00 = 14:00 UTC', kcToUtc('2026-03-09 09:00') === Date.UTC(2026, 2, 9, 14, 0))
check('Day after fall-back (Nov 2 2026) 9:00 = 15:00 UTC', kcToUtc('2026-11-02 09:00') === Date.UTC(2026, 10, 2, 15, 0))
check('Format shows KC time', kcFormat(Date.UTC(2026, 11, 21, 18, 0)).includes('12:00 PM'), kcFormat(Date.UTC(2026, 11, 21, 18, 0)))
check('Empty/invalid time is not a date', Number.isNaN(kcToUtc('')) && Number.isNaN(kcToUtc('Dec 21')))

// Schedule phases
const ann = kcToUtc(week.announce), end = kcToUtc(week.ends)
check('One minute before announce = before (ordering closed)', phaseAt(ann - 60000) === 'before')
check('At announce = live', phaseAt(ann) === 'live')
check('One minute after end = after (closes by itself)', phaseAt(end + 60000) === 'after')
const s0 = { orderingOpen: true, days: {} }
check('Before announce: no day can be ordered', dayStates(ann - 60000, s0, {}).days.every((d) => !d.available && d.reason === 'not_open'))
const wedNight = kcToUtc('2026-12-31 00:30')
const st = dayStates(wedNight, s0, {})
check('After Wednesday ends, Wed is closed but Sat stays open', !st.days[0].available && st.days[0].reason === 'past' && st.days[1].available)

// A bake day moved to a new date keeps no limit
const satDay = week.bakeDays[1], keep = satDay.date
satDay.date = '2027-01-09'
const moved = dayStates(ann + 60000, s0, {}).days[1]
satDay.date = keep
check('New date = no limit carried over = closed', moved.limit === null && moved.reason === 'no_limit', JSON.stringify(moved.reason))
check('Real site starts with ordering OFF until it is switched on', (await loadSettings({ ENVIRONMENT: 'production', DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }) }) } } as never)).orderingOpen === false)

// Pricing: compare against an independent brute force for every combination up to 30 + 30
const straight = (q: number, p: { one: number; six: number; twelve: number }) => { let best = Infinity; for (let a = 0; a * 12 <= q; a++) for (let b = 0; a * 12 + b * 6 <= q; b++) best = Math.min(best, a * p.twelve + b * p.six + (q - a * 12 - b * 6) * p.one); return best }
let bad = ''
for (let f = 0; f <= 30; f++) for (let o = 0; o <= 30; o++) {
  let want = Infinity
  for (let m12 = 0; m12 * 6 <= Math.min(f, o); m12++) for (let m6 = 0; m12 * 6 + m6 * 3 <= Math.min(f, o); m6++) {
    const used = m12 * 6 + m6 * 3
    want = Math.min(want, m12 * mixed.twelve + m6 * mixed.six + straight(f - used, prices.flavor) + straight(o - used, prices.og))
  }
  if (bestPrice(f, o).total !== want && !bad) bad = `${f}/${o}: got ${bestPrice(f, o).total}, cheapest ${want}`
}
check('Cheapest valid price for all 961 combinations (0-30 of each)', !bad, bad)
check('Mixed box only used with an even split available', bestPrice(6, 0).mixedHalfDozens === 0 && bestPrice(3, 3).mixedHalfDozens === 1)

// Phone
check('Phone: accepts (816) 555-0123, 816.555.0123, +18165550123', ['(816) 555-0123', '816.555.0123', '+18165550123'].every((p) => normalizePhone(p) === '8165550123'))
check('Phone: rejects short, letters, 0/1 area codes', ['555-0123', 'call me', '1165550123', '0165550123'].every((p) => normalizePhone(p) === ''))

console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0)
