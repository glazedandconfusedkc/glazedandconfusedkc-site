// The weekly drop editor: drafts, publishing, scheduling, undo, the Confused Cast, photos, backup,
// and that customer orders stay exactly as they were when the week changes. No real emails or texts.
import { BASE, check, sleep, sql, start, order, avail, admin, api, signIn, signOut, resetDb, say, finish, crash, waitNotify, cookie } from './harness.mjs'
import { rmSync } from 'node:fs'

const site = async () => (await fetch(`${BASE}/api/site`)).json()
const kc = (min) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(Date.now() + min * 60000)).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` }
const day = (date, over = {}) => ({ date, preorderOnly: false, byText: false, stops: [{ where: "Lee's Summit", when: '9:30 a.m.' }], limits: { all: 30, flavor: 12, og: 18 }, cutoff: '', ...over })
const P = { flavor: { one: 6, six: 32, twelve: 60 }, og: { one: 5, six: 25, twelve: 48 }, mixed: { six: 29, twelve: 54 } }
const drop = (o = {}) => ({ flavorNo: null, name: 'Lemon Drop', aka: 'Lemon cinnamon roll', note: '', blurb: 'Bright lemon glaze over our OG dough.', build: ['Lemon glaze', 'Candied zest'], photo: 'creamsicle', ogPhoto: '', accent: 'yellow', allergens: [], allergensChecked: true, updateCast: false, prices: P, days: [day('2027-01-06'), day('2027-01-09')], closes: '', ...o })
const row = (id) => sql(`SELECT * FROM drops WHERE id = ${id}`)[0]
const make = async (data) => { const r = await admin('/admin/drops/new', {}); const id = Number(r.headers.get('location').split('/').pop()); return { id, rev: row(id).rev, data } }
const put = (d, when = 'now', confirm = true) => api(`drop/${d.id}/publish`, { rev: row(d.id).rev, data: d.data, when, confirm })
const errs = (r) => (r.errors ?? []).map((e) => e.msg).join(' | ')
const text = async (p) => (await admin(p)).text()

async function main() {
  // ---------- A brand-new website (what the real one looks like on day one) ----------
  resetDb(false)
  await start('mock')
  const e0 = await site(), a0 = await avail(), o0 = await order({ qtyOg: 1 })
  check('Empty database: site opens, Cast is there, nothing can be ordered', e0.week === null && !e0.live && e0.cast.length === 12 && !a0.orderingOpen && !o0.ok)
  check('Empty database: home page loads', (await (await fetch(`${BASE}/`)).text()).includes('gc-data'))

  resetDb(); await start('mock')
  signOut()
  for (const p of ['/admin/drops', '/admin/drops/1', '/admin/preview/1', '/admin/inventory', '/admin/more', '/admin/export.csv']) check(`${p} needs the password`, (await admin(p)).status === 401)
  for (const p of ['drop/1/save', 'drop/1/publish', 'photo', 'restore']) check(`API ${p} needs the password`, (await api(p, { rev: 1, data: {} })).status === 401)
  check('Backup download needs the password', (await api('backup?table=orders')).status === 401)
  await signIn()
  const x = await fetch(`${BASE}/admin/api/drop/1/publish`, { method: 'POST', headers: { cookie, origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' })
  check('Another website cannot publish for you', x.status === 403)

  // ---------- Orders placed this week (MilkRun) ----------
  const o1 = await order({ qtyFlavor: 3, qtyOg: 3, name: 'Alex Smith', phone: '8165550111', dropId: 1, total: 29 })
  const o2 = await order({ qtyFlavor: 1, dayId: 'wed', stopId: 'text', name: 'Bea Jones', phone: '8165550112' })
  await waitNotify()
  await admin('/admin/order', { id: 1, status: 'confirmed', paid: 'on', note: 'Venmo' })
  const snap = () => JSON.stringify(sql('SELECT id, order_no, flavor_no, flavor_name, bake_day_label, bake_date, stop_where, stop_when, name, phone, qty_flavor, qty_og, rolls, total, price_note, status, paid, admin_note, email_status, sms_status, drop_id, prices FROM orders WHERE id <= 2 ORDER BY id'))
  const before = snap()
  check('Orders saved with the drop and the prices of that day', o1.ok && o2.ok && before.includes('"drop_id": 1'.replace(' ', '')) && before.includes('twelve'), before)

  // ---------- Starting next week ----------
  const fresh = await make(drop()), blank = JSON.parse(row(fresh.id).draft)
  check('New week keeps prices and pickup spots', blank.prices.og.twelve === 48 && blank.days[1].stops[0].where === "Lee's Summit")
  check('New week starts with NO limits, deadlines, flavor or photo', blank.days.every((d) => d.limits.all === null && d.limits.flavor === null && d.limits.og === null && d.cutoff === '') && !blank.name && !blank.photo && !blank.allergensChecked)
  check('New week lands on the next Wednesday and Saturday', blank.days.map((d) => d.date).join() === '2027-01-06,2027-01-09', blank.days.map((d) => d.date).join())

  // ---------- Drafts are private ----------
  const s1 = await api(`drop/${fresh.id}/save`, { rev: fresh.rev, data: fresh.data })
  check('Draft saves', s1.ok && s1.rev === fresh.rev + 1, JSON.stringify(s1))
  const pub = JSON.stringify(await site()) + (await (await fetch(`${BASE}/`)).text())
  check('Draft is invisible to customers', !pub.includes('Lemon') && (await site()).week.flavor.name === 'MilkRun')
  const pv = await text(`/admin/preview/${fresh.id}`)
  check('Preview shows the draft, for you only', pv.includes('Lemon Drop') && pv.includes('"preview":true'))
  const stale = await api(`drop/${fresh.id}/save`, { rev: fresh.rev, data: drop({ name: 'Old tab' }) })
  check('An old tab cannot overwrite newer changes', !stale.ok && /somewhere else/.test(stale.error))

  // ---------- Mistakes are caught ----------
  const bad = async (name, over, re, when = 'now') => { const r = await put({ ...fresh, data: drop(over) }, when); check(`Refuses: ${name}`, !r.ok && re.test(errs(r)), JSON.stringify(r)) }
  await bad('no roll limit', { days: [day('2027-01-09', { limits: { all: null, flavor: null, og: null } })] }, /Limits never carry over/)
  await bad('no photo', { photo: '' }, /photo/)
  await bad('allergens not checked', { allergensChecked: false }, /allergens/)
  await bad('no bake day', { days: [] }, /bake day/)
  await bad('bake day already past', { days: [day('2026-12-01')] }, /over before/)
  await bad('same day twice', { days: [day('2027-01-09'), day('2027-01-09')] }, /twice/)
  await bad('no pickup spot', { days: [day('2027-01-09', { stops: [] })] }, /pickup spot/)
  await bad('deadline after the bake day', { days: [day('2027-01-09', { cutoff: '2027-01-12 09:00' })] }, /deadline/)
  await bad('price typo ($60 single)', { prices: { ...P, flavor: { one: 6, six: 320, twelve: 60 } } }, /typo/)
  await bad('zero price', { prices: { ...P, og: { one: 0, six: 25, twelve: 48 } } }, /whole dollar/)
  await bad('a date MilkRun already has', { days: [day('2027-01-02')] }, /already belongs to MilkRun/)
  await bad('schedule in the past', {}, /already passed/, '2026-12-01 12:00')
  await bad('deadline before the scheduled announcement', { days: [day('2027-01-09', { cutoff: '2027-01-03 09:00' })] }, /before the drop goes out/, '2027-01-04 12:00')
  check('None of those changed the website', (await site()).week.flavor.name === 'MilkRun' && snap() === before)
  const evil = await api(`drop/${fresh.id}/save`, { rev: row(fresh.id).rev, data: drop({ name: '<script>alert(1)</script>', photo: 'https://evil.example/x.jpg', accent: 'red;}' }) })
  const ej = JSON.parse(row(fresh.id).draft)
  check('Code, outside links and odd colors are stripped', evil.ok && !/[<>]/.test(ej.name) && ej.photo === '' && ej.accent === 'charcoal', JSON.stringify(ej))

  // ---------- No duplicate flavors ----------
  const w1 = await put({ ...fresh, data: drop({ name: 'Milk Runs' }) }, '2027-01-04 12:00', false)
  check('Near-match name asks "is this the same roll?"', !w1.ok && w1.warnings?.some((t) => t.includes('MilkRun')), JSON.stringify(w1))
  const clash = await put({ ...fresh, data: drop({ flavorNo: 2, name: 'milk run!' }) }, '2027-01-04 12:00')
  check('Cannot rename one flavor into another', !clash.ok && /already another flavor/.test(errs(clash)))

  // ---------- Schedule: nothing leaks early ----------
  const sch = await put({ ...fresh, data: drop() }, '2027-01-04 12:00')
  check('Scheduled for Monday noon, KC time', sch.ok && row(fresh.id).publish_at === Date.UTC(2027, 0, 4, 18) && /Mon, Jan 4, 12:00/.test(sch.msg), JSON.stringify(sch))
  const s2 = JSON.stringify(await site()) + (await (await fetch(`${BASE}/`)).text())
  check('Scheduled drop and its new flavor stay secret', !s2.includes('Lemon'))
  check('This week still takes orders while next week waits', (await order({ qtyOg: 1 })).ok)
  const un = await say(`/admin/drops/${fresh.id}/unschedule`, {})
  check('Take off the schedule: back to a draft', /draft again/.test(un) && row(fresh.id).live === null && JSON.parse(row(fresh.id).draft).name === 'Lemon Drop')

  // A schedule really does flip by itself, with nobody touching anything
  const soon = kc(1.99), sw = await put({ ...fresh, data: drop() }, soon)
  check('Scheduled for about a minute from now', sw.ok && (await site()).week.flavor.name === 'MilkRun', JSON.stringify(sw))
  const page = await site() // a customer opens the page now and leaves it open
  for (let i = 0; i < 130 && (await avail()).dropId !== fresh.id; i++) await sleep(1000)
  const s3 = await site()
  check('It went out by itself at the right minute', s3.week.flavor.name === 'Lemon Drop' && s3.live && Date.now() >= row(fresh.id).publish_at)

  // ---------- New flavor joins the Cast once ----------
  check('New flavor joined the Cast as No. 13', s3.cast.length === 13 && s3.cast[12].name === 'Lemon Drop' && s3.cast[12].no === 13 && s3.week.flavor.no === 13)
  check('Votes work for the new flavor', (await (await fetch(`${BASE}/api/vote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ voter: 'aaaaaaaaaaaaaaaaaaaa', flavorNo: 13, on: true }) })).json()).ok)

  // ---------- The week changed: old orders and carts ----------
  check('Every MilkRun order is exactly as it was: flavor, price, pickup, status, paid, note, alerts', snap() === before, snap())
  const late = await order({ qtyFlavor: 2, dropId: page.dropId, total: 12 })
  check('Customer with last week\'s page open is told to refresh, nothing sent', !late.ok && late.reason === 'changed', JSON.stringify(late))
  const stops = 'lee-s-summit-9-30-a-m', n1 = await order({ qtyFlavor: 3, qtyOg: 3, dropId: fresh.id, total: 29, dayId: '2027-01-09', stopId: stops, name: 'Cy Lee', phone: '8165550113' })
  check('New orders go to the new week', n1.ok && sql(`SELECT flavor_name, drop_id FROM orders WHERE order_no = '${n1.orderNo}'`)[0].flavor_name === 'Lemon Drop')
  const big = await order({ qtyFlavor: 10, dropId: fresh.id, dayId: '2027-01-09', stopId: stops })
  check('New week has its own fresh count (12 flavor limit, 3 taken)', !big.ok && big.left === 9, JSON.stringify(big))
  const now = await text('/admin'), old = await text('/admin?drop=1')
  check('Orders page shows the new week', now.includes('Cy Lee') && !now.includes('Alex Smith'))
  check('Last week\'s orders are one tap away, with a reminder', old.includes('Alex Smith') && old.includes('3 MilkRun') && /orders?<\/a>|orders? from MilkRun week/.test(now))
  await admin('/admin/order', { id: 2, status: 'completed', paid: 'on', note: '' })
  check('Old orders can still be marked completed and paid', sql('SELECT status, paid FROM orders WHERE id = 2')[0].status === 'completed')
  const hand = await say('/admin/add', { name: 'Dee Fox', phone: '816 555 0114', qtyFlavor: 1, qtyOg: 0, pickup: `1|2027-01-02|${stops}`, code: '', note: '' })
  check('Hand-adding to last week uses last week\'s flavor and count', /Saved as/.test(hand) && sql("SELECT flavor_name FROM orders WHERE phone = '8165550114'")[0].flavor_name === 'MilkRun', hand)

  // ---------- Fixing a live drop ----------
  const live = { ...fresh, data: { ...drop(), flavorNo: 13 } }
  const typo = await put({ ...live, data: { ...live.data, name: 'Lemon Crush', blurb: 'Fixed words.' } }, 'now', false)
  check('Changing a name with orders on it warns first', !typo.ok && typo.warnings?.some((t) => /already say "Lemon Drop"/.test(t)), JSON.stringify(typo))
  const fix = await put({ ...live, data: { ...live.data, name: 'Lemon Crush', blurb: 'Fixed words.' } })
  const s4 = await site()
  check('Fix goes live right away; the new flavor\'s Cast card follows, no second card', fix.ok && s4.week.flavor.name === 'Lemon Crush' && s4.cast.length === 13 && s4.cast[12].name === 'Lemon Crush')
  check('The order keeps the name the customer bought', sql(`SELECT flavor_name FROM orders WHERE order_no = '${n1.orderNo}'`)[0].flavor_name === 'Lemon Drop')
  const pr = { ...P, flavor: { one: 7, six: 36, twelve: 68 } }, pw = await put({ ...live, data: { ...live.data, name: 'Lemon Crush', prices: pr } }, 'now', false)
  check('Price change shows old and new, and asks', !pw.ok && pw.warnings?.some((t) => t.includes('$6/$32/$60') && t.includes('$7/$36/$68')))
  await put({ ...live, data: { ...live.data, name: 'Lemon Crush', prices: pr } })
  const pOld = await order({ qtyFlavor: 1, dropId: fresh.id, total: 6, dayId: '2027-01-09', stopId: stops }), pNew = await order({ qtyFlavor: 1, dropId: fresh.id, total: 7, dayId: '2027-01-09', stopId: stops })
  check('Customer who saw $6 is never charged $7 by surprise', !pOld.ok && pOld.reason === 'changed' && pNew.ok && pNew.total === 7)
  check('Existing order keeps its $29', sql(`SELECT total FROM orders WHERE order_no = '${n1.orderNo}'`)[0].total === 29)
  const mv = await put({ ...live, data: { ...live.data, name: 'Lemon Crush', prices: pr, days: [day('2027-01-06'), day('2027-01-09', { stops: [{ where: 'Downtown KC', when: 'after 11 a.m.' }] })] } }, 'now', false)
  check('Changing a pickup spot with orders on it warns', !mv.ok && mv.warnings?.some((t) => /pickup spot you changed/.test(t)), JSON.stringify(mv))

  // Inventory page edits hold, and an undo doesn't roll them back
  await admin('/admin/day', { drop: fresh.id, day: '2027-01-09', limit: '8', flavorLimit: '', ogLimit: '', cutoff: '' })
  check('Inventory limit works on the live drop', (await order({ qtyOg: 5, dayId: '2027-01-09', stopId: stops })).left === 1)
  const u1 = await say(`/admin/drops/${fresh.id}/undo`, {}), s5 = await site()
  check('Undo brings the old price back', /version before/.test(u1) && s5.week.prices.flavor.one === 6 && s5.week.flavor.name === 'Lemon Crush', u1)
  check('Undo keeps today\'s roll limit, so it can\'t oversell', s5.week.bakeDays[1].limits.all === 8)
  check('Undone changes are kept as a draft', JSON.parse(row(fresh.id).draft).prices.flavor.one === 7)
  await say(`/admin/drops/${fresh.id}/undo`, {})
  const s6 = await site()
  check('Undo again: old name back, on the page and in the Cast', s6.week.flavor.name === 'Lemon Drop' && s6.cast[12].name === 'Lemon Drop')
  await say(`/admin/drops/${fresh.id}/undo`, {})
  const s7 = await site()
  check('Undo the first publish: MilkRun is back, new flavor hidden, orders safe', s7.week.flavor.name === 'MilkRun' && s7.cast.length === 12 && sql(`SELECT COUNT(*) AS n FROM orders WHERE order_no = '${n1.orderNo}'`)[0].n === 1)
  const del = await say(`/admin/drops/${fresh.id}/discard`, {})
  check('A draft with orders on it cannot be deleted', /can't be deleted/.test(del) && !!row(fresh.id), del)
  const again = await put({ ...fresh, data: { ...drop(), flavorNo: 13 } }), s8 = await site()
  check('Publish it again: same No. 13, still no duplicate', again.ok && s8.week.flavor.no === 13 && s8.cast.length === 13)

  const five = { ...P, flavor: P.og }, fw = await put({ ...fresh, data: { ...drop(), flavorNo: 13, prices: five } }, 'now', false)
  check('Flavor at the OG price: the warning says mixed boxes are off', !fw.ok && fw.warnings?.some((t) => t.includes('mixed box price is off') && !t.includes('$54')), JSON.stringify(fw))
  await put({ ...fresh, data: { ...drop(), flavorNo: 13, prices: five } })
  const m42 = await order({ qtyFlavor: 4, qtyOg: 2, dropId: fresh.id, total: 25, dayId: '2027-01-09', stopId: stops })
  check('Flavor at the OG price: 4 + 2 is a $25 half dozen', m42.ok && m42.total === 25 && !m42.priceNote, JSON.stringify(m42))
  sql(`DELETE FROM orders WHERE order_no = '${m42.orderNo}'`)
  const after = await make(drop()), next = JSON.parse(row(after.id).draft).prices
  check('The drop after a one-price week goes back to the usual flavor price', next.flavor.one === 6 && next.flavor.twelve === 60 && next.og.one === 5 && next.mixed.six === 29, JSON.stringify(next))
  sql(`DELETE FROM drops WHERE id = ${after.id}`)
  await put({ ...fresh, data: { ...drop(), flavorNo: 13 } })

  const early = await make(drop({ name: 'Early Bird', days: [day('2027-01-20')] }))
  await put(early, '2027-01-18 12:00'); await put(early, 'now')
  const ue = await say(`/admin/drops/${early.id}/undo`, {})
  check('Sent out too early? Undo puts it back on its schedule', /back on the schedule for Mon, Jan 18/.test(ue) && (await site()).week.flavor.name === 'Lemon Drop', ue)
  await say(`/admin/drops/${early.id}/unschedule`, {}); await say(`/admin/drops/${early.id}/discard`, {})
  check('Deleting an unused draft removes its hidden flavor too', !row(early.id) && sql('SELECT COUNT(*) AS n FROM flavors')[0].n === 13)

  // ---------- Bringing back an old flavor ----------
  const b = await admin('/admin/drops/1/again', {}), bid = Number(b.headers.get('location').split('/').pop()), bd = JSON.parse(row(bid).draft)
  check('Bring back a past drop: flavor filled in, limits blank', bd.name === 'MilkRun' && bd.flavorNo === 10 && bd.days.every((d) => d.limits.all === null))
  const bp = await api(`drop/${bid}/publish`, { rev: row(bid).rev, when: '2027-01-11 12:00', confirm: true, data: { ...bd, allergensChecked: true, days: bd.days.map((d) => ({ ...d, limits: { all: 40, flavor: null, og: null } })) } })
  check('Old flavor keeps its Cast number, no new card', bp.ok && JSON.parse(row(bid).live).flavorNo === 10 && sql('SELECT COUNT(*) AS n FROM flavors')[0].n === 13, JSON.stringify(bp))
  await admin('/admin/hold', { drop: bid, day: bd.days[0].date, kind: 'coworkers', qtyOg: 6, qtyFlavor: 0, label: '' })
  check('Rolls can be set aside for a week that isn\'t out yet', (await text(`/admin/inventory?drop=${bid}`)).includes('Coworkers'))

  // ---------- Photos ----------
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(5000, 7)]).toString('base64')
  const ph = await api('photo', { data: jpg, label: 'Lemon' }), got = await fetch(`${BASE}${ph.path}`)
  check('Photo uploads and comes back byte for byte', ph.ok && got.headers.get('content-type') === 'image/jpeg' && Buffer.from(await got.arrayBuffer()).toString('base64') === jpg)
  check('Things that aren\'t photos are refused', !(await api('photo', { data: Buffer.from('<svg onload=x>').toString('base64') })).ok && !(await api('photo', { data: '/9j/<script>' })).ok)
  check('Oversized photo is refused', !(await api('photo', { data: '/9j/' + 'A'.repeat(1_600_000) })).ok)
  check('Unknown photo is a clean 404', (await fetch(`${BASE}/photos/aaaaaaaaaaaaaaaa`)).status === 404)

  // ---------- Backup and restore ----------
  const { tables } = await api('backup'), bk = {}
  for (const t of tables) { bk[t] = []; for (let after = 0; after != null;) { const d = await api(`backup?table=${t}&after=${after}`); bk[t].push(...d.rows); after = d.next } }
  const total = sql('SELECT COUNT(*) AS n FROM orders')[0].n
  check('Backup holds every order, drop, flavor and photo', bk.orders.length === total && bk.drops.length === 3 && bk.flavors.length === 13 && bk.photos.length === 1)
  const push = async () => { let n = 0; for (const t of tables) for (let i = 0; i < bk[t].length; i += 20) n += (await api('restore', { table: t, rows: bk[t].slice(i, i + 20) })).added; return n }
  const wiped = snap()
  sql("UPDATE orders SET status = 'completed' WHERE id = 1")
  check('Restoring over a healthy site changes nothing', (await push()) === 0 && sql('SELECT status FROM orders WHERE id = 1')[0].status === 'completed')
  check('Restore refuses junk', !(await api('restore', { table: 'sqlite_master', rows: [{}] })).ok && !(await api('restore', { table: 'constructor', rows: [{}] })).ok)
  resetDb(false); await start('mock'); await signIn(); await push()
  const back = await site()
  check('Total loss: a fresh database plus the backup brings it all back', sql('SELECT COUNT(*) AS n FROM orders')[0].n === total && back.week.flavor.name === 'Lemon Drop' && back.cast.length === 13 && (await fetch(`${BASE}${ph.path}`)).ok && snap() === wiped, snap())
  check('Order numbers carry on after a restore, no repeats', Number((await order({ qtyOg: 1, dayId: '2027-01-06', stopId: stops })).orderNo) > total)
  finish()
}
main().catch(crash)
