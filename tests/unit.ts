// Unit checks that don't need the server: KC time + daylight saving, schedule phases, pricing.
import { kcToUtc, kcFormat } from '../shared/time'
import { bestPrice, mixedDeal, mixedNote, normalizePhone } from '../shared/pricing'
import { dayStates, loadSettings } from '../worker/availability'
import { nameKey } from '../worker/drops'
import { DEFAULT_PRICES, PALETTE, byLabel, cleanDrop, checkDrop, emptyDrop, toWeek, type DropData, type Prices } from '../shared/week'

let pass = 0, fail = 0
const check = (name: string, ok: boolean, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && d ? ' -> ' + d : ''}`) }

// Time: CST is UTC-6, CDT is UTC-5
check('Dec noon KC = 18:00 UTC (CST)', kcToUtc('2026-12-21 12:00') === Date.UTC(2026, 11, 21, 18, 0))
check('July noon KC = 17:00 UTC (CDT)', kcToUtc('2026-07-04 12:00') === Date.UTC(2026, 6, 4, 17, 0))
check('Day after spring-forward (Mar 9 2026) 9:00 = 14:00 UTC', kcToUtc('2026-03-09 09:00') === Date.UTC(2026, 2, 9, 14, 0))
check('Day after fall-back (Nov 2 2026) 9:00 = 15:00 UTC', kcToUtc('2026-11-02 09:00') === Date.UTC(2026, 10, 2, 15, 0))
check('Format shows KC time', kcFormat(Date.UTC(2026, 11, 21, 18, 0)).includes('12:00 PM'), kcFormat(Date.UTC(2026, 11, 21, 18, 0)))
check('Empty/invalid time is not a date', Number.isNaN(kcToUtc('')) && Number.isNaN(kcToUtc('Dec 21')))

// A drop's life
const day = (date: string, all: number | null = 40) => ({ date, preorderOnly: false, byText: false, stops: [{ where: 'Downtown KC', when: 'after 11 a.m.' }], limits: { all, flavor: null, og: null }, cutoff: '' })
const drop: DropData = { ...emptyDrop(), name: 'MilkRun', days: [day('2026-12-30'), day('2027-01-02')] }
const ann = kcToUtc('2026-12-21 12:00'), cur = (d = drop) => ({ id: 1, publishAt: ann, data: d, week: toWeek(d, 10) }), s0 = { orderingOpen: true, days: {} }
check('Before the announcement: nothing can be ordered', dayStates(ann - 60000, cur(), s0, {}).days.every((d) => !d.available))
check('At the announcement: open', dayStates(ann, cur(), s0, {}).days.every((d) => d.available))
check('Comes down by itself at 3 PM on the last bake day', !dayStates(kcToUtc('2027-01-02 15:01'), cur(), s0, {}).live && dayStates(kcToUtc('2027-01-02 14:59'), cur(), s0, {}).live)
const st = dayStates(kcToUtc('2026-12-31 00:30'), cur(), s0, {})
check('After Wednesday ends, Wed is closed but Sat stays open', st.days[0].reason === 'past' && st.days[1].available)
check('No limit = closed, never unlimited', dayStates(ann, cur({ ...drop, days: [day('2027-01-09', null)] }), s0, {}).days[0].reason === 'no_limit')
const lum = (h: string) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] }
check('Every weekly color is easy to read (contrast 4.5+)', Object.values(PALETTE).every((c) => { const [a, b] = [lum(c.bg), lum(c.ink)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05) >= 4.5 }))
check('Same flavor however it is typed', ['MilkRun', 'milk run', 'Milk-Run!', 'The MilkRun'].every((n) => nameKey(n) === 'milkrun') && nameKey('Black Cat S\u2019mores') === nameKey("Black Cat S'mores"))
check('Junk never breaks the editor', [null, 5, 'x', [], { days: 'no', build: {}, prices: 7 }, { days: [null, {}] }].every((x) => Array.isArray(cleanDrop(x).days)))
check('Real site starts with ordering OFF until it is switched on', (await loadSettings({ ENVIRONMENT: 'production', DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }) }) } } as never, [])).orderingOpen === false)

// Pricing: compare against an independent brute force for every combination up to 30 + 30
const straight = (q: number, p: { one: number; six: number; twelve: number }) => { let best = Infinity; for (let a = 0; a * 12 <= q; a++) for (let b = 0; a * 12 + b * 6 <= q; b++) best = Math.min(best, a * p.twelve + b * p.six + (q - a * 12 - b * 6) * p.one); return best }
const wrong = (P: Prices) => {
  for (let f = 0; f <= 30; f++) for (let o = 0; o <= 30; o++) {
    let want = Infinity
    for (let m12 = 0; m12 * 6 <= Math.min(f, o); m12++) for (let m6 = 0; m12 * 6 + m6 * 3 <= Math.min(f, o); m6++) {
      const used = m12 * 6 + m6 * 3
      want = Math.min(want, m12 * P.mixed.twelve + m6 * P.mixed.six + straight(f - used, P.flavor) + straight(o - used, P.og))
    }
    if (bestPrice(f, o, P).total !== want) return `${f}/${o}: got ${bestPrice(f, o, P).total}, cheapest ${want}`
  }
  return ''
}
check('Cheapest valid price for all 961 combinations (0-30 of each)', !wrong(DEFAULT_PRICES), wrong(DEFAULT_PRICES))
let odd = '', tried = 0
const rnd = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1))
while (tried < 40 && !odd) {
  const t = () => { const one = rnd(3, 12), six = rnd(one * 3, one * 6); return { one, six, twelve: rnd(six, six * 2) } }, P = { flavor: t(), og: t(), mixed: { six: rnd(15, 60), twelve: rnd(30, 110) } }
  if (checkDrop({ ...drop, prices: P }, { now: ann, goesOut: ann, alreadyLive: true }).some((x) => x.at === 'prices')) continue
  tried++; odd = wrong(P)
}
check('Still the cheapest with 40 random price lists the editor would accept', !odd, odd)
const five: Prices = { ...DEFAULT_PRICES, flavor: { ...DEFAULT_PRICES.og } }
const five$ = (f: number, o: number) => bestPrice(f, o, five).total
check('Flavor at $5: any mix counts together, no mixed box price', five$(1, 0) === 5 && five$(1, 1) === 10 && five$(3, 3) === 25 && five$(4, 2) === 25 && five$(6, 6) === 48 && five$(4, 8) === 48 && five$(5, 8) === 53 && five$(20, 28) === 192 && !mixedDeal(6, 6, five) && !mixedNote(bestPrice(6, 6, five)))
check('Mixed box only used with an even split available', bestPrice(6, 0, DEFAULT_PRICES).mixedHalfDozens === 0 && bestPrice(3, 3, DEFAULT_PRICES).mixedHalfDozens === 1)

check('Move the bake day and "Order by" moves too', byLabel(toWeek({ ...drop, days: [day('2027-01-09')] }, 10).bakeDays[0].cutoff) === 'Fri, Jan 8, 8 PM' && byLabel(toWeek({ ...drop, days: [day('2027-01-01')] }, 10).bakeDays[0].cutoff) === 'Thu, Dec 31, 8 PM')

// Phone
check('Phone: accepts (816) 555-0123, 816.555.0123, +18165550123', ['(816) 555-0123', '816.555.0123', '+18165550123'].every((p) => normalizePhone(p) === '8165550123'))
check('Phone: rejects short, letters, 0/1 area codes', ['555-0123', 'call me', '1165550123', '0165550123'].every((p) => normalizePhone(p) === ''))

console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0)
