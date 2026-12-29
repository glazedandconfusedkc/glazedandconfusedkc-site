// The private dashboard: Orders, Inventory, Weekly drop, Backup. Every page and API here needs the admin password.
import type { Env } from './env'
import { PALETTE, BASE_ALLERGENS, EXTRA_ALLERGENS, dayLabel, closesAt, deadlineOf } from '../shared/week'
import { kcFormat, kcDate, kcLocal, kcToUtc } from '../shared/time'
import { EXTRA_ICING, bestPrice, formatPhone } from '../shared/pricing'
import { esc, json, hmac, safeEqual, ipHash, logEvent, isProd, sameOrigin } from './util'
import { statesFor, saveSwitches, setOrderingOpen, activeHolds, type States } from './availability'
import { resend, needsAttention } from './notify'
import { addOrderByHand, addWalkup, changeOrder } from './orders'
import { tally } from './votes'
import { savePhoto } from './photos'
import { homePage } from './page'
import { backupRows, restoreRows } from './backup'
import * as D from './drops'
import { vapid, validSub, addDevice, removeDevice, pushAll, SERVICE_WORKER } from './push'

const COOKIE = 'gc_admin'
const SESSION_HOURS = 12
const HOLD_KINDS: Record<string, string> = { coworkers: 'Coworkers', business: 'Business', walkup: 'Walk-ups', other: 'Other' }
const STATUSES = ['pending', 'confirmed', 'completed', 'canceled'] as const

const html = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow',
      'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'", ...headers,
    },
  })

// ---------- Sign in ----------
async function sessionCookie(env: Env) {
  const exp = Date.now() + SESSION_HOURS * 3600 * 1000
  const sig = await hmac(env.SESSION_SECRET!, `admin.${exp}`)
  return `${COOKIE}=${exp}.${sig}; Path=/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_HOURS * 3600}`
}
async function isAuthed(req: Request, env: Env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return false
  const c = (req.headers.get('cookie') ?? '').split(/;\s*/).find((x) => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  if (!c) return false
  const [exp, sig] = c.split('.')
  if (!exp || !sig || !(Number(exp) >= Date.now())) return false
  return safeEqual(sig, await hmac(env.SESSION_SECRET, `admin.${exp}`))
}

const shell = (title: string, inner: string, script = 'admin.js') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title><link rel="icon" href="/favicon.png"><link rel="manifest" href="/admin-assets/app.webmanifest"><link rel="apple-touch-icon" href="/admin-assets/icon-192.png"><meta name="theme-color" content="#2a1209"><link rel="stylesheet" href="/admin-assets/admin.css"></head><body>${inner}<script src="/admin-assets/${script}" type="module"></script></body></html>`

type Tab = 'orders' | 'inventory' | 'drops' | 'more'
const page = (env: Env, tab: Tab, title: string, inner: string, flash = '', script?: string, undo = '') => {
  const t = (id: Tab, href: string, label: string) => `<a href="${href}"${id === tab ? ' aria-current="page"' : ''}>${label}</a>`
  const bad = /^NOT |^Nothing |CLOSED|failed again|HEADS UP/.test(flash)
  return html(shell(`${title} | G&C KC`, `<header class="top"><b>Glazed &amp; Confused <i>KC</i></b>${isProd(env) ? '' : '<span class="testing">Test site</span>'}</header>
<nav class="tabs" aria-label="Dashboard">${t('orders', '/admin', 'Orders')}${t('inventory', '/admin/inventory', 'Inventory')}${t('drops', '/admin/drops', 'Weekly drop')}${t('more', '/admin/more', 'Backup')}</nav>
<main>${flash ? `<div class="flash${bad ? ' bad' : ''}" role="status"><span>${esc(flash)}</span>${undo}</div>` : ''}${inner}</main>`, script).replace('/app.webmanifest', isProd(env) ? '/app.webmanifest' : '/app-test.webmanifest'))
}

function loginPage(msg = '') {
  return shell('G&C KC: sign in', `<main class="login"><div class="card"><h1>Glazed &amp; Confused KC</h1><p class="muted">Orders and weekly drops. For Carlos only.</p>
${msg ? `<p class="flash bad" role="alert">${esc(msg)}</p>` : ''}
<form method="post" action="/admin/login"><input type="hidden" name="username" value="carlos" autocomplete="username"><label class="field">Password<input type="password" name="password" autocomplete="current-password" required></label>
<button type="submit" class="big">Sign in</button></form></div></main>`)
}
async function login(req: Request, env: Env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return html(loginPage('The admin password has not been set up yet.'), 503)
  const ip = await ipHash(req, env)
  const fails = await env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'admin_login_failed' AND detail = ? AND at > ?").bind(ip, Date.now() - 15 * 60 * 1000).first<{ n: number }>()
  if ((fails?.n ?? 0) >= 5) return html(loginPage('Too many tries. Wait 15 minutes and try again.'), 429)
  const form = await req.formData()
  if (!safeEqual(String(form.get('password') ?? ''), env.ADMIN_PASSWORD)) {
    await logEvent(env, 'admin_login_failed', ip)
    return html(loginPage('Wrong password.'), 401)
  }
  await logEvent(env, 'admin_login', ip)
  return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': await sessionCookie(env) } })
}

// ---------- Shared bits ----------
type Row = {
  id: number; order_no: string; created_at: number; bake_date: string; bake_day_label: string; stop_where: string; stop_when: string
  name: string; phone: string; qty_flavor: number; qty_og: number; rolls: number; total: number; price_note: string | null
  status: string; paid: number; admin_note: string | null; email_status: string; sms_status: string; test: number; flavor_name: string; source: string; drop_id: number | null
  customer_note: string | null; extra_icing: number; told: string | null; paid_amount: number | null; stop_id: string
}
const items = (o: { qty_flavor: number; qty_og: number; flavor_name: string }) => [o.qty_flavor ? `${o.qty_flavor} ${o.flavor_name}` : '', o.qty_og ? `${o.qty_og} OG` : ''].filter(Boolean).join(' + ')

/** They still need a text about where the order stands now. */
const untold = (r: Row) => r.source !== 'walkup' && (r.status === 'confirmed' || r.status === 'canceled') && r.told !== r.status
/** Still to collect. Below zero: he owes them. */
const owed = (r: Row) => (r.paid ? r.total - (r.paid_amount ?? r.total) : r.total)
const refund = (r: Row) => (r.status === 'canceled' && r.paid && r.source !== 'walkup' ? r.paid_amount ?? r.total : 0)

/** Which week is on screen: ?drop=ID, or what's on the website now, or the latest one that went out. */
async function pick(env: Env, url: URL) {
  const now = Date.now(), rows = await D.listDrops(env), cur = await D.currentDrop(env, now)
  const published = rows.filter((r) => r.live)
  const asked = published.find((r) => r.id === Number(url.searchParams.get('drop')))
  const row = asked ?? published.find((r) => r.id === cur?.id) ?? published[0]
  return { now, rows, cur, published, shown: row ? D.asCurrent(row) : null, next: [...published].reverse().find((r) => r.publish_at! > now) }
}
type Picked = Awaited<ReturnType<typeof pick>>
const weekName = (c: D.Current) => `${c.week.flavor.name}, ${c.week.bakeDays.map((d) => d.label.replace(/^\w+, /, '')).join(' + ')}`

/** Orders only says whether ordering is on; the switch sits in Inventory, away from a stray thumb. */
function statusCard(p: Picked, st: States, back: string, switchHere = true) {
  const { cur, next, now } = p, up = !!cur && now <= kcToUtc(cur.week.ends)
  const on = up ? `<b>${esc(cur.week.flavor.name)}</b> is on the website until ${esc(kcFormat(kcToUtc(cur.week.ends)))}.` : 'No drop is on the website right now. Customers see "next drop lands soon".'
  return `<div class="card now ${st.orderingOpen ? 'on' : 'off'}"><div><b class="now-h">${st.orderingOpen ? 'Taking orders' : up ? 'Ordering is OFF' : 'Not taking orders'}</b><p>${on}${next ? ` Next up: <b>${esc(D.liveOf(next)!.name)}</b>, ${esc(kcFormat(next.publish_at!))}.` : ''}</p></div>
${switchHere ? `<form method="post" action="/admin/ordering"><input type="hidden" name="back" value="${back}"><input type="hidden" name="open" value="${st.masterOn ? '0' : '1'}"><button type="submit" class="${st.masterOn ? 'alt' : 'go'}">${st.masterOn ? 'Turn ordering off' : 'Turn ordering on'}</button></form>` : '<a href="/admin/inventory">Change</a>'}</div>`
}
const weekPicker = (p: Picked, path: string) => p.published.length < 2 ? '' : `<form method="get" action="${path}" class="picker"><label>Week <select name="drop" data-go>${p.published.map((r) => { const c = D.asCurrent(r); return `<option value="${r.id}"${r.id === p.shown?.id ? ' selected' : ''}>${esc(weekName(c))}${r.publish_at! > p.now ? ' (scheduled)' : r.id === p.cur?.id ? ' (now)' : ''}</option>` }).join('')}</select></label><noscript><button>Show</button></noscript></form>`

async function alertCard(env: Env) {
  const alerts = await needsAttention(env)
  return alerts.length ? `<div class="card alert"><h2>Alerts that didn't reach you (${alerts.length})</h2>
<p>These orders ARE saved. Only the email or text to you had a problem. Each one retries by itself up to 4 times.</p>
${alerts.map((a) => `<div class="alert-row"><b>#${esc(a.order_no)} ${esc(a.name)}</b> <a href="sms:+1${esc(a.phone)}">${esc(formatPhone(a.phone))}</a> <span class="muted">${esc(a.bake_day_label)}</span>
${(['email', 'sms'] as const).filter((ch) => a[`${ch}_bad`]).map((ch) => `<div class="alert-ch"><span class="pill failed">${ch === 'sms' ? 'Text' : 'Email'} ${a[`${ch}_status`] === 'failed' ? 'failed' : 'stuck'}</span> <span class="muted">${esc(a[`${ch}_error`] ?? 'No answer yet')} (${a[`${ch}_attempts`]} tries)</span>
<form method="post" action="/admin/resend"><input type="hidden" name="id" value="${a.id}"><button class="alt" name="ch" value="${ch}">Resend ${ch === 'sms' ? 'text' : 'email'}</button></form></div>`).join('')}</div>`).join('')}</div>` : ''
}

/** The script shows it: on Orders only until this phone has alerts on, on Backup always. */
const pushCard = (manage: boolean) => `<div class="card" data-push="${manage ? 'manage' : 'offer'}"${manage ? '' : ' hidden'}><h2>Order alerts on this phone</h2><p data-push-msg role="status">${manage ? 'Checking this phone.' : 'Get a buzz when a new order comes in.'}</p>
<p><button type="button" class="go" data-push-on hidden>Turn on order alerts</button> <button type="button" class="alt" data-push-test hidden>Send a test alert</button> <button type="button" class="alt" data-push-off hidden>Turn off</button></p></div>`

// ---------- Orders ----------
async function ordersPage(env: Env, url: URL, flash: string) {
  const p = await pick(env, url), { shown } = p
  const st = await statesFor(env, p.cur), back = `/admin${shown && shown.id !== p.cur?.id ? `?drop=${shown.id}` : ''}`
  const all = shown ? (await env.DB.prepare(`SELECT * FROM orders WHERE drop_id = ? ORDER BY week_key, stop_when, created_at`).bind(shown.id).all<Row>()).results ?? [] : []
  const showCanceled = url.searchParams.get('all') === '1', loose = (r: Row) => untold(r) || refund(r) > 0, rows = all.filter((r) => showCanceled || r.status !== 'canceled' || loose(r)), canceled = all.filter((r) => r.status === 'canceled' && !loose(r)).length
  const open = (await env.DB.prepare("SELECT drop_id AS id, COUNT(*) AS n FROM orders WHERE status IN ('pending', 'confirmed') AND drop_id != ? GROUP BY drop_id").bind(shown?.id ?? 0).all<{ id: number; n: number }>()).results ?? []
  const sst = shown?.id === p.cur?.id ? st : await statesFor(env, shown)

  // Free to sell in person: the limit, minus every order and set-aside roll, except the ones set aside for walk-ups.
  const kept = (await activeHolds(env, sst.days.map((d) => d.day.date))).filter((h) => h.kind === 'walkup')
  const free = Object.fromEntries(sst.days.map((d) => {
    const mine = kept.filter((h) => h.bake_day_id === d.day.date), f = mine.reduce((x, h) => x + h.qty_flavor, 0), o = mine.reduce((x, h) => x + h.qty_og, 0)
    const left = (limit: number | null, used: number, held: number) => (limit == null ? null : Math.max(0, limit - used + held))
    const all = left(d.limit, d.used.rolls, f + o), cap = (n: number | null) => (n == null || all == null ? n : Math.min(n, all))
    return [d.day.id, { all, flavor: cap(left(d.flavorLimit, d.used.flavor, f)), og: cap(left(d.ogLimit, d.used.og, o)) }]
  }))
  const bake = shown ? sst.days.map((d) => `<div class="card bake"><b>${esc(d.day.label)}</b><div class="bake-n">${d.used.rolls}</div><p>rolls to bake</p>
<p class="split"><span>${esc(shown.week.flavor.name)} <b>${d.used.flavor}</b></span><span>The OG <b>${d.used.og}</b></span></p>${d.held.rolls ? `<p class="muted">Includes ${d.held.rolls} set aside.</p>` : ''}${d.remaining != null ? `<p class="muted">${d.remaining} of ${d.limit} left to sell.</p>` : ''}</div>`).join('') : ''

  // Grouped by what each customer actually picked, so changing the week never moves an old order.
  const groups = new Map<string, Row[]>()
  for (const r of rows) { const k = `${r.bake_date}|${r.stop_where}|${r.stop_when}`; groups.set(k, [...(groups.get(k) ?? []), r]) }
  const card = (r: Row) => orderCard(r, back, env.NOTIFY_MODE === 'live', url.searchParams.get('more') === String(r.id))
  const list = [...groups.values()].map((g) => {
    const walks = g.filter((r) => r.source === 'walkup'), sold = walks.filter((r) => r.status !== 'canceled'), named = g.filter((r) => r.source !== 'walkup')
    const done = named.filter((r) => r.status === 'completed' && !owed(r)), todo = named.filter((r) => !done.includes(r))
    const sum = (list: Row[], f: (r: Row) => number) => list.reduce((x, r) => x + f(r), 0)
    const waiting = named.filter((r) => r.status === 'pending'), sure = g.filter((r) => r.status === 'confirmed' || r.status === 'completed'), out = named.filter((r) => r.status === 'confirmed')
    const inHand = sum(sure.concat(waiting), (r) => (r.paid ? r.paid_amount ?? r.total : 0)), due = sum(sure, owed)
    return `<section class="stop" id="stop-${esc(g[0].bake_date)}-${esc(g[0].stop_id)}"><h3>${esc(g[0].bake_day_label)}, ${esc(g[0].stop_where)}<span>${esc(g[0].stop_when)}</span></h3>
<p class="s-sum"><span><b>${sum(out, (r) => r.rolls)}</b> rolls to hand over</span><span><b>$${inHand}</b> collected</span><span${due > 0 ? ' class="due"' : ''}><b>$${Math.max(0, due)}</b> still owed</span></p>${waiting.length ? `<p class="muted">Plus ${waiting.length} order${waiting.length === 1 ? '' : 's'} waiting for your yes ($${sum(waiting, owed)}).</p>` : ''}
${todo.map(card).join('')}${done.length ? `<details class="walks"><summary>Picked up: ${done.length} order${done.length === 1 ? '' : 's'}, ${sum(done, (r) => r.rolls)} rolls</summary>${done.map(card).join('')}</details>` : ''}${walks.length ? `<details class="walks"><summary>Walk-up sales: ${sum(sold, (r) => r.rolls)} rolls, $${sum(sold, (r) => r.total)} (${sold.length} sale${sold.length === 1 ? '' : 's'})</summary>${walks.map(card).join('')}</details>` : ''}</section>`
  }).join('')

  const add = shown ? `<details class="card"><summary>Add an order by hand</summary><p class="muted">For someone who texted you, or a backup email. It has to fit your limits, and repeats aren't counted twice.</p>
<form method="post" action="/admin/add" class="grid"><input type="hidden" name="back" value="${back}"><label class="field">Name<input name="name" maxlength="60" required></label><label class="field">Phone<input name="phone" type="tel" required></label>
<label class="field">${esc(shown.week.flavor.name)}<input type="number" inputmode="numeric" name="qtyFlavor" min="0" max="48" placeholder="0"></label><label class="field">The OG<input type="number" inputmode="numeric" name="qtyOg" min="0" max="48" placeholder="0"></label>
<label class="field wide">Pickup<select name="pickup">${shown.week.bakeDays.flatMap((d) => d.stops.map((x) => `<option value="${shown.id}|${esc(d.id)}|${esc(x.id)}">${esc(d.label)}, ${esc(x.where)} ${esc(x.when)}</option>`)).join('')}</select></label>
<label class="field">Backup code<input name="code" maxlength="8" placeholder="only from a backup email"></label><label class="field">Note<input name="note" maxlength="200" placeholder="optional"></label><button type="submit">Add order</button></form></details>` : ''

  // Undo puts back exactly what was there before the last tap.
  const u = /^(\d+)\.(pending|confirmed|completed|canceled)\.([01])\.(\d{1,2})(?:\.(none|confirmed|canceled)\.(x|\d{1,4}))?$/.exec(url.searchParams.get('undo') ?? '')
  const undo = u ? tap(Number(u[1]), back, { status: u[2], paid: u[3], extra: u[4], ...(u[5] ? { told: u[5], amount: u[6] } : {}), undone: 1 }, 'Undo', 'small') : ''

  return page(env, 'orders', 'Orders', `${pushCard(false)}${shown && !(shown.publishAt > p.now) ? walkupCard(shown, back, url.searchParams.get('walk') === '1', free) : ''}${await alertCard(env)}${statusCard(p, st, back, false)}${weekPicker(p, '/admin')}
${open.map((o) => { const r = p.published.find((x) => x.id === o.id); return r ? `<p class="note"><a href="/admin?drop=${o.id}">${o.n} order${o.n === 1 ? '' : 's'} from ${esc(D.liveOf(r)!.name)} week</a> not marked completed yet.</p>` : '' }).join('')}
${bake ? `<h2>What to bake</h2><div class="bakes">${bake}</div>` : ''}
<h2>Orders <span class="count">${all.filter((r) => r.status !== 'canceled').length}</span></h2>${list || `<p class="card muted">${shown ? 'No orders for this week yet.' : 'Orders show up here after your first drop goes out. Start one under Weekly drop.'}</p>`}
${add}<p class="links">${canceled ? `<a href="/admin?drop=${shown?.id}&all=${showCanceled ? 0 : 1}">${showCanceled ? 'Hide' : 'Show'} ${canceled} canceled</a>` : ''}</p>`, flash, undefined, undo)
}

/** One-tap button: saves on its own, no separate Save. */
const tap = (id: number, back: string, fields: Record<string, string | number>, label: string, cls: string, attrs = '') =>
  `<form method="post" action="/admin/order"${attrs}><input type="hidden" name="id" value="${id}"><input type="hidden" name="back" value="${back}">${Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${k}" value="${v}">`).join('')}<button type="submit" class="${cls}">${label}</button></form>`

function orderCard(r: Row, back: string, live: boolean, opened: boolean) {
  // The test site only pretends to send, so never say "sent" there.
  const word = (s: string) => (s === 'sent' && !live ? 'practice' : s)
  const first = r.name.split(' ')[0], spot = r.stop_where === 'Pickup spot by text' ? `Pickup is ${r.bake_day_label}. I'll text you the spot and time.` : `Pickup is ${r.bake_day_label}, ${r.stop_where} ${r.stop_when}.`
  const iced = !r.extra_icing ? '' : r.rolls === 1 ? ' + extra icing' : r.extra_icing === r.rolls ? ` + extra icing on all ${r.rolls} rolls` : ` + extra icing on ${r.extra_icing} roll${r.extra_icing === 1 ? '' : 's'}`
  const msg = `Hi ${first}! It's Carlos with Glazed & Confused. Your order #${r.order_no} is confirmed: ${items(r)}${iced}, $${r.total}. ${spot} Thank you!`.replace('..', '.')
  const voice = (text: string, told: string) => `data-id="${r.id}" data-back="${back}" data-told="${told}" data-voice="${esc(r.phone)}" data-who="${esc(`${r.name}, #${r.order_no}`)}" data-text="${esc(text)}"`
  const bye = `Hi ${first}, it's Carlos with Glazed & Confused. Your order #${r.order_no} (${items(r)}, ${r.bake_day_label}) is canceled${r.paid ? `, and I'll get your $${r.total} back to you` : ''}. Hope to catch you on the next bake!`
  const go = (status: string, label: string, cls: string, attrs = '') => tap(r.id, back, { status }, label, cls, attrs)
  // Cancel asks first. An open order also gets a text; a picked-up one is just a fix to the books.
  const sure = `<details class="sure"><summary class="btn alt">Cancel</summary><div><b>Are you sure you want to cancel #${esc(r.order_no)}?</b>${go('canceled', 'Yes, I\'m sure', 'danger', r.status !== 'completed' ? ` ${voice(bye, 'canceled')}` : '')}<button type="button" class="alt" data-keep>Keep it</button></div></details>`
  const walkup = r.source === 'walkup', due = owed(r), back$ = refund(r), text = untold(r)
  const pay = (label: string, cls: string, paid = 1) => tap(r.id, back, { paid }, label, cls)
  // Paid once, then the total changed: the button names the difference.
  const settle = !r.paid ? 'Mark paid' : due > 0 ? `Got the other $${due}` : `Gave back $${-due}`
  const handoff = tap(r.id, back, { status: 'completed', paid: 1 }, 'Paid + picked up', text ? 'alt' : 'go')
  // Only the next step shows on the card. Everything else waits behind More. People pay ahead or at the handoff, so an unpaid order offers both.
  const next = r.status === 'pending' ? go('confirmed', 'Confirm + text', 'go', ` ${voice(msg, 'confirmed')}`)
    // The text box can get lost (phone switched apps, page reloaded), so the way back into Google Voice stays on the card.
    : text ? `<button type="button" class="go" data-open-voice ${r.status === 'canceled' ? voice(bye, 'canceled') : voice(msg, 'confirmed')}>Open Google Voice</button>` + tap(r.id, back, { told: r.status }, 'I sent the text', 'alt')
    : back$ ? pay(`I refunded $${back$}`, 'go', 0)
    : r.status === 'canceled' ? ''
    : r.status === 'confirmed' && !r.paid ? handoff + pay(settle, 'alt')
    : due ? pay(settle, 'go')
    : r.status === 'confirmed' ? go('completed', 'Picked up', 'go') : ''
  const open = !walkup && (r.status === 'pending' || r.status === 'confirmed')
  // $1 a roll: one at a time, or every roll in one tap.
  const icing = open ? `<div class="o-icing"><b>Extra icing, $${EXTRA_ICING} a roll: ${r.extra_icing} of ${r.rolls}</b>${r.extra_icing ? tap(r.id, back, { extra: r.extra_icing - 1 }, '&minus; 1', 'alt') : ''}${r.extra_icing < r.rolls ? tap(r.id, back, { extra: r.extra_icing + 1 }, '+ 1', 'alt') : ''}${r.rolls > 1 && r.extra_icing < r.rolls ? tap(r.id, back, { extra: r.rolls }, `All ${r.rolls}`, 'alt') : ''}</div>` : ''
  const other = [
    !r.phone || text ? '' : r.status === 'pending' ? `<button type="button" class="alt" data-copy="${esc(r.phone)}">Copy number</button>` : `<button type="button" class="alt" data-open-voice ${r.status === 'canceled' ? voice(bye, 'canceled') : voice(msg, 'confirmed')}>Text again</button>`,
    r.status === 'confirmed' && !r.paid && text ? handoff : '',
    r.status === 'pending' && !r.paid || r.status === 'confirmed' && !r.paid && text ? pay('Mark paid', 'alt') : '',
    r.status === 'confirmed' && !r.paid ? go('completed', 'Picked up, not paid', 'alt') : '',
    r.status !== 'canceled' && r.paid ? pay('Not paid', 'alt', 0) : '',
    r.status === 'completed' && !walkup ? go('confirmed', 'Not picked up yet', 'alt') : '',
    r.status === 'canceled' ? go(walkup ? 'completed' : 'pending', 'Put it back on', 'alt') : walkup ? go('canceled', 'Remove this sale', 'alt') : sure,
  ].join('')
  const note = `<form method="post" action="/admin/order" class="o-note" data-autosave><input type="hidden" name="id" value="${r.id}"><input type="hidden" name="back" value="${back}"><input name="note" value="${esc(r.admin_note ?? '')}" placeholder="Your own note (saves by itself)" maxlength="200" aria-label="Your note for #${esc(r.order_no)}"><span class="muted" role="status"></span><noscript><button type="submit">Save note</button></noscript></form>`
  const how = ({ manual: 'Added by hand', backup: 'From a backup email', walkup: 'Walk-up' } as Record<string, string>)[r.source] ?? 'Ordered'
  const more = `<details class="o-more"${opened ? ' open' : ''}><summary class="btn alt">More</summary><div class="o-other">${other}</div>${icing}${r.admin_note ? '' : note}
<p class="muted">${r.phone ? `${esc(formatPhone(r.phone))}. ` : ''}${how} ${esc(kcFormat(r.created_at))}.${r.source === 'web' ? ` Your alerts: email ${esc(word(r.email_status))}, text ${esc(word(r.sms_status))}.` : ''}</p></details>`
  const state = { pending: 'Pending', confirmed: 'Confirmed', completed: r.source === 'walkup' ? 'Sold' : 'Picked up', canceled: 'Canceled' }[r.status] ?? r.status
  const tag = (t: string, cls: string) => ` <span class="pill ${cls}">${t}</span>`
  const tags = (text ? tag('Not texted', 'failed') : '') + (back$ ? tag(`Refund $${back$}`, 'failed') : r.status === 'canceled' ? '' : r.paid ? (due > 0 ? tag(`Owes $${due}`, 'failed') : due < 0 ? tag(`Give back $${-due}`, 'failed') : tag('Paid', 'sent')) : r.status === 'pending' ? '' : tag(`Owes $${due}`, 'failed'))
  return `<article class="order s-${esc(r.status)}${text || back$ ? ' loose' : ''}" id="o${r.id}"><div class="o-top"><div><b class="o-name">${esc(r.name)}</b> <span class="muted">#${esc(r.order_no)}</span> <span class="pill st-${esc(r.status)}">${esc(state)}</span>${tags}</div><b class="o-sum">$${r.total}</b></div>
<p class="o-items">${esc(items(r))}<span class="muted"> (${r.rolls} roll${r.rolls === 1 ? '' : 's'}${r.price_note ? `. ${esc(r.price_note)}` : ''})</span>${r.extra_icing ? ` + extra icing on ${r.extra_icing} <span class="muted">($${r.extra_icing * EXTRA_ICING})</span>` : ''}</p>
${r.customer_note ? `<p class="o-ask"><b>Special instructions:</b> ${esc(r.customer_note)}</p>` : ''}${r.admin_note ? note : ''}
<div class="o-acts">${next}${more}</div></article>`
}

/** Walk-up sale, first thing on the page: rolls, where, how they paid. No name or number. */
function walkupCard(c: D.Current, back: string, open: boolean, free: Record<string, { all: number | null; flavor: number | null; og: number | null }>) {
  const fl = c.week.flavor.name, days = c.week.bakeDays, today = kcDate(Date.now()), max = 24
  const next = days.filter((d) => d.date >= today)
  const day = next.find((d) => d.date === today) ?? next.find((d) => !d.preorderOnly) ?? next[0] ?? days[days.length - 1]
  // Every total worked out here with the website's own price rules, so the button always matches what gets saved.
  const prices = Array.from({ length: max + 1 }, (_, f) => Array.from({ length: max + 1 }, (_, o) => bestPrice(f, o, c.week.prices).total))
  const step = (name: string, label: string) => `<div class="w-row"><b>${esc(label)}<small data-free="${name === 'qtyOg' ? 'og' : 'flavor'}"></small></b><button type="button" class="alt" data-step="-1" aria-label="One less ${esc(label)}">&minus;</button><input type="number" inputmode="numeric" name="${name}" min="0" max="${max}" value="0" aria-label="${esc(label)}"><button type="button" class="alt" data-step="1" aria-label="One more ${esc(label)}">+</button></div>`
  // What he really baked, per flavor. Without it the count per flavor can't be worked out, so it opens by itself.
  const baked = days.map((d) => {
    const { flavor: f, og: o } = d.limits, known = f != null && o != null, box = (n: string, l: string, v: number | null) => `<label class="field">${esc(l)}<input type="number" inputmode="numeric" name="${n}" min="0" max="500" value="${v ?? ''}" required></label>`
    return `<details class="w-baked" data-day="${esc(d.id)}"${known ? '' : ' open'}${d === day ? '' : ' hidden'}><summary>${known ? `Baked for ${esc(d.label)}: ${f} ${esc(fl)}, ${o} OG. Change` : `How many are you baking for ${esc(d.label)}?`}</summary><form method="post" action="/admin/baked"><input type="hidden" name="drop" value="${c.id}"><input type="hidden" name="day" value="${esc(d.date)}"><input type="hidden" name="back" value="${back}">${box('flavorLimit', fl, f)}${box('ogLimit', 'The OG', o)}<button type="submit">Save</button></form><p class="muted">Then this shows what's free of each one. The website sells up to these numbers too.</p></details>`
  }).join('')
  return `<details class="card walk"${open ? ' open' : ''}><summary>+ Walk-up sale</summary>${baked}<form method="post" action="/admin/walkup" data-prices="${esc(JSON.stringify(prices))}" data-stock="${esc(JSON.stringify(free))}"><input type="hidden" name="back" value="${back}"><input type="hidden" name="key" value="${crypto.randomUUID()}">
${step('qtyFlavor', fl)}${step('qtyOg', 'The OG')}
<div class="w-spots" role="radiogroup" aria-label="Where are you selling?">${days.flatMap((d) => d.stops.map((s, i) => `<label><input type="radio" name="pickup" value="${c.id}|${esc(d.id)}|${esc(s.id)}"${d === day && i === 0 ? ' checked' : ''}><span>${esc(d.label)}<small>${esc(s.where)} ${esc(s.when)}</small></span></label>`)).join('')}</div>
<p class="w-free" aria-live="polite"></p><p class="w-total" aria-live="polite"></p><div class="w-pay"><button type="submit" name="how" value="cash" class="go">Sold, cash</button><button type="submit" name="how" value="app" class="go">Sold, app</button></div>
<p class="muted">Saves as paid and picked up. Comes out of the rolls you set aside for walk-ups first.</p></form></details>`
}

// ---------- Inventory ----------
async function inventoryPage(env: Env, url: URL, flash: string) {
  const p = await pick(env, url), { shown } = p
  const back = `/admin/inventory${shown && shown.id !== p.cur?.id ? `?drop=${shown.id}` : ''}`
  const st = await statesFor(env, p.cur)
  if (!shown) return page(env, 'inventory', 'Inventory', `${statusCard(p, st, back)}<p class="card muted">Nothing to count yet. Publish a drop first, under Weekly drop.</p>`, flash)
  const sst = shown.id === p.cur?.id ? st : await statesFor(env, shown), holds = (await activeHolds(env, shown.week.bakeDays.map((d) => d.date))).filter((h) => h.qty_flavor + h.qty_og > 0), fl = esc(shown.week.flavor.name)
  const cards = sst.days.map((d) => {
    const why = d.reason === 'not_open' && shown.publishAt > p.now ? 'Scheduled' : { not_open: 'Ordering off', no_limit: 'Needs a roll limit', closed: 'Closed', sold_out: 'Sold out', cutoff: 'Past deadline', past: 'Day passed', '': '' }[d.reason]
    const over = [
      d.limit != null && d.used.rolls > d.limit ? `${d.used.rolls - d.limit} over your total limit` : '',
      d.flavorLimit != null && d.used.flavor > d.flavorLimit ? `${d.used.flavor - d.flavorLimit} over your ${fl} limit` : '',
      d.ogLimit != null && d.used.og > d.ogLimit ? `${d.used.og - d.ogLimit} over your OG limit` : '',
    ].filter(Boolean)
    const line = (name: string, used: number, held: number, limit: number | null, left: number | null) => `<tr><th scope="row">${name}</th><td>${used - held}</td><td>${held}</td><td>${limit ?? '-'}</td><td><b>${left ?? '-'}</b></td></tr>`
    const mine = holds.filter((h) => h.bake_day_id === d.day.date), hid = `<input type="hidden" name="drop" value="${shown.id}"><input type="hidden" name="day" value="${esc(d.day.date)}"><input type="hidden" name="back" value="${back}">`
    const num = (n: string, l: string, v: number | null) => `<label class="field">${l}<input type="number" inputmode="numeric" name="${n}" min="0" max="500" value="${v ?? ''}" placeholder="none"></label>`
    return `<div class="card day"><div class="day-top"><h2>${esc(d.day.label)}</h2><span class="pill ${d.available ? 'sent' : 'failed'}">${d.available ? 'Taking orders' : esc(why)}</span></div>
${d.cutoff ? `<p class="muted">Orders ${d.reason === 'cutoff' ? 'closed' : 'close'} ${esc(kcFormat(kcToUtc(d.cutoff)))}.</p>` : ''}${d.reason === 'no_limit' ? '<p class="flash bad">Closed until you set a roll limit. Limits never carry over from another week.</p>' : ''}${over.length ? `<p class="flash bad">You are ${over.join(' and ')}. Bake more, or release some rolls.</p>` : ''}
<table><thead><tr><td></td><th>Ordered</th><th>Set aside</th><th>Limit</th><th>Left</th></tr></thead><tbody>${line(fl, d.used.flavor, d.held.flavor, d.flavorLimit, d.flavorRemaining)}${line('The OG', d.used.og, d.held.og, d.ogLimit, d.ogRemaining)}${line('All rolls', d.used.rolls, d.held.rolls, d.limit, d.remaining)}</tbody></table>
<form method="post" action="/admin/switch" class="switches">${hid}<label class="check"><input type="checkbox" name="open"${d.open ? ' checked' : ''}> Open for orders</label><label class="check"><input type="checkbox" name="flavorSoldOut"${sst.switches[d.day.date]?.flavorSoldOut ? ' checked' : ''}> ${fl} sold out</label><label class="check"><input type="checkbox" name="ogSoldOut"${sst.switches[d.day.date]?.ogSoldOut ? ' checked' : ''}> The OG sold out</label><button type="submit">Save</button></form>
<h3>Rolls set aside</h3>${mine.map((h) => `<form method="post" action="/admin/release" class="hold"><input type="hidden" name="id" value="${h.id}"><input type="hidden" name="back" value="${back}"><span>${esc(HOLD_KINDS[h.kind] ?? h.kind)}${h.label ? `, ${esc(h.label)}` : ''}: <b>${esc(items({ ...h, flavor_name: shown.week.flavor.name }))}</b></span><button class="alt small" type="submit">Release</button></form>`).join('') || '<p class="muted">None. Set rolls aside for coworkers, businesses and walk-ups so the website can\'t sell them.</p>'}
<details><summary>Set rolls aside</summary><form method="post" action="/admin/hold" class="grid">${hid}<label class="field">For<select name="kind">${Object.entries(HOLD_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><label class="field">Note<input name="label" maxlength="60" placeholder="optional"></label>
<label class="field">${fl}<input type="number" inputmode="numeric" name="qtyFlavor" min="0" max="500" placeholder="0"></label><label class="field">The OG<input type="number" inputmode="numeric" name="qtyOg" min="0" max="500" placeholder="0"></label><button type="submit">Set aside</button></form></details>
<details${d.reason === 'no_limit' ? ' open' : ''}><summary>Change limits or deadline</summary><form method="post" action="/admin/day" class="grid">${hid}${num('flavorLimit', `${fl} limit`, d.flavorLimit)}${num('ogLimit', 'OG limit', d.ogLimit)}${num('limit', 'All rolls limit', d.limit)}
<label class="field">Order deadline<input type="datetime-local" name="cutoff" value="${esc((d.cutoff || '').replace(' ', 'T'))}"></label><button type="submit">Save limits</button></form><p class="muted">Kansas City time. Clear the deadline for 8 PM the night before. An order has to fit every limit you fill in.</p></details></div>`
  }).join('')
  return page(env, 'inventory', 'Inventory', `${statusCard(p, st, back)}${weekPicker(p, '/admin/inventory')}<div class="days">${cards}</div>`, flash)
}

// ---------- Weekly drop ----------
async function dropsPage(env: Env, flash: string) {
  const now = Date.now(), rows = await D.listDrops(env), cur = await D.currentDrop(env, now)
  const st = (r: D.DropRow) => D.stateOf(r, now)
  const thumb = (d: { photo: string; name: string }) => (d.photo ? `<img src="${esc(d.photo.startsWith('/') ? d.photo : `/img/${d.photo}_fr.webp`)}" alt="" loading="lazy">` : '<span class="nothumb"></span>')
  const act = (r: D.DropRow, to: string, label: string, ask = '', cls = 'alt') => `<form method="post" action="/admin/drops/${r.id}/${to}"${ask ? ` data-confirm="${esc(ask)}"` : ''}><button class="${cls} small" type="submit">${label}</button></form>`
  const card = (r: D.DropRow, when: string, buttons: string) => { const d = r.live && !buttons.includes('Keep editing') ? D.liveOf(r)! : D.draftOf(r); return `<div class="card drop">${thumb(d)}<div><b class="drop-n">${esc(d.name || 'No flavor yet')}</b><p class="muted">${when}${d.days.length ? `. ${d.days.map((x) => dayLabel(x.date)).join(', ')}` : ''}</p>${r.live && r.draft ? '<p class="note">Has unpublished changes.</p>' : ''}<div class="acts">${buttons}</div></div></div>` }
  const live = rows.find((r) => r.id === cur?.id), sched = rows.filter((r) => st(r) === 'scheduled').reverse(), drafts = rows.filter((r) => st(r) === 'draft').sort((a, b) => b.updated_at - a.updated_at), past = rows.filter((r) => st(r) === 'out' && r.id !== cur?.id)
  const edit = (r: D.DropRow, label = 'Edit') => `<a class="btn small" href="/admin/drops/${r.id}">${label}</a>`
  return page(env, 'drops', 'Weekly drop', `<form method="post" action="/admin/drops/new"><button type="submit" class="big go">Start next week's drop</button></form>
${live ? `<h2>On the website now</h2>${card(live, `Out since ${esc(kcFormat(live.publish_at!))}, until ${esc(kcFormat(kcToUtc(closesAt(D.liveOf(live)!))))}`, edit(live) + act(live, 'undo', 'Undo last publish', 'Undo the last publish? The website goes back to how it was before it. Orders are not touched.'))}` : ''}
${sched.length ? `<h2>Scheduled</h2>${sched.map((r) => card(r, `Goes out ${esc(kcFormat(r.publish_at!))}`, edit(r) + act(r, 'unschedule', 'Take off the schedule'))).join('')}` : ''}
${drafts.length ? `<h2>Drafts</h2>${drafts.map((r) => card(r, `Only you can see this. Saved ${esc(kcFormat(r.updated_at))}`, edit(r, 'Keep editing') + act(r, 'discard', 'Delete', 'Delete this draft? This can\'t be undone.'))).join('')}` : ''}
${past.length ? `<h2>Past weeks</h2>${past.map((r) => card(r, `Went out ${esc(kcFormat(r.publish_at!))}`, act(r, 'again', 'Bring it back as a new drop'))).join('')}` : ''}`, flash)
}

async function editorPage(env: Env, id: number, flash: string) {
  const row = await D.getDrop(env, id)
  if (!row) return page(env, 'drops', 'Weekly drop', '<p class="card">That drop no longer exists. <a href="/admin/drops">Back to Weekly drop</a></p>', flash)
  const now = Date.now(), state = D.stateOf(row, now), flavors = (await D.allFlavors(env)), shownCast = new Set((await D.publicCast(env, now)).map((f) => f.no))
  const last = (await D.listDrops(env)).filter((r) => r.live && r.id !== id).map((r) => D.liveOf(r)!)
  const boot = {
    id, rev: row.rev, state, data: D.draftOf(row), hasDraft: !!row.draft && !!row.live, publishAt: row.publish_at ? kcLocal(row.publish_at) : '', now: kcLocal(now), today: kcDate(now), after: [kcDate(now), ...last.flatMap((d) => d.days.map((x) => x.date))].sort().pop(),
    palette: PALETTE, base: BASE_ALLERGENS, extra: EXTRA_ALLERGENS, introduces: flavors.find((f) => f.drop_id === id)?.no ?? null,
    flavors: flavors.filter((f) => shownCast.has(f.no)).map((f) => { const p = last.find((d) => d.flavorNo === f.no); return { ...D.castCard(f), blurb: f.blurb ?? p?.blurb ?? '', allergens: JSON.parse(f.allergens), accent: p?.accent ?? '' } }).reverse(),
  }
  return page(env, 'drops', 'Edit drop', `<p class="crumb"><a href="/admin/drops">All drops</a></p><div id="editor"><noscript><p class="flash bad">The editor needs JavaScript turned on.</p></noscript></div><script type="application/json" id="boot">${JSON.stringify(boot).replace(/</g, '\\u003c')}</script>`, flash, 'editor.js')
}

// ---------- Backup ----------
async function morePage(env: Env, flash: string) {
  const credit = await env.DB.prepare("SELECT value FROM settings WHERE key = 'sms_credit'").first<{ value: string }>()
  const c = credit ? (JSON.parse(credit.value) as { left: number; at: number }) : null, votes = await tally(env)
  const cur = await D.currentDrop(env, Date.now())
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM orders').first<{ n: number }>()
  const errs = (await env.DB.prepare("SELECT at, kind FROM events WHERE kind IN ('server_error', 'site_data_failed', 'retry_crash', 'notify_crash') AND at > ? ORDER BY id DESC LIMIT 5").bind(Date.now() - 7 * 86400000).all<{ at: number; kind: string }>()).results ?? []
  return page(env, 'more', 'Backup', `<div class="card"><h2>Back up everything</h2><p>One file with every order, drop, flavor and photo (${n?.n ?? 0} orders so far). Do this after each bake week and keep it somewhere private: it has customer names and numbers.</p>
<button type="button" id="backup" class="go">Download backup</button> <span id="backup-msg" role="status" class="muted"></span></div>
<div class="card"><h2>Orders as a spreadsheet</h2><p class="links">${cur ? `<a href="/admin/export.csv?drop=${cur.id}">This week</a>` : ''}<a href="/admin/export.csv">Every order</a></p></div>
<div class="card"><h2>Put a backup back</h2><p>Only for emergencies. It adds back what's missing and never changes or deletes what's already here, so it's safe to run twice.</p><label class="field">Backup file<input type="file" id="restore" accept=".json,application/json"></label><p id="restore-msg" role="status" class="muted"></p></div>
${pushCard(true)}
<div class="card"><h2>Text alerts</h2><p>${c ? `<b>${c.left} credits left</b> as of ${esc(kcFormat(c.at))}. One short order text uses 1.${c.left < 15 ? ' <b class="red">Running low. Top up at textbelt.com.</b>' : ''}` : 'Your credit balance shows up here after the first real text.'}</p></div>
<div class="card"><h2>Confused Cast votes</h2>${votes.length ? `<ol class="votes">${votes.map((v) => `<li>${esc(v.name)} <b>${v.votes}</b></li>`).join('')}</ol>` : '<p class="muted">No votes yet.</p>'}</div>
<div class="card"><h2>Website health</h2>${errs.length ? `<p class="flash bad">${errs.length} hiccup${errs.length === 1 ? '' : 's'} in the last 7 days. Latest: ${esc(kcFormat(errs[0].at))}. If orders look normal you can ignore it. If it keeps happening, send a screenshot to whoever helps with the site.</p>` : '<p>No problems in the last 7 days.</p>'}</div>
<p class="links"><a href="/admin/logout">Sign out</a><a href="/" target="_blank" rel="noopener">Open the website</a></p>
<p class="muted">Nothing here is ever deleted automatically.</p>`, flash)
}

async function exportCsv(env: Env, drop: number) {
  const q0 = drop ? env.DB.prepare('SELECT * FROM orders WHERE drop_id = ? ORDER BY created_at').bind(drop) : env.DB.prepare('SELECT * FROM orders ORDER BY created_at')
  const rows = (await q0.all<Row>()).results ?? []
  const cols = ['order_no', 'created', 'status', 'paid', 'name', 'phone', 'bake_date', 'pickup', 'flavor', 'flavor_qty', 'og_qty', 'rolls', 'total', 'price_note', 'email', 'sms', 'note', 'source', 'special_instructions', 'extra_icing']
  const q = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"` } // the ' stops spreadsheet formula tricks
  const lines = rows.map((r) => [r.order_no, kcLocal(r.created_at), r.status, r.paid ? 'yes' : 'no', r.name, formatPhone(r.phone), r.bake_date, `${r.stop_where} ${r.stop_when}`, r.flavor_name, r.qty_flavor, r.qty_og, r.rolls, r.total, r.price_note, r.email_status, r.sms_status, r.admin_note, r.source, r.customer_note, r.extra_icing].map(q).join(','))
  return new Response('\ufeff' + [cols.join(','), ...lines].join('\r\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="gc-orders-${drop ? `week-${drop}` : 'all'}-${kcDate(Date.now())}.csv"`, 'cache-control': 'no-store' } })
}

// ---------- Router ----------
export async function handleAdmin(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url), path = url.pathname, post = req.method === 'POST', api = path.startsWith('/admin/api/')
  if (post && !sameOrigin(req)) return html('Forbidden', 403) // changes must come from this site
  // No customer data in it, and the phone has to be able to fetch it even after the sign-in runs out.
  if (path === '/admin/sw.js') return new Response(SERVICE_WORKER, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/admin' } })
  if (path === '/admin/login' && post) return login(req, env)
  if (!(await isAuthed(req, env))) return api ? json({ ok: false, error: 'signed_out' }, 401) : html(loginPage(), 401)
  if (path === '/admin/login') return new Response(null, { status: 303, headers: { location: '/admin' } })
  if (path === '/admin/logout') return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': `${COOKIE}=; Path=/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=0` } })
  const flash = url.searchParams.get('flash') ?? ''

  if (api) {
    const m = /^\/admin\/api\/drop\/(\d+)\/(save|publish)$/.exec(path)
    if (post && m) {
      const b = (await req.json().catch(() => null)) as { rev?: number; data?: unknown; when?: string; confirm?: boolean } | null
      if (!b) return json({ ok: false, error: 'That didn\'t come through. Try again.' }, 400)
      const id = Number(m[1]), saved = await D.saveDraft(env, id, Number(b.rev), b.data)
      if (!saved.ok || m[2] === 'save') return json(saved)
      const r = await D.publish(env, id, saved.rev!, String(b.when ?? 'now'), b.confirm === true)
      const off = r.ok && !(await statesFor(env, await D.currentDrop(env))).masterOn
      return json(r.ok ? { ...r, msg: r.msg + (off ? ' Heads up: ordering is OFF. Turn it on under Inventory when you\'re ready.' : '') } : { ...r, rev: saved.rev })
    }
    if (post && path === '/admin/api/photo') return savePhoto(req, env)
    if (path === '/admin/api/backup') return backupRows(env, url)
    if (post && path === '/admin/api/restore') return restoreRows(req, env)
    if (path === '/admin/api/push-key') return json({ ok: true, key: (await vapid(env)).publicKey })
    if (post && path.startsWith('/admin/api/push-')) {
      const b = (await req.json().catch(() => null)) as { endpoint?: string } | null
      if (path === '/admin/api/push-on') {
        if (!validSub(b)) return json({ ok: false, error: 'That phone sent something odd. Try again.' }, 400)
        await addDevice(env, b)
        return json({ ok: true })
      }
      if (path === '/admin/api/push-off') { await removeDevice(env, String(b?.endpoint ?? '')); return json({ ok: true }) }
      if (path === '/admin/api/push-test') return json({ ok: true, ...(await pushAll(env, { title: 'Order alerts are on', body: 'This is what a new order will look like.', tag: 'push-test' })) })
    }
    return json({ ok: false, error: 'Not found' }, 404)
  }

  const pv = /^\/admin\/preview\/(\d+)$/.exec(path)
  if (pv) { const d = await D.previewData(env, Number(pv[1])); return d ? homePage(req, env, d) : page(env, 'drops', 'Preview', '<p class="card">That drop no longer exists.</p>') }

  if (post) {
    const f = await req.formData()
    const b = String(f.get('back') ?? ''), back = /^\/admin[a-z/]*(\?drop=\d+)?$/.test(b) ? b : ''
    // The buttons that save in the background (admin.js) get the answer as JSON; a normal form gets a redirect.
    const go = (to: string, msg: string, hash = '') => {
      const location = `${to}${to.includes('?') ? '&' : '?'}flash=${encodeURIComponent(msg)}${hash}`
      return req.headers.get('x-background') ? json({ ok: !msg.startsWith('NOT '), msg, to: location }) : new Response(null, { status: 303, headers: { location } })
    }
    const done = (r: D.Result) => go('/admin/drops', r.ok ? r.msg : `NOT done: ${r.error}`)
    const drop = /^\/admin\/drops\/(\d+)\/(undo|unschedule|discard|again)$/.exec(path)
    if (drop) {
      const id = Number(drop[1])
      if (drop[2] === 'undo') return done(await D.undoPublish(env, id))
      if (drop[2] === 'unschedule') return done(await D.unschedule(env, id))
      if (drop[2] === 'discard') return done(await D.discardDraft(env, id))
      return new Response(null, { status: 303, headers: { location: `/admin/drops/${await D.newDrop(env, id)}` } })
    }
    if (path === '/admin/drops/new') return new Response(null, { status: 303, headers: { location: `/admin/drops/${await D.newDrop(env)}` } })

    const date = String(f.get('day') ?? ''), dropId = Number(f.get('drop')), num = (k: string) => { const v = String(f.get(k) ?? '').trim(), n = Math.floor(Number(v)); return v === '' || !Number.isFinite(n) ? null : Math.max(0, Math.min(500, n)) }
    const known = async () => { const r = await D.getDrop(env, dropId), d = r && D.liveOf(r); return !!d?.days.some((x) => x.date === date) }
    if (path === '/admin/order') {
      // Each button sends only what it changes: a status, the paid mark, or the note.
      const id = Number(f.get('id')), status = f.has('status') ? String(f.get('status')) : undefined, note = f.has('note') ? String(f.get('note')).slice(0, 200) : undefined
      if (status !== undefined && !STATUSES.includes(status as (typeof STATUSES)[number])) return html('Bad status', 400)
      const paid = f.has('paid') ? (f.get('paid') === '0' ? 0 : 1) : undefined
      const extra = f.has('extra') ? Number(f.get('extra')) : undefined
      if (extra !== undefined) {
        const rolls = (await env.DB.prepare('SELECT rolls FROM orders WHERE id = ?').bind(id).first<{ rolls: number }>())?.rolls ?? 0
        if (!/^\d{1,2}$/.test(String(f.get('extra'))) || extra > rolls) return go(back || '/admin', `NOT saved: extra icing goes by the roll, and this order has ${rolls}.`, `#o${id}`)
      }
      const undone = f.has('undone'), t = String(f.get('told') ?? ''), told = ['confirmed', 'canceled'].includes(t) ? t : undone && t === 'none' ? null : undefined
      const amt = String(f.get('amount') ?? ''), before = paid === 1 && !undone ? await env.DB.prepare('SELECT total, extra_icing FROM orders WHERE id = ?').bind(id).first<{ total: number; extra_icing: number }>() : null
      const amount = before ? before.total + EXTRA_ICING * ((extra ?? before.extra_icing) - before.extra_icing) : undone && /^\d{1,4}$/.test(amt) ? Number(amt) : undone && amt === 'x' ? null : undefined
      const was = await changeOrder(env, id, { status, paid, note, extra, told, amount })
      if (!was) return go(back || '/admin', 'NOT saved: that order just changed or wasn\'t found. Check it and try again.')
      const who = `#${was.order_no} ${was.name}`, moved = status !== undefined && status !== was.status
      const iced = extra !== undefined && extra !== was.extra_icing, settled = !!was.paid && amount !== undefined && amount !== (was.paid_amount ?? was.total), said = told !== undefined && told !== was.told, more = iced && extra > was.extra_icing, owes = was.total + EXTRA_ICING * ((extra ?? 0) - was.extra_icing)
      const msg = f.has('undone') ? (was.name === 'Walk-up' && status === 'canceled' ? 'Undone. That walk-up sale is off the books.' : `Undone. ${who} is back how it was.`)
        : moved && was.status === 'canceled' ? `${who} is back on. Check Inventory in case you're over your limit.`
        : moved ? `${who}: ${{ pending: 'back to pending', confirmed: 'confirmed', completed: paid && !was.paid ? 'paid and picked up' : 'picked up', canceled: 'canceled, rolls are back on sale' }[status!]}.`
        : told && told !== was.told ? `${who}: text sent.`
        : iced ? `${who}: extra icing ${more ? 'added' : 'taken off'}, total is now $${owes}.${was.paid ? ` Already marked paid, so ${more ? 'collect' : 'give back'} the $${EXTRA_ICING * Math.abs(extra! - was.extra_icing)}.` : ''}`
        : paid !== undefined && paid !== was.paid ? `${who}: ${paid ? 'paid' : was.status === 'canceled' ? 'refunded' : 'not paid'}.`
        : settled ? `${who}: all settled up.` : `${who} saved.`
      const undo = !undone && (moved || iced || settled || said || (paid !== undefined && paid !== was.paid)) ? `&undo=${id}.${was.status}.${was.paid}.${was.extra_icing}${settled || said ? `.${was.told ?? 'none'}.${was.paid_amount ?? 'x'}` : ''}` : ''
      return go(back || '/admin', msg, `${undo}${extra !== undefined ? `&more=${id}` : ''}#${status === 'completed' && moved ? `stop-${was.bake_date}-${was.stop_id}` : `o${id}`}`)
    }
    if (path === '/admin/walkup') {
      const r = await addWalkup(env, f)
      return go(back || '/admin', r.msg, `&walk=1${r.id ? `&undo=${r.id}.canceled.1.0` : ''}`)
    }
    if (path === '/admin/add') return go(back || '/admin', await addOrderByHand(env, f))
    if (path === '/admin/ordering') { const on = String(f.get('open')) === '1'; await setOrderingOpen(env, on); return go(back || '/admin', on ? 'Ordering is on.' : 'Ordering is off. The website still shows your rolls, but nobody can order.') }
    if (path === '/admin/resend') {
      const ch = String(f.get('ch')) === 'sms' ? 'sms' : 'email', what = ch === 'sms' ? 'text' : 'email', r = await resend(env, Number(f.get('id')), ch)
      return go('/admin', r === 'skipped' ? 'Nothing sent: that alert already went out, or is going out right now.' : r === 'sent' ? `Resent the ${what}.` : `The ${what} failed again. The order is safe. Check the setup, or just work from this page.`)
    }
    const inv = back || '/admin/inventory'
    if (path === '/admin/release') { await env.DB.prepare('UPDATE holds SET released_at = ? WHERE id = ? AND released_at IS NULL').bind(Date.now(), Number(f.get('id'))).run(); return go(inv, 'Released. Those rolls are back on sale.') }
    if (path === '/admin/baked') {
      const flavor = num('flavorLimit'), og = num('ogLimit')
      if (!(await known())) return go(back || '/admin', 'NOT saved: that bake day isn\'t part of a published drop anymore.', '&walk=1')
      if (flavor == null || og == null || flavor + og === 0) return go(back || '/admin', 'NOT saved: fill in both numbers. Use 0 if you didn\'t bake one.', '&walk=1')
      if (!(await D.setDay(env, dropId, date, { limits: { all: flavor + og, flavor, og } }))) return go(back || '/admin', 'NOT saved: try again.', '&walk=1')
      const now = D.asCurrent((await D.getDrop(env, dropId))!), { used } = (await statesFor(env, now)).days.find((x) => x.day.date === date)!
      const short = [used.flavor > flavor ? `${used.flavor - flavor} ${now.week.flavor.name}` : '', used.og > og ? `${used.og - og} OG` : ''].filter(Boolean)
      return go(back || '/admin', short.length ? `HEADS UP: saved, but you're short ${short.join(' and ')} for ${dayLabel(date)}. That many are already ordered or set aside.` : `${dayLabel(date)}: ${flavor + og} rolls. The website follows within a minute.`, '&walk=1')
    }
    if (path === '/admin/switch' || path === '/admin/day' || path === '/admin/hold') {
      if (!(await known())) return go(inv, 'NOT saved: that bake day isn\'t part of a published drop anymore.')
      if (path === '/admin/switch') { await saveSwitches(env, date, { open: !!f.get('open'), flavorSoldOut: !!f.get('flavorSoldOut'), ogSoldOut: !!f.get('ogSoldOut') }); return go(inv, `${dayLabel(date)} saved. The website follows within a minute.`) }
      if (path === '/admin/day') {
        const limits = { all: num('limit'), flavor: num('flavorLimit'), og: num('ogLimit') }, c = String(f.get('cutoff') ?? '').replace('T', ' ').slice(0, 16)
        const ok = await D.setDay(env, dropId, date, { limits, cutoff: Number.isFinite(kcToUtc(c)) && c !== deadlineOf({ date, cutoff: '' }) ? c : '' }) // the usual 8 PM stays automatic, so it follows the bake day
        return go(inv, !ok ? 'NOT saved: try again.' : D.hasLimit(limits) ? `${dayLabel(date)} limits saved. The website follows within a minute.` : `Saved, but ${dayLabel(date)} is CLOSED: it needs a roll limit.`)
      }
      const kind = String(f.get('kind')), qf = num('qtyFlavor') ?? 0, qo = num('qtyOg') ?? 0
      if (!HOLD_KINDS[kind]) return html('Unknown type', 400)
      if (qf + qo === 0) return go(inv, 'Nothing set aside: enter how many rolls.')
      await env.DB.prepare('INSERT INTO holds (created_at, week_key, bake_day_id, kind, label, qty_flavor, qty_og) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(Date.now(), date, date, kind, String(f.get('label') ?? '').trim().slice(0, 60) || null, qf, qo).run()
      return go(inv, `${qf + qo} rolls set aside. The website can't sell them.`)
    }
    return html('Not found', 404)
  }

  if (path === '/admin') return ordersPage(env, url, flash)
  if (path === '/admin/inventory') return inventoryPage(env, url, flash)
  if (path === '/admin/drops') return dropsPage(env, flash)
  if (path === '/admin/more') return morePage(env, flash)
  if (path === '/admin/export.csv') return exportCsv(env, Number(url.searchParams.get('drop')) || 0)
  const ed = /^\/admin\/drops\/(\d+)$/.exec(path)
  if (ed) return editorPage(env, Number(ed[1]), flash)
  return page(env, 'orders', 'Not found', '<p class="card">That page doesn\'t exist. <a href="/admin">Back to Orders</a></p>')
}
