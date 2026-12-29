import { readFileSync } from 'node:fs'
// Orders, inventory, notifications and security, against the real Worker running locally. No real emails or texts.
// Usage: npm run build && node tests/run.mjs
import { BASE, DAY, STOP, check, sleep, sql, start, order, avail, admin, setDay, signIn, signOut, waitNotify, resetDb, say, finish, crash, key, freshIp, cookie } from './harness.mjs'

async function main() {
  resetDb()
  await start('mock')

  // ---------- Site ----------
  const home = await fetch(`${BASE}/`)
  const html = await home.text()
  check('Home page loads', home.status === 200 && html.includes('<div id="root">'))
  check('SEO title + description + share image present', /<title>Glazed &amp; Confused KC/.test(html) && html.includes('name="description"') && html.includes('og:image'))
  check('Security headers on site', !!home.headers.get('content-security-policy') && home.headers.get('x-content-type-options') === 'nosniff')
  check('Share image + favicon + robots served', (await fetch(`${BASE}/share.jpg`)).ok && (await fetch(`${BASE}/favicon.png`)).ok && (await (await fetch(`${BASE}/robots.txt`)).text()).includes('Disallow: /admin'))
  check('Photos and fonts served as files', (await fetch(`${BASE}/img/milkrun_fr.webp`)).ok && (await fetch(`${BASE}/fonts/shrikhand.woff2`)).ok)
  const gone = await fetch(`${BASE}/assets/App-old.js`)
  check('Missing script file is a real 404 and never cached', gone.status === 404 && gone.headers.get('cache-control') === 'no-store')
  check('Unknown API path gives 404 JSON', (await fetch(`${BASE}/api/nope`)).status === 404)

  // ---------- Availability ----------
  const a0 = await avail()
  check('Availability: live week, both days open', a0.live && a0.dropId === 1 && a0.orderingOpen && a0.days.every((d) => d.available))

  // ---------- Limits belong to one date ----------
  await signIn()
  const over = await order({ qtyOg: 41 })
  check('Limit written for that exact date is enforced (Sat practice limit 40)', !over.ok && over.left === 40, JSON.stringify(over))
  sql("INSERT INTO settings (key, value) VALUES ('day:2026-12-26', '{\"flavorSoldOut\":true}')")
  sql("INSERT INTO orders (idem_key, created_at, week_key, bake_day_id, name, phone, qty_og, rolls, total) VALUES ('oldweek', 1, '2026-12-26', 'sat', 'Old Week', '8165550001', 60, 60, 240)")
  sql("INSERT INTO holds (created_at, week_key, bake_day_id, kind, qty_og) VALUES (1, '2026-12-26', 'sat', 'coworkers', 30)")
  const old = await order({ qtyOg: 41 })
  check("Another Saturday's limit, orders, set-aside rolls and sold-out box have no effect", !old.ok && old.left === 40 && !(await avail()).days[1].flavorSoldOut, JSON.stringify(old))
  await setDay('sat', { limit: '' })
  const nl = await order({ qtyOg: 1 })
  check('A day with NO limit set is closed, never unlimited', !nl.ok && !(await avail()).days[1].available && (await (await admin('/admin/inventory')).text()).includes('Closed until you set a roll limit'), JSON.stringify(nl))
  await setDay('sat', { limit: '', flavorLimit: '5', ogLimit: '5' })
  check('Separate flavor + OG limits are enough to open a day', (await avail()).days[1].available)
  sql("UPDATE orders SET test = 1 WHERE idem_key = 'oldweek'"); sql('DELETE FROM holds')
  // Lift the practice limits so the bulk tests below fit.
  await signIn()
  await setDay('sat', {}); await setDay('wed', {}); signOut()

  // ---------- Pricing (server-side, the number the customer is charged) ----------
  const cases = [[1, 0, 6], [0, 1, 5], [3, 3, 29], [6, 6, 54], [6, 0, 32], [0, 6, 25], [12, 0, 60], [0, 12, 48], [4, 3, 35], [7, 6, 60], [9, 9, 83]]
  for (const [f, o, want] of cases) {
    const r = await order({ qtyFlavor: f, qtyOg: o })
    check(`Price ${f} flavor + ${o} OG = $${want}`, r.ok && r.total === want, JSON.stringify(r))
  }
  const tamper = await order({ qtyFlavor: 3, qtyOg: 3, total: 1 })
  check('A wrong price from the browser is refused, never charged', !tamper.ok && tamper.reason === 'changed', JSON.stringify(tamper))

  // ---------- Order IDs + notifications ----------
  const first = await order({ qtyFlavor: 3, qtyOg: 3, name: 'Jamie Rivera', phone: '816-555-0042' })
  check('Receipt after sending: flavors, day, spot and time', JSON.stringify(first.receipt) === JSON.stringify({ flavorName: 'MilkRun', qtyFlavor: 3, qtyOg: 3, day: 'Sat, Jan 2', stopId: first.receipt?.stopId, where: "Lee's Summit", when: '9:30 a.m.' }), JSON.stringify(first.receipt))
  check('Order number is 4 digits, sequential', /^\d{4}$/.test(first.orderNo), first.orderNo)
  await waitNotify()
  const ev = sql(`SELECT kind, detail FROM events WHERE kind IN ('mock_email','mock_sms') AND detail LIKE '%${first.orderNo}%'`)
  const email = ev.find((e) => e.kind === 'mock_email'), sms = ev.find((e) => e.kind === 'mock_sms')
  check('Email notification produced (test mode, not sent)', !!email)
  check('SMS notification produced (test mode, not sent)', !!sms)
  if (email) {
    const t = JSON.parse(email.detail).text
    for (const part of [`#${first.orderNo}`, 'Jamie Rivera', '(816) 555-0042', '3 x MilkRun', '3 x The OG', 'Total rolls: 6', '$29', 'Sat, Jan 2', "Lee's Summit, 9:30 a.m.", 'Submitted:', 'Awaiting confirmation'])
      check(`Email includes "${part}"`, t.includes(part), t)
  }
  if (sms) {
    const m = JSON.parse(sms.detail)
    console.log('      SMS text:\n' + m.message.split('\n').map((l) => '        ' + l).join('\n'))
    check('SMS has order # and name', m.message.includes(`#${first.orderNo}`) && m.message.includes('Jamie Rivera'))
    check('SMS has no phone number (privacy)', !m.message.includes('555'))
    check('SMS is plain ASCII', /^[\x0A\x20-\x7E]*$/.test(m.message))
    check(`SMS fits in 2 text segments (${m.chars} chars)`, m.chars <= 306)
  }
  const row = sql(`SELECT email_status, sms_status, status FROM orders WHERE order_no = '${first.orderNo}'`)[0]
  check('Order record saved as pending, both notifications sent', row.status === 'pending' && row.email_status === 'sent' && row.sms_status === 'sent', JSON.stringify(row))

  // ---------- Duplicates ----------
  const k = key(), ip = freshIp()
  const d1 = await order({ qtyOg: 2, idemKey: k, phone: '8165550500' }, { ip })
  const d2 = await order({ qtyOg: 2, idemKey: k, phone: '8165550500' }, { ip })
  check('A repeat shows the receipt of the order that was saved', JSON.stringify(d2.receipt) === JSON.stringify(d1.receipt) && !!d2.receipt)
  check('Double tap (same form) returns same order, not a new one', d2.ok && d2.duplicate && d2.orderNo === d1.orderNo)
  const d3 = await order({ qtyOg: 2, phone: '8165550500' })
  check('Same phone + day + rolls within 15 min is treated as a repeat', d3.ok && d3.duplicate && d3.orderNo === d1.orderNo)
  await waitNotify()
  const dupNotes = sql(`SELECT COUNT(*) AS c FROM events WHERE kind = 'mock_sms' AND detail LIKE '%"order":"${d1.orderNo}"%'`)[0].c
  check('Repeat submits send only ONE text', dupNotes === 1, String(dupNotes))
  const d4 = await order({ qtyOg: 3, phone: '8165550500' })
  check('Same phone, different rolls = new order', d4.ok && !d4.duplicate && d4.orderNo !== d1.orderNo)

  // ---------- Validation ----------
  const v = async (name, body, test, opts) => { const r = await order(body, opts); check(name, test(r), JSON.stringify(r)) }
  await v('Rejects zero rolls', { qtyFlavor: 0, qtyOg: 0 }, (r) => !r.ok && r.status === 400)
  await v('Rejects more than 48 of one roll', { qtyFlavor: 49 }, (r) => !r.ok)
  await v('Rejects negative quantity', { qtyFlavor: -1, qtyOg: 2 }, (r) => !r.ok)
  await v('Rejects fractional quantity', { qtyFlavor: 1.5 }, (r) => !r.ok)
  await v('Rejects missing name', { qtyOg: 1, name: ' ' }, (r) => !r.ok && r.field === 'name')
  await v('Rejects HTML in name', { qtyOg: 1, name: '<script>x</script>' }, (r) => !r.ok && r.field === 'name')
  await v('Rejects 9-digit phone', { qtyOg: 1, phone: '816555012' }, (r) => !r.ok && r.field === 'phone')
  await v('Rejects fake 555-0000-style area code (011)', { qtyOg: 1, phone: '0115550123' }, (r) => !r.ok && r.field === 'phone')
  await v('Accepts +1 (816) 555-0199 format', { qtyOg: 1, phone: '+1 (816) 555-0199' }, (r) => r.ok)
  await v('Rejects unknown bake day', { qtyOg: 1, dayId: 'fri' }, (r) => !r.ok && r.field === 'day')
  await v('Rejects Saturday with no pickup spot', { qtyOg: 1, stopId: '' }, (r) => !r.ok && r.field === 'stop')
  await v('Rejects a Wednesday stop on Saturday', { qtyOg: 1, stopId: 'text' }, (r) => !r.ok && r.reason === 'changed')
  await v('Wednesday works with its text-only stop', { qtyOg: 1, dayId: 'wed', stopId: '' }, (r) => r.ok)
  await v('Spam trap: hidden field filled is rejected', { qtyOg: 1, company: 'Acme SEO' }, (r) => !r.ok)
  await v('Spam trap: form sent in under 2.5 seconds is rejected', { qtyOg: 1, startedAt: Date.now() }, (r) => !r.ok)
  await v('Rejects orders posted from another website', { qtyOg: 1 }, (r) => !r.ok && r.status === 403, { headers: { origin: 'https://evil.example' } })
  const bad = await fetch(`${BASE}/api/order`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' })
  check('Broken request gives a clear error, not a crash', bad.status === 400 && (await bad.json()).error)
  // rate limit
  const rip = freshIp(); let last
  for (let i = 0; i < 6; i++) last = await order({ qtyOg: 1 + i }, { ip: rip })
  check('Rate limit: 6th order from one connection in 10 min is blocked', last.status === 429, JSON.stringify(last))

  // ---------- Admin login ----------
  const noAuth = await admin('/admin')
  check('Admin page requires a password', noAuth.status === 401 && (await noAuth.text()).includes('Sign in'))
  const csvNoAuth = await admin('/admin/export.csv')
  check('Customer CSV is not reachable without login', csvNoAuth.status === 401)
  check('Admin page is no-index', noAuth.headers.get('x-robots-tag')?.includes('noindex'))
  const wrong = await admin('/admin/login', { password: 'nope' })
  check('Wrong password refused', wrong.status === 401)
  const good = await signIn()
  check('Right password signs in with a secure cookie', good.status === 303 && /HttpOnly/.test(good.headers.get('set-cookie')) && /SameSite=Lax/.test(good.headers.get('set-cookie')))
  const forged = await fetch(`${BASE}/admin`, { headers: { cookie: `gc_admin=${Date.now() + 9e6}.deadbeef` } })
  check('Forged cookie refused', forged.status === 401)
  const dash = await admin('/admin')
  const dh = await dash.text()
  check('Dashboard shows orders grouped by day with totals', dash.status === 200 && dh.includes('Jamie Rivera') && dh.includes('rolls to bake') && dh.includes(`#${first.orderNo}`))
  const xsrf = await fetch(`${BASE}/admin/ordering`, { method: 'POST', headers: { cookie, origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' }, body: 'open=0' })
  check('Admin changes from another website are blocked', xsrf.status === 403)

  // ---------- Status + payment ----------
  const id = sql(`SELECT id FROM orders WHERE order_no = '${first.orderNo}'`)[0].id
  await admin('/admin/order', { id, status: 'confirmed', paid: 'on', note: 'Venmo' })
  const r2 = sql(`SELECT status, paid, admin_note FROM orders WHERE id = ${id}`)[0]
  check('Mark order confirmed + paid + note', r2.status === 'confirmed' && r2.paid === 1 && r2.admin_note === 'Venmo')
  const badStatus = await admin('/admin/order', { id, status: 'shipped' })
  check('Unknown status refused', badStatus.status === 400)

  // ---------- CSV ----------
  await order({ qtyOg: 1, name: '=HYPERLINK("x")' })
  const csv = await (await admin('/admin/export.csv')).text()
  check('CSV export has orders', csv.split('\n').length > 5 && csv.includes('Jamie Rivera'))
  check('CSV blocks spreadsheet formula tricks', csv.includes(`"'=HYPERLINK`))

  // ---------- Inventory: limits ----------
  const satUsed = sql("SELECT COALESCE(SUM(rolls),0) AS r FROM orders WHERE bake_day_id='2027-01-02' AND status!='canceled' AND test=0")[0].r
  await setDay('sat', { limit: String(satUsed + 8) })
  let a = await avail()
  check('Low stock shows "only N left" at 6 or fewer (8 left: hidden)', a.days.find((d) => d.id === 'sat').left === null)
  check('The form still knows the biggest order that fits (8)', a.days.find((d) => d.id === 'sat').most.all === 8, JSON.stringify(a.days))
  const l1 = await order({ qtyOg: 4 })
  a = await avail()
  check('After 4 more: "Only 4 left" shown', l1.ok && a.days.find((d) => d.id === 'sat').left === 4, JSON.stringify(a.days))
  const l2 = await order({ qtyOg: 5 })
  check('Order bigger than what is left is refused with the count', !l2.ok && l2.status === 409 && l2.left === 4 && /Only 4/.test(l2.error), JSON.stringify(l2))
  const l3 = await order({ qtyOg: 4 })
  a = await avail()
  check('Exactly filling the limit works, day then shows sold out', l3.ok && !a.days.find((d) => d.id === 'sat').available && a.days.find((d) => d.id === 'sat').reason === 'sold_out')
  const l4 = await order({ qtyOg: 1 })
  check('Sold-out day refuses orders', !l4.ok && l4.reason === 'sold_out')
  check('Other day still open', a.days.find((d) => d.id === 'wed').available)
  const l3id = sql(`SELECT id FROM orders WHERE order_no='${l3.orderNo}'`)[0].id
  await admin('/admin/order', { id: l3id, status: 'canceled' })
  a = await avail()
  check('Canceling an order puts its rolls back', a.days.find((d) => d.id === 'sat').available && a.days.find((d) => d.id === 'sat').left === 4)

  // ---------- Inventory: race (many people at once) ----------
  const satNow = sql("SELECT COALESCE(SUM(rolls),0) AS r FROM orders WHERE bake_day_id='2027-01-02' AND status!='canceled' AND test=0")[0].r
  await setDay('sat', { limit: String(satNow + 10) })
  const burst = await Promise.all(Array.from({ length: 8 }, () => order({ qtyOg: 3 })))
  const okCount = burst.filter((b) => b.ok).length
  const satAfter = sql("SELECT COALESCE(SUM(rolls),0) AS r FROM orders WHERE bake_day_id='2027-01-02' AND status!='canceled' AND test=0")[0].r
  check(`8 people order 3 rolls at once with 10 left: only 3 succeed, never oversold (${okCount} ok)`, okCount === 3 && satAfter <= satNow + 10, `${okCount} ok, ${satAfter - satNow} rolls`)

  // ---------- Inventory: per-roll sold out + flavor limit ----------
  await setDay('sat', { flavorSoldOut: 'on' })
  const f1 = await order({ qtyFlavor: 1 })
  const f2 = await order({ qtyOg: 2, qtyFlavor: 0 })
  check('Flavor marked sold out: flavor refused, OG still sells', !f1.ok && f1.reason === 'flavor_sold_out' && f2.ok, JSON.stringify([f1, f2]))
  a = await avail()
  check('Availability shows flavor sold out', a.days.find((d) => d.id === 'sat').flavorSoldOut === true)
  const satFlavor = sql("SELECT COALESCE(SUM(qty_flavor),0) AS r FROM orders WHERE bake_day_id='2027-01-02' AND status!='canceled' AND test=0")[0].r
  await setDay('sat', { flavorLimit: String(satFlavor + 2) })
  const f3 = await order({ qtyFlavor: 3 })
  check('Flavor-only limit enforced ("Only 2 MilkRun left")', !f3.ok && f3.reason === 'flavor_limit' && /Only 2/.test(f3.error), JSON.stringify(f3))
  await setDay('sat', {})

  // ---------- Separate OG limit ----------
  const sums = (d) => sql(`SELECT COALESCE(SUM(qty_flavor),0) AS f, COALESCE(SUM(qty_og),0) AS o, COALESCE(SUM(rolls),0) AS r FROM orders WHERE bake_day_id='${DAY[d]}' AND status!='canceled' AND test=0`)[0]
  const day = async (d) => (await avail()).days.find((x) => x.id === d)
  let u = sums('sat')
  await setDay('sat', { ogLimit: String(u.o + 3), flavorLimit: String(u.f + 5) })
  const o1 = await order({ qtyOg: 4 })
  check('OG has its own limit ("Only 3 of The OG left")', !o1.ok && o1.reason === 'og_limit' && o1.left === 3, JSON.stringify(o1))
  check('Page is told how many OG and flavor are left, separately', (await day('sat')).ogLeft === 3 && (await day('sat')).flavorLeft === 5)
  await order({ qtyOg: 3 })
  const o2 = await order({ qtyFlavor: 2 })
  check('OG sold out by its own limit, flavor still sells', (await day('sat')).ogSoldOut && (await day('sat')).available && o2.ok)
  u = sums('sat')
  await setDay('sat', { flavorLimit: String(u.f + 4) })
  const fb = await Promise.all(Array.from({ length: 6 }, () => order({ qtyFlavor: 2 })))
  check('6 people order 2 flavor at once with 4 left: only 2 succeed', fb.filter((x) => x.ok).length === 2 && sums('sat').f === u.f + 4, JSON.stringify(fb.map((x) => x.ok)))
  const sameP = await Promise.all(Array.from({ length: 4 }, () => order({ qtyOg: 7, phone: '8165557777' })))
  check('Same order sent 4 times at the same instant (different tabs) is saved once', new Set(sameP.map((x) => x.orderNo)).size === 1 && sql("SELECT COUNT(*) AS c FROM orders WHERE phone='8165557777'")[0].c === 1, JSON.stringify(sameP))
  await setDay('sat', {})

  // ---------- Rolls set aside by hand ----------
  u = sums('sat')
  await setDay('sat', { limit: String(u.r + 20), ogLimit: String(u.o + 12) })
  await say('/admin/hold', { drop: 1, day: DAY.sat, kind: 'coworkers', qtyFlavor: '2', qtyOg: '4', label: 'Friday crew' })
  await say('/admin/hold', { drop: 1, day: DAY.sat, kind: 'business', qtyFlavor: '0', qtyOg: '3', label: 'Tire shop' })
  await say('/admin/hold', { drop: 1, day: DAY.sat, kind: 'walkup', qtyFlavor: '5', qtyOg: '2' })
  const h1 = await day('sat')
  check('16 of 20 rolls set aside: website shows only 4 left, 3 of them OG', h1.left === 4 && h1.ogLeft === 3, JSON.stringify(h1))
  const h2 = await order({ qtyFlavor: 5 })
  check('Website cannot sell rolls that were set aside', !h2.ok && h2.left === 4, JSON.stringify(h2))
  const hr = await Promise.all(Array.from({ length: 5 }, () => order({ qtyFlavor: 2 })))
  check('Rush against set-aside rolls: only 2 of 5 orders fit, never oversold', hr.filter((x) => x.ok).length === 2 && sums('sat').r === u.r + 4)
  check('Day shows sold out while rolls are set aside', (await day('sat')).reason === 'sold_out')
  const hpage = await (await admin('/admin/inventory')).text()
  check('Admin lists each set-aside group', ['Coworkers, Friday crew', 'Business, Tire shop', 'Walk-ups'].every((t) => hpage.includes(t)))
  const wid = sql("SELECT id FROM holds WHERE kind='walkup'")[0].id
  await say('/admin/release', { id: wid })
  check('Releasing the walk-up rolls puts 7 back on sale', (await day('sat')).available && (await order({ qtyFlavor: 7 })).ok && !(await day('sat')).available)
  check('Released rows are kept as history, not deleted', sql(`SELECT released_at FROM holds WHERE id=${wid}`)[0].released_at > 0)
  await say('/admin/hold', { drop: 1, day: DAY.sat, kind: 'other', qtyOg: '6' })
  check('Setting aside more than is left warns "over your limit"', (await (await admin('/admin/inventory')).text()).includes('over your total limit'))
  check('Setting aside zero rolls does nothing', /Nothing set aside/.test(await say('/admin/hold', { drop: 1, day: DAY.sat, kind: 'other' })))

  // ---------- Orders added by hand + backup emails ----------
  const hand = { name: 'Pat Jones', phone: '816 555 3434', qtyFlavor: '0', qtyOg: '6', pickup: `1|${DAY.sat}|${STOP.ls}`, code: '', note: '' }
  check('Hand-added order cannot go past the limit either', /NOT saved.*fit/.test(await say('/admin/add', hand)))
  sql('UPDATE holds SET released_at = 1 WHERE released_at IS NULL'); await setDay('sat', {})
  const m1 = await say('/admin/add', { ...hand, code: 'ab12cd34' })
  check('Backup email order is added through the same limits and price', /Saved as #\d{4}: 6 rolls, \$25/.test(m1), m1)
  check('Same backup code typed twice is not counted twice', /Already saved/.test(await say('/admin/add', { ...hand, qtyOg: '5', code: 'AB12CD34' })))
  check('Same order typed again without the code is caught too', /Already saved/.test(await say('/admin/add', hand)))
  const lost = await order({ qtyOg: 8, idemKey: 'deadbeef-1111-2222-3333-444444444444' })
  check('Server saved it but the customer never got the answer: backup code finds the real order', new RegExp(`Already saved as #${lost.orderNo}`).test(await say('/admin/add', { ...hand, name: 'Lost Reply', phone: '8165553435', qtyOg: '8', code: 'deadbeef' })))
  const mrow = sql("SELECT source, email_status, sms_status FROM orders WHERE phone='8165553434'")
  check('Hand-added order is marked and sends no alert', mrow.length === 1 && mrow[0].source === 'backup' && mrow[0].email_status === 'none' && mrow[0].sms_status === 'none', JSON.stringify(mrow))
  check('Hand-add needs a real phone', /NOT saved/.test(await say('/admin/add', { ...hand, phone: '12' })))
  const noauth = await fetch(`${BASE}/admin/add`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(hand).toString() })
  const noauth2 = await fetch(`${BASE}/admin/hold`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `drop=1&day=${DAY.sat}&kind=other&qtyOg=5` })
  check('Set-aside and hand-add need the admin password', noauth.status === 401 && noauth2.status === 401)

  // ---------- Special instructions ----------
  const noted = await order({ qtyFlavor: 1, name: 'Nora Note', note: '  Icing on the <b>side</b>\nplease  ' })
  const nr = sql(`SELECT id, customer_note FROM orders WHERE order_no = '${noted.orderNo}'`)[0]
  check('Special instructions are saved, cleaned up', noted.ok && nr.customer_note === 'Icing on the b side /b please', JSON.stringify(nr))
  check('Special instructions show on the order and in the CSV', (await (await admin('/admin')).text()).includes('Icing on the b side') && (await (await admin('/admin/export.csv')).text()).includes('Icing on the b side'))
  await waitNotify()
  const nmail = sql(`SELECT kind, detail FROM events WHERE detail LIKE '%${noted.orderNo}%' AND kind IN ('mock_email', 'mock_sms')`)
  check('Alert email has the instructions, alert text says there is a note', nmail.some((e) => e.kind === 'mock_email' && e.detail.includes('Icing on the b side')) && nmail.some((e) => e.kind === 'mock_sms' && e.detail.includes('HAS A NOTE')), JSON.stringify(nmail))
  const longNote = await order({ qtyFlavor: 1, note: 'x'.repeat(900) })
  check('A very long note is cut at 200, and the order still goes through', longNote.ok && sql(`SELECT LENGTH(customer_note) AS n FROM orders WHERE order_no = '${longNote.orderNo}'`)[0].n === 200)

  // ---------- One-tap buttons ----------
  const tap = async (f) => { const l = (await admin('/admin/order', f)).headers.get('location'); return { undo: /undo=([\d.a-z]+)/.exec(l)?.[1], msg: decodeURIComponent(l) } }
  const st = () => sql(`SELECT status, paid, admin_note FROM orders WHERE id = ${nr.id}`)[0]
  await admin('/admin/order', { id: nr.id, note: 'Bring a bag' })
  const t1 = await tap({ id: nr.id, paid: '1' }), t2 = await tap({ id: nr.id, status: 'confirmed' }), s1 = st()
  check('Each button changes only its own thing: paid, then confirmed, note kept', s1.status === 'confirmed' && s1.paid === 1 && s1.admin_note === 'Bring a bag', JSON.stringify(s1))
  check('Every tap offers an undo to exactly what it was', t1.undo === `${nr.id}.pending.0.0` && t2.undo === `${nr.id}.pending.1.0`, JSON.stringify([t1, t2]))
  const upage = await (await admin(`/admin?flash=x&undo=${t2.undo}`)).text()
  check('Undo button is on the page', upage.includes('>Undo</button>'))
  const before = sums('sat').r
  await tap({ id: nr.id, status: 'canceled' })
  check('Cancel puts the roll back on sale', sums('sat').r === before - 1)
  await tap({ id: nr.id, status: 'confirmed', paid: '1', undone: '1' })
  check('Undo brings the order back', st().status === 'confirmed' && sums('sat').r === before)

  await tap({ id: nr.id, status: 'confirmed', paid: '0' })
  const both = await tap({ id: nr.id, status: 'completed', paid: '1' })
  check('Paid + picked up is one tap, and one Undo takes both back', st().status === 'completed' && st().paid === 1 && /paid and picked up/.test(both.msg) && both.undo === `${nr.id}.confirmed.0.0`, JSON.stringify(both))
  await tap({ id: nr.id, status: 'confirmed', paid: '1', undone: '1' })

  check('Order numbers start at 0010', sql('SELECT order_no FROM orders WHERE order_no IS NOT NULL AND id = (SELECT MIN(id) FROM orders WHERE order_no IS NOT NULL AND id > 0)')[0].order_no >= '0010')
  check('The order page says nothing about icing', !/icing on the side|extra icing/i.test(readFileSync(new URL('../site/src/App.tsx', import.meta.url), 'utf8')))

  // ---------- Extra icing ($1) and cancel ----------
  const owed = () => sql(`SELECT total, extra_icing FROM orders WHERE id = ${nr.id}`)[0], o0 = owed().total
  const x1 = await tap({ id: nr.id, extra: '1' })
  check('Extra icing adds $1 to what they owe, and says to collect it if already paid', owed().total === o0 + 1 && owed().extra_icing === 1 && /collect the \$1/.test(x1.msg), x1.msg)
  await tap({ id: nr.id, extra: '1' })
  check('The same extra icing tap sent twice adds $1 once', owed().total === o0 + 1)
  check('Extra icing is in the confirm text and the CSV', (await (await admin('/admin')).text()).includes('+ extra icing, $7') && (await (await admin('/admin/export.csv')).text()).includes('extra_icing'))
  await tap({ id: nr.id, status: 'confirmed', paid: '1', extra: '0', undone: '1' })
  check('Undo takes the $1 back off', x1.undo === `${nr.id}.confirmed.1.0` && owed().total === o0 && owed().extra_icing === 0, x1.undo)
  check('Silly extra icing number refused', /NOT saved/.test((await tap({ id: nr.id, extra: '99' })).msg) && owed().total === o0)
  // By the roll: one tap can cover the whole order, and never more rolls than they bought.
  await order({ qtyFlavor: 2, qtyOg: 10, name: 'Icing Fan', phone: '8165550188' })
  const fan = sql("SELECT id, total FROM orders WHERE name = 'Icing Fan'")[0], fanNow = () => sql(`SELECT total, extra_icing FROM orders WHERE id = ${fan.id}`)[0]
  check('Dashboard offers extra icing on every roll in one tap', (await (await admin('/admin')).text()).includes('>All 12</button>'))
  await tap({ id: fan.id, extra: '12' })
  check('Extra icing on all 12 rolls adds $12, and the text says so', fanNow().total === fan.total + 12 && (await (await admin('/admin')).text()).includes('+ extra icing on all 12 rolls'))
  const x5 = await tap({ id: fan.id, extra: '5' })
  check('Undo works with two-digit icing counts', x5.undo === `${fan.id}.pending.0.12` && (await (await admin(`/admin?flash=x&undo=${x5.undo}`)).text()).includes('>Undo</button>'))
  check('More icing than rolls is refused', /NOT saved/.test((await tap({ id: fan.id, extra: '13' })).msg) && fanNow().extra_icing === 5)
  await tap({ id: fan.id, status: 'canceled' })
  const cpage = await (await admin('/admin')).text()
  check('Cancel asks first, and has a cancel text ready with the refund if paid', cpage.includes(`Are you sure you want to cancel #${noted.orderNo}?`) && /is canceled, and I(&#39;|&#x27;|')ll get your \$6 back/.test(cpage))

  // ---------- Texts, refunds and what's still owed ----------
  await order({ qtyOg: 2, name: 'Robin Vale', phone: '8165550171' })
  const rv = () => sql("SELECT id, status, paid, told, paid_amount, total, extra_icing FROM orders WHERE name = 'Robin Vale'")[0], rid = rv().id
  const cardOf = async (id) => ((await (await admin('/admin')).text()).split(`id="o${id}"`)[1] ?? '').split('</article>')[0]
  const undoOf = (u) => { const [id, status, paid, extra, told, amount] = u.split('.'); return { id, status, paid, extra, ...(told ? { told, amount } : {}), undone: '1' } }
  await tap({ id: rid, status: 'confirmed' })
  let rc = await cardOf(rid)
  check('Confirmed but not texted: tagged, with Open Google Voice and I sent the text on the card', rc.includes('Not texted') && /o-acts"><button[^>]*data-open-voice[^>]*>Open Google Voice<\/button><form[^>]*>.*?I sent the text<\/button>/s.test(rc), rc.slice(0, 600))
  const ts = await tap({ id: rid, told: 'confirmed' }); rc = await cardOf(rid)
  check('Text sent clears the tag, then paying is next', rv().told === 'confirmed' && !rc.includes('Not texted') && /o-acts"><form[^>]*>.*?Paid \+ picked up<\/button>/s.test(rc) && rc.includes('Owes $10'))
  await tap(undoOf(ts.undo))
  check('Undo of Text sent brings the reminder back', rv().told === null && (await cardOf(rid)).includes('Not texted'), ts.undo)
  await tap({ id: rid, told: 'confirmed' }); await tap({ id: rid, paid: '1' }); await tap({ id: rid, extra: '2' })
  check('Icing added after they paid shows only the difference', (await cardOf(rid)).includes('Owes $2') && (await cardOf(rid)).includes('Got the other $2') && rv().total === 12)
  const st2 = await tap({ id: rid, paid: '1' })
  check('Collecting the difference settles it, and Undo brings it back', rv().paid_amount === 12 && !(await cardOf(rid)).includes('Owes') && (await tap(undoOf(st2.undo))) && rv().paid_amount === 10, st2.undo)
  await tap({ id: rid, paid: '1' })
  const cx = await tap({ id: rid, status: 'canceled' }); rc = await cardOf(rid)
  check('Canceling a paid order stays on the list until they are texted and refunded', rc.includes('Not texted') && rc.includes('Refund $12'))
  await tap(undoOf(cx.undo))
  check('Undo a cancel before texting: nothing left to tell them', !(await cardOf(rid)).includes('Not texted'))
  await tap({ id: rid, status: 'canceled' }); await tap({ id: rid, told: 'canceled' })
  check('After the text, the refund is the next button', /o-acts"><form[^>]*>.*?I refunded \$12<\/button>/s.test(await cardOf(rid)))
  await tap({ id: rid, paid: '0' })
  check('Refunded: the order leaves the list', (await cardOf(rid)) === '' && rv().paid === 0)
  await tap({ id: rid, status: 'confirmed', paid: '0', extra: '2', undone: '1' })
  check('Back on after they were told it was canceled: they need a new text', (await cardOf(rid)).includes('Not texted'))
  await tap({ id: rid, told: 'confirmed' })
  const pu = await tap({ id: rid, status: 'completed', paid: '1' })
  check('Picked up orders move to their own folded list', /Picked up: \d+ order/.test((await (await admin('/admin')).text())) && /#stop-/.test(pu.msg), pu.msg)
  await tap({ id: rid, status: 'canceled', paid: '0' }); await tap({ id: rid, told: 'canceled' })

  // ---------- Walk-up sales ----------
  sql('UPDATE holds SET released_at = 1 WHERE released_at IS NULL'); await setDay('sat', {})
  await say('/admin/hold', { drop: 1, day: DAY.sat, kind: 'walkup', qtyFlavor: '2', qtyOg: '3' })
  await say('/admin/hold', { drop: 1, day: DAY.sat, kind: 'walkup', qtyFlavor: '4', qtyOg: '0' })
  const held = () => sql('SELECT SUM(qty_flavor) AS f, SUM(qty_og) AS o FROM holds WHERE released_at IS NULL')[0], w0 = sums('sat').r
  const walk = (f) => ({ pickup: `1|${DAY.sat}|${STOP.dt}`, key: crypto.randomUUID(), how: 'cash', ...f })
  const wk = walk({ qtyFlavor: '3', qtyOg: '3' }), w1 = await admin('/admin/walkup', wk), wl = decodeURIComponent(w1.headers.get('location'))
  const wr = sql("SELECT * FROM orders WHERE source = 'walkup'")[0]
  check('Walk-up sale is saved as paid and picked up at the mixed box price', wr.status === 'completed' && wr.paid === 1 && wr.total === 29 && wr.admin_note === 'Cash' && /Sold 6 for \$29, cash/.test(wl), wl)
  check('It comes out of the set-aside walk-up rolls, not twice', held().f === 3 && held().o === 0 && sums('sat').r === w0 + 6, JSON.stringify(held()))
  check('The same tap sent twice saves one sale', /Already saved/.test(await say('/admin/walkup', wk)) && held().f === 3 && sums('sat').r === w0 + 6)
  await say('/admin/walkup', walk({ qtyFlavor: '3', qtyOg: '3', how: 'app' }))
  check('Two identical sales in a row both count, extras come out of regular stock', sql("SELECT COUNT(*) AS c FROM orders WHERE source = 'walkup'")[0].c === 2 && held().f === 0 && held().o === 0)
  await tap({ id: wr.id, status: 'canceled', paid: '1', undone: '1' }); await tap({ id: wr.id, status: 'canceled' })
  check('Undoing a walk-up sale puts its set-aside rolls back, once', held().f === 3 && held().o === 3, JSON.stringify(held()))
  await setDay('sat', { limit: '1' })
  check('A walk-up over the limit is still recorded, with a warning', /Sold 1.*HEADS UP/.test(await say('/admin/walkup', walk({ qtyOg: '1' }))))
  const stock = async () => JSON.parse((await (await admin('/admin')).text()).match(/data-stock="([^"]+)"/)[1].replace(/&quot;/g, '"'))[DAY.sat], u1 = sums('sat')
  const bk = await say('/admin/baked', { drop: 1, day: DAY.sat, flavorLimit: String(u1.f + 9), ogLimit: String(u1.o + 7) }), s2 = await stock()
  const inHold = sql(`SELECT COALESCE(SUM(qty_flavor),0) AS f, COALESCE(SUM(qty_og),0) AS o FROM holds WHERE bake_day_id = '${DAY.sat}' AND released_at IS NULL AND kind != 'walkup'`)[0]
  check('Baked counts give rolls free for each flavor: baked, minus orders and other set-asides', s2.flavor === Math.max(0, 9 - inHold.f) && s2.og === Math.max(0, 7 - inHold.o), JSON.stringify({ bk, s2, inHold }))
  check('Baked fewer than already ordered: saved, with a warning', u1.o === 0 || /HEADS UP.*short/.test(await say('/admin/baked', { drop: 1, day: DAY.sat, flavorLimit: '99', ogLimit: String(u1.o - 1) })))
  check('Baked counts need both flavors', /NOT saved/.test(await say('/admin/baked', { drop: 1, day: DAY.sat, flavorLimit: '9', ogLimit: '' })))
  check('Empty walk-up sale is refused', /NOT saved/.test(await say('/admin/walkup', walk({}))))
  check('Walk-up sales show in their own group, and no alerts go out', (await (await admin('/admin')).text()).includes('Walk-up sales:') && sql("SELECT COUNT(*) AS c FROM orders WHERE source = 'walkup' AND (email_status != 'none' OR sms_status != 'none')")[0].c === 0)
  sql("DELETE FROM orders WHERE source = 'walkup'"); sql('UPDATE holds SET released_at = 1 WHERE released_at IS NULL'); await setDay('sat', {})

  // ---------- Close a day / deadline / master switch ----------
  await setDay('wed', { open: false })
  const c1 = await order({ qtyOg: 1, dayId: 'wed' })
  check('Closed day refuses orders', !c1.ok && c1.reason === 'closed')
  await setDay('wed', { cutoff: '2026-01-01T12:00' })
  const c2 = await order({ qtyOg: 1, dayId: 'wed' })
  check('Past order deadline refuses orders', !c2.ok && c2.reason === 'cutoff')
  await setDay('wed', { cutoff: '' })
  check('No deadline typed in: orders close at 8 PM the night before', /Orders closed? Tue, Dec 29, 8:00\sPM/.test(await (await admin('/admin/inventory')).text()))
  await setDay('wed', { cutoff: '2026-12-29T20:00' })
  check('Saving limits with the usual 8 PM keeps it automatic, so it follows the bake day', JSON.parse(sql('SELECT live FROM drops WHERE id = 1')[0].live).days.find((x) => x.date === DAY.wed).cutoff === '')
  await setDay('wed', { cutoff: '2099-01-01T12:00' })
  const c3 = await order({ qtyOg: 1, dayId: 'wed', stopId: 'text' })
  check('Future deadline still accepts orders', c3.ok)
  await setDay('wed', {})
  await admin('/admin/ordering', { open: '0' })
  a = await avail()
  const c4 = await order({ qtyOg: 1 })
  check('Master switch OFF: availability closed and orders refused', !a.orderingOpen && !c4.ok && c4.reason === 'closed')
  await admin('/admin/ordering', { open: '1' })
  check('Master switch back ON', (await avail()).orderingOpen)

  // ---------- Votes ----------
  const voteOk = await fetch(`${BASE}/api/vote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ voter: 'voter-aaaaaaaaaaaaaaaa', flavorNo: 3, on: true }) })
  await fetch(`${BASE}/api/vote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ voter: 'voter-aaaaaaaaaaaaaaaa', flavorNo: 3, on: true }) })
  const voteBad = await fetch(`${BASE}/api/vote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ voter: 'voter-aaaaaaaaaaaaaaaa', flavorNo: 999, on: true }) })
  const vc = sql('SELECT COUNT(*) AS c FROM votes WHERE flavor_no = 3')[0].c
  check('Vote counts once per browser per flavor', voteOk.ok && vc === 1)
  check('Vote for a flavor that does not exist is refused', voteBad.status === 400)
  check('Vote tally visible in admin', (await (await admin('/admin/more')).text()).includes('Jam Session') || (await (await admin('/admin/more')).text()).includes('Upper Crust'))

  // ---------- Notification failures + recovery ----------
  await start('mock-fail-sms')
  const fs1 = await order({ qtyOg: 2, name: 'Fail Sms' })
  await waitNotify()
  let fr = sql(`SELECT id, email_status, sms_status, sms_error FROM orders WHERE order_no='${fs1.orderNo}'`)[0]
  check('Text fails: order still saved and customer still sees success', fs1.ok)
  check('Text fails: email still goes out (independent)', fr.email_status === 'sent' && fr.sms_status === 'failed', JSON.stringify(fr))
  await start('mock-fail-email')
  const fe1 = await order({ qtyOg: 3, name: 'Fail Email' })
  await waitNotify()
  const fer = sql(`SELECT email_status, sms_status FROM orders WHERE order_no='${fe1.orderNo}'`)[0]
  check('Email fails: text still goes out (independent)', fe1.ok && fer.sms_status === 'sent' && fer.email_status === 'failed', JSON.stringify(fer))
  await start('mock-fail-both')
  const fb1 = await order({ qtyOg: 4, name: 'Fail Both' })
  await waitNotify()
  check('Both fail: order still saved for the admin list', fb1.ok && sql(`SELECT COUNT(*) AS c FROM orders WHERE order_no='${fb1.orderNo}'`)[0].c === 1)
  await signIn()
  check('Admin shows a warning for failed notifications', (await (await admin('/admin')).text()).includes("Alerts that didn't reach you"))
  // recovery: service back, retry timer runs
  await start('mock')
  sql(`UPDATE orders SET created_at = created_at - 120000 WHERE order_no IN ('${fs1.orderNo}','${fe1.orderNo}','${fb1.orderNo}')`)
  await fetch(`${BASE}/cdn-cgi/handler/scheduled`)
  await sleep(1500)
  const rec = sql(`SELECT order_no, email_status, sms_status FROM orders WHERE order_no IN ('${fs1.orderNo}','${fe1.orderNo}','${fb1.orderNo}')`)
  check('Retry timer resends what failed once service is back', rec.every((r) => r.email_status === 'sent' && r.sms_status === 'sent'), JSON.stringify(rec))
  const smsCount = sql(`SELECT COUNT(*) AS c FROM events WHERE kind='mock_email' AND detail LIKE '%"order":"${fs1.orderNo}"%'`)[0].c
  check('Retry did not re-send the email that already went out', smsCount === 1, String(smsCount))
  await fetch(`${BASE}/cdn-cgi/handler/scheduled`); await sleep(1000)
  const again = sql(`SELECT COUNT(*) AS c FROM events WHERE kind='mock_sms' AND detail LIKE '%"order":"${fb1.orderNo}"%'`)[0].c
  check('Running the retry again sends nothing new', again === 1, String(again))
  // give-up after 4 attempts, then manual resend
  await start('mock-fail-sms')
  const g = await order({ qtyOg: 5, name: 'Give Up' })
  await waitNotify()
  for (let i = 0; i < 5; i++) { sql(`UPDATE orders SET created_at = created_at - 120000 WHERE order_no='${g.orderNo}'`); await fetch(`${BASE}/cdn-cgi/handler/scheduled`); await sleep(700) }
  const gr = sql(`SELECT id, sms_status, sms_attempts FROM orders WHERE order_no='${g.orderNo}'`)[0]
  check('Stops retrying after 4 tries (no endless texts)', gr.sms_status === 'failed' && gr.sms_attempts === 4, JSON.stringify(gr))
  await start('mock')
  await signIn()
  await admin('/admin/resend', { id: gr.id, ch: 'sms' })
  const smsFor = (no) => sql(`SELECT COUNT(*) AS c FROM events WHERE kind='mock_sms' AND detail LIKE '%"order":"${no}"%'`)[0].c
  check('Resend then leaves exactly one text', smsFor(g.orderNo) === 1)
  const again2 = await admin('/admin/resend', { id: gr.id, ch: 'sms' })
  check('Pressing Resend again after it went out sends nothing', smsFor(g.orderNo) === 1 && /already%20went%20out/.test(again2.headers.get('location')))
  sql(`UPDATE orders SET sms_status='failed', sms_error='Textbelt: Out of quota', week_key='2026-12-14' WHERE id=${gr.id}`)
  const ap = await (await admin('/admin')).text()
  check('Failed alert from an OLDER week still shows, with the reason and a Resend button', ap.includes(`#${g.orderNo} Give Up`) && ap.includes('Out of quota') && ap.includes('Resend text'))
  await Promise.all([1, 2, 3].map(() => admin('/admin/resend', { id: gr.id, ch: 'sms' })))
  check('Triple-tapping Resend sends one text, not three', smsFor(g.orderNo) === 2)
  check('Fixed alerts leave the list', !(await (await admin('/admin')).text()).includes("Alerts that didn't reach you"))
  sql(`UPDATE orders SET email_status='pending', created_at = created_at - 700000 WHERE id=${gr.id}`)
  check('An alert stuck for 10+ minutes shows too', (await (await admin('/admin')).text()).includes('Email stuck'))
  check('Admin "Resend text" button works', sql(`SELECT sms_status FROM orders WHERE id=${gr.id}`)[0].sms_status === 'sent')

  // ---------- Admin brute force ----------
  signOut()
  let lastLogin
  for (let i = 0; i < 6; i++) lastLogin = await admin('/admin/login', { password: `guess${i}` })
  check('Admin login locks for 15 min after 5 wrong tries', lastLogin.status === 429)

  // ---------- Real-site safety (same code, run as production with an empty database; notifications still faked) ----------
  sql("DELETE FROM settings WHERE key = 'ordering_open'")
  await start('mock', ['--var', 'ENVIRONMENT:production'])
  const pa = await avail(), po = await order({ qtyOg: 1 })
  check('Real site starts with ordering OFF, even with a drop on the page', pa.live && !pa.orderingOpen && !po.ok, JSON.stringify([pa, po]))
  await start('mock')

  // ---------- No secrets in the public site ----------
  const js = await (await fetch(`${BASE}${html.match(/src="(\/assets\/[^"]+\.js)"/)[1]}`)).text()
  check('Public JavaScript has no admin password or session secret', !js.includes('local-test-password') && !js.includes('local-session-secret'))

  finish()
}
main().catch(crash)
