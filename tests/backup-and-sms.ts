// Backup path (Web3Forms) and text messages. Every network call here is faked: nothing real is sent.
import { smsText, smsShort, SMS_MAX, notifyOrder, type OrderRow } from '../worker/notify'
import type { Env } from '../worker/env'
import type { OrderInput } from '../site/src/api'

let pass = 0, fail = 0
const check = (name: string, ok: boolean, d: unknown = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok ? ' -> ' + JSON.stringify(d) : ''}`) }
const g = globalThis as any
type Call = { url: string; body: any }
let calls: Call[] = []
const reply = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
const fake = (fn: (c: Call, n: number) => Response) => { calls = []; g.fetch = async (url: string, init: any) => { const c = { url, body: JSON.parse(init?.body ?? 'null') }; calls.push(c); return fn(c, calls.length) } }
const realTimeout = g.setTimeout; g.setTimeout = (f: any, ms: number) => realTimeout(f, Math.min(ms, 5))
const o: OrderInput = { dropId: 1, total: 29, qtyFlavor: 3, qtyOg: 3, dayId: 'sat', stopId: 'ls', name: 'Alex Smith', phone: '8165550123', idemKey: 'abcd1234-0000-4000-8000-000000000000', startedAt: 0, company: '' }
const toBackup = () => calls.filter((c) => c.url.includes('web3forms'))
const toServer = () => calls.filter((c) => c.url === '/api/order')

async function main() {
  g.location = { hostname: 'glazedandconfusedkc.com', search: '' }; g.window = g
  const prod = await import('../site/src/api')

  fake(() => reply(409, { ok: false, error: 'Saturday is sold out', reason: 'sold_out' }))
  let r: any = await prod.sendOrder(o, 'x', true)
  check('Sold out is final: no retry, no backup email', !r.ok && toServer().length === 1 && toBackup().length === 0, calls)

  fake((_, n) => n === 1 ? reply(502, '<html>bad gateway') : reply(200, { ok: true, duplicate: true, orderNo: '0042', rolls: 6, total: 29 }))
  r = await prod.sendOrder(o, 'x', true)
  check('Lost answer: retry uses the same key and gets the real order number', r.ok && r.orderNo === '0042' && !r.duplicate && toServer().every((c) => c.body.idemKey === o.idemKey), r)
  check('...and no backup email goes out', toBackup().length === 0)

  fake((c) => c.url === '/api/order' ? reply(500, { ok: false, error: 'boom' }) : reply(200, { success: true }))
  r = await prod.sendOrder(o, '3 x MilkRun, 3 x The OG', true)
  const mail = toBackup()[0]?.body
  check('Server down: 3 tries, then exactly one backup email', toServer().length === 3 && toBackup().length === 1)
  check('Backup result has no order number and no price', r.ok && r.fallback && r.orderNo === '' && r.total === 0, r)
  check('Backup email says not counted, no rolls reserved, and carries the code', /NOT counted/.test(mail.subject) && /NO rolls are reserved/.test(mail.message) && mail.message.includes('abcd1234'), mail)

  fake((c) => c.url === '/api/order' ? reply(503, '') : reply(200, { success: true }))
  r = await prod.sendOrder(o, 'x', false)
  check('Server down AND stock never loaded: no backup email, customer is asked to text', !r.ok && r.reason === 'unreachable' && toBackup().length === 0, r)

  fake((c) => c.url === '/api/order' ? reply(503, '') : reply(500, {}))
  r = await prod.sendOrder(o, 'x', true)
  check('Server and backup both down: customer is told nothing is reserved', !r.ok && /nothing is reserved/.test(r.error), r)

  // Texts: worst-case lengths across every day and stop, longest name, biggest order
  let longFull = 0, longShort = 0
  const base = { id: 1, order_no: '0042', created_at: 0, flavor_name: 'MilkRun', bake_date: '', phone: '8165550123', price_note: null, status: 'pending', test: 0 }
  for (const name of ['Alex Smith', 'Maximiliana Montgomery-Featherstonehaugh the Third']) for (const [f, og] of [[3, 3], [48, 48]]) for (const flavor_name of ['MilkRun', 'Black Cat S\u2019mores Deluxe Edit'])
    for (const s of [{ where: 'Pickup spot by text', when: 'Time set by text' }, { where: "Lee's Summit", when: '9:30 a.m.' }, { where: 'Downtown Kansas City, by the city market', when: 'after 11 a.m. until sold out ok' }]) { const d = { label: 'Sat, Jan 2' }
      const row = { ...base, name, flavor_name, qty_flavor: f, qty_og: og, rolls: f + og, total: 432, bake_day_label: d.label, stop_where: s.where, stop_when: s.when } as OrderRow
      longFull = Math.max(longFull, smsText(row).length); longShort = Math.max(longShort, smsShort(row).length)
    }
  const typical = { ...base, name: 'Alex Smith', qty_flavor: 3, qty_og: 3, rolls: 6, total: 29, bake_day_label: 'Sat, Dec 26', stop_where: "Lee's Summit", stop_when: '9:30 a.m.' } as OrderRow
  console.log(`      typical full = ${smsText(typical).length} chars, longest full = ${longFull}; typical short = ${smsShort(typical).length}, longest short = ${longShort}`)
  console.log(smsShort(typical).split('\n').map((l) => '        ' + l).join('\n'))
  check(`Full text never passes ${SMS_MAX} characters`, longFull <= SMS_MAX && SMS_MAX < 256)
  const long = smsShort({ ...typical, name: 'Maximiliana Montgomery-Featherstonehaugh', flavor_name: 'Strawberry Cheesecake', qty_flavor: 48, qty_og: 48, total: 432 })
  check('Short text keeps name, order number, rolls, price, pickup and status, even at its longest', ['#0042', 'Maximiliana', '48 Strawberry', '48 OG', '$432', 'Sat, Dec 26', "Lee's Summit", 'Needs confirm'].every((t) => long.includes(t)), long)
  check('Short text always fits one 120-character piece', longShort <= 120)
  const odd = { ...typical, name: 'Jos\u00e9 \u201cPepe\u201d \ud83c\udf00 N\u00fa\u00f1ez' }
  check('Emoji and curly quotes in a name cannot double the cost', [smsText(odd), smsShort(odd)].every((t) => /^[\x0A\x20-\x7E]*$/.test(t)))

  // Live text sending against a fake Textbelt
  const saved: any[] = []
  const status: Record<string, string> = {}
  const db = { prepare: (sql: string) => ({ bind: (...a: any[]) => ({
    run: async () => { const m = /SET (sms|email)_status = '(\w+)'/.exec(sql); if (m) status[m[1]] = m[2]; if (sql.includes('sms_credit')) saved.push(JSON.parse(a[0])); if (sql.includes("_error = ? ")) saved.push(a[0]); return { meta: { changes: 1 } } },
    first: async () => typical }) }) }
  const env = { DB: db, NOTIFY_MODE: 'live', TEXTBELT_KEY: 'k', NOTIFY_SMS_TO: '8165550000', NOTIFY_EMAIL_TO: 'a@b.c', NOTIFY_EMAIL_FROM: 'o@b.c', SITE_URL: 'https://x', EMAIL: { send: async () => ({}) } } as unknown as Env
  fake(() => reply(200, { success: true, textId: '1', quotaRemaining: 48 }))
  await notifyOrder(env, 1)
  check('Text goes only to Carlos and the credit balance is remembered', status.sms === 'sent' && calls.length === 1 && calls[0].body.phone === '8165550000' && saved.some((x) => x.left === 48), { status, saved })
  check('Text has the order number and name, no customer phone, no web link', /#0042/.test(calls[0].body.message) && /Alex Smith/.test(calls[0].body.message) && !/0123|http/.test(calls[0].body.message))
  check('Texts from the test site start with TEST', calls[0].body.message.includes('TEST'), calls[0].body.message)
  fake(() => reply(200, { success: false, error: 'Out of quota', quotaRemaining: 0 }))
  await notifyOrder(env, 1)
  check('Out of credits: text marked failed with the reason, email still sent', status.sms === 'failed' && status.email === 'sent' && saved.includes('Textbelt: Out of quota'), { status, saved })

  console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0)
}
main()
