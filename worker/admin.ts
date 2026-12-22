import type { Env } from './env'
import { week } from '../shared/week'
import { kcFormat } from '../shared/time'
import { formatPhone } from '../shared/pricing'
import { esc, hmac, safeEqual, ipHash, logEvent, isProd, sameOrigin } from './util'
import { loadSettings, requestedByDay, dayStates, saveDaySettings, setOrderingOpen, dateOf, weekDates, inDates, activeHolds } from './availability'
import { resend, needsAttention } from './notify'
import { addOrderByHand } from './orders'
import { tally } from './votes'

const COOKIE = 'gc_admin'
const SESSION_HOURS = 12
const HOLD_KINDS: Record<string, string> = { coworkers: 'Coworkers', business: 'Business', walkup: 'Walk-ups', other: 'Other' }
const STATUSES = ['pending', 'confirmed', 'completed', 'canceled'] as const

const html = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow',
      'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', ...headers,
    },
  })

async function sessionCookie(env: Env) {
  const exp = Date.now() + SESSION_HOURS * 3600 * 1000
  const sig = await hmac(env.SESSION_SECRET!, `admin.${exp}`)
  return `${COOKIE}=${exp}.${sig}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`
}

async function isAuthed(req: Request, env: Env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return false
  const c = (req.headers.get('cookie') ?? '').split(/;\s*/).find((x) => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  if (!c) return false
  const [exp, sig] = c.split('.')
  if (!exp || !sig || Number(exp) < Date.now()) return false
  return safeEqual(sig, await hmac(env.SESSION_SECRET, `admin.${exp}`))
}

const page = (title: string, inner: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title><style>
:root{--cream:#f7ecda;--paper:#fbf4e8;--ink:#2a1209;--soft:#6b4a37;--line:rgba(42,18,9,.15);--orange:#c4410f;--green:#1d7a3a;--red:#a8200d}
*{box-sizing:border-box}body{margin:0;background:var(--cream);color:var(--ink);font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
header{display:flex;flex-wrap:wrap;gap:10px 20px;align-items:center;justify-content:space-between;padding:14px 18px;background:var(--ink);color:var(--cream)}
header b{font-size:18px}header a{color:var(--cream)}main{max-width:1200px;margin:0 auto;padding:18px}
h2{margin:28px 0 10px;font-size:20px}.card{background:var(--paper);border-radius:14px;padding:14px 16px;margin-bottom:12px;box-shadow:0 6px 20px -14px rgba(42,18,9,.5)}
.days{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}.big{font-size:28px;font-weight:800}
label{display:inline-flex;gap:6px;align-items:center;margin:4px 12px 4px 0}input[type=number]{width:80px}input,select,button{font:inherit;padding:6px 8px;border-radius:8px;border:1px solid var(--line);background:#fff}
button{background:var(--ink);color:var(--cream);border:0;cursor:pointer;padding:8px 14px}button.alt{background:#fff;color:var(--ink);border:1px solid var(--line)}
table{width:100%;border-collapse:collapse;background:var(--paper);border-radius:12px;overflow:hidden}th,td{text-align:left;padding:8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:13px;color:var(--soft)}.pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;background:#eee}
.sent{background:#d9f2df;color:var(--green)}.failed{background:#fde0db;color:var(--red)}.pending,.sending{background:#fff3cd;color:#7a5b00}
.status-confirmed{color:var(--green)}.status-canceled{color:var(--red);text-decoration:line-through}.test{background:#e8e0ff;color:#4b2a9a}
.warn{background:#fde0db;color:var(--red);padding:10px 14px;border-radius:12px;margin:10px 0}.ok{background:#d9f2df;color:var(--green);padding:10px 14px;border-radius:12px;margin:10px 0}
.muted{color:var(--soft);font-size:13px}form.inline{display:inline}.wrap{overflow-x:auto}
h3{margin:16px 0 4px;font-size:15px}.mini{margin:8px 0}.mini td,.mini th{padding:4px 8px;font-size:14px}.hold{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:4px 0}
.alert{border:2px solid var(--red)}.alert-row{padding:10px 0;border-top:1px solid var(--line)}.alert-row form{margin-left:6px}details summary{cursor:pointer}details{margin-bottom:12px}
@media(max-width:700px){td,th{padding:6px;font-size:14px}}
</style></head><body>${inner}</body></html>`

function loginPage(msg = '') {
  return page('G&C KC orders: sign in', `<main style="max-width:380px;margin:12vh auto"><div class="card"><h1 style="margin-top:0">G&amp;C KC orders</h1>
${msg ? `<p class="warn">${esc(msg)}</p>` : ''}
<form method="post" action="/admin/login"><label style="display:block">Password<br><input type="password" name="password" autocomplete="current-password" required style="width:100%"></label>
<p><button type="submit">Sign in</button></p></form></div></main>`)
}

async function login(req: Request, env: Env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return html(loginPage('The admin password has not been set up yet.'), 503)
  const ip = await ipHash(req, env)
  const fails = await env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'admin_login_failed' AND detail = ? AND at > ?").bind(ip, Date.now() - 15 * 60 * 1000).first<{ n: number }>()
  if ((fails?.n ?? 0) >= 5) return html(loginPage('Too many tries. Wait 15 minutes and try again.'), 429)
  const form = await req.formData()
  const pw = String(form.get('password') ?? '')
  if (!safeEqual(pw, env.ADMIN_PASSWORD)) {
    await logEvent(env, 'admin_login_failed', ip)
    return html(loginPage('Wrong password.'), 401)
  }
  await logEvent(env, 'admin_login', ip)
  return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': await sessionCookie(env) } })
}

type Row = {
  id: number; order_no: string; created_at: number; bake_day_id: string; bake_day_label: string; stop_id: string; stop_where: string; stop_when: string
  name: string; phone: string; qty_flavor: number; qty_og: number; rolls: number; total: number; price_note: string | null
  status: string; paid: number; admin_note: string | null; email_status: string; email_error: string | null; sms_status: string; sms_error: string | null; test: number; flavor_name: string; source: string
}

async function dashboard(req: Request, env: Env, flash = '') {
  const url = new URL(req.url)
  const showAll = url.searchParams.get('all') === '1'
  const st = dayStates(Date.now(), await loadSettings(env), await requestedByDay(env))
  const settings = await loadSettings(env)
  const rows = (await env.DB.prepare(`SELECT * FROM orders WHERE week_key IN ${inDates()} ${showAll ? '' : "AND status != 'canceled'"} ORDER BY week_key, stop_id, created_at`).bind(...weekDates()).all<Row>()).results ?? []
  const holds = await activeHolds(env)
  const alerts = await needsAttention(env)
  const credit = await env.DB.prepare("SELECT value FROM settings WHERE key = 'sms_credit'").first<{ value: string }>()
  const creditInfo = credit ? (JSON.parse(credit.value) as { left: number; at: number }) : null
  const votes = await tally(env)
  const prodWarn = !isProd(env) ? `<p class="warn">TEST SITE (${esc(env.ENVIRONMENT)}). Notifications mode: ${esc(env.NOTIFY_MODE)}. Orders here are not real.</p>` : ''

  const fl = esc(week.flavor.name)
  const dayCards = st.days.map((d) => {
    const reqd = rows.filter((r) => r.bake_day_id === d.day.id && r.status !== 'canceled' && !r.test)
    const byStop = d.day.stops.map((s) => `${esc(s.where)}: ${reqd.filter((r) => r.stop_id === s.id).reduce((a, r) => a + r.rolls, 0)}`).join(' / ')
    const stateLabel = d.available ? '<span class="pill sent">Taking orders</span>' : `<span class="pill failed">${esc({ not_open: 'Ordering off', no_limit: 'Needs a roll limit', closed: 'Closed', sold_out: 'Sold out', cutoff: 'Past deadline', past: 'Day passed', '': '' }[d.reason])}</span>`
    const over = [
      d.limit != null && d.used.rolls > d.limit ? `${d.used.rolls - d.limit} over your total limit` : '',
      d.flavorLimit != null && d.used.flavor > d.flavorLimit ? `${d.used.flavor - d.flavorLimit} over your ${fl} limit` : '',
      d.ogLimit != null && d.used.og > d.ogLimit ? `${d.used.og - d.ogLimit} over your OG limit` : '',
    ].filter(Boolean)
    const line = (name: string, used: number, held: number, limit: number | null, left: number | null) =>
      `<tr><td><b>${name}</b></td><td>${used - held}</td><td>${held}</td><td>${limit ?? 'none'}</td><td><b>${left ?? '-'}</b></td></tr>`
    const s = settings.days[d.day.id] ?? {}
    const dayHolds = holds.filter((h) => h.bake_day_id === d.day.id)
    const parts = (f: number, o: number) => [f ? `${f} ${fl}` : '', o ? `${o} OG` : ''].filter(Boolean).join(' + ')
    return `<div class="card"><div style="display:flex;justify-content:space-between;gap:10px"><b>${esc(d.day.label)}</b>${stateLabel}</div>
<div class="big">${d.used.rolls} rolls spoken for</div>
${d.reason === 'no_limit' ? '<p class="warn">Closed until you set a roll limit. Limits never carry over from another week.</p>' : ''}
${over.length ? `<p class="warn">You are ${over.join(' and ')}. Bake more, or release some rolls.</p>` : ''}
<table class="mini"><thead><tr><th></th><th>Ordered</th><th>Set aside</th><th>Limit</th><th>Left</th></tr></thead><tbody>
${line(fl, d.used.flavor, d.held.flavor, d.flavorLimit, d.flavorRemaining)}
${line('The OG', d.used.og, d.held.og, d.ogLimit, d.ogRemaining)}
${line('All rolls', d.used.rolls, d.held.rolls, d.limit, d.remaining)}</tbody></table>
<div class="muted">Orders by stop: ${byStop}</div>
<h3>Set rolls aside</h3>
${dayHolds.map((h) => `<form method="post" action="/admin/release" class="hold"><input type="hidden" name="id" value="${h.id}"><span>${esc(HOLD_KINDS[h.kind] ?? h.kind)}${h.label ? `, ${esc(h.label)}` : ''}: <b>${parts(h.qty_flavor, h.qty_og)}</b></span> <button class="alt" type="submit">Release</button></form>`).join('') || '<p class="muted">Nothing set aside. Use this for coworkers, businesses and walk-ups, so the website can\'t sell those rolls.</p>'}
<form method="post" action="/admin/hold"><input type="hidden" name="day" value="${esc(d.day.id)}">
<label>For <select name="kind">${Object.entries(HOLD_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
<label>${fl} <input type="number" name="qtyFlavor" min="0" max="500" placeholder="0"></label>
<label>The OG <input type="number" name="qtyOg" min="0" max="500" placeholder="0"></label>
<label>Note <input name="label" maxlength="60" placeholder="optional" style="width:130px"></label>
<button type="submit">Set aside</button></form>
<h3>Limits and switches</h3>
<form method="post" action="/admin/day"><input type="hidden" name="day" value="${esc(d.day.id)}">
<label><input type="checkbox" name="open" ${d.open ? 'checked' : ''}> Open for orders</label><br>
<label>${fl} limit <input type="number" name="flavorLimit" min="0" max="500" value="${d.flavorLimit ?? ''}" placeholder="none"></label>
<label>OG limit <input type="number" name="ogLimit" min="0" max="500" value="${d.ogLimit ?? ''}" placeholder="none"></label>
<label>All rolls limit <input type="number" name="limit" min="0" max="500" value="${d.limit ?? ''}" placeholder="none"></label><br>
<label><input type="checkbox" name="flavorSoldOut" ${s.flavorSoldOut ? 'checked' : ''}> ${fl} sold out</label>
<label><input type="checkbox" name="ogSoldOut" ${s.ogSoldOut ? 'checked' : ''}> The OG sold out</label><br>
<label>Order deadline (optional) <input type="datetime-local" name="cutoff" value="${esc((d.cutoff || '').replace(' ', 'T'))}"></label>
<p><button type="submit">Save ${esc(d.day.label)}</button></p></form></div>`
  }).join('')

  const alertCard = alerts.length ? `<div class="card alert"><h2 style="margin-top:0">Alerts that didn't reach you (${alerts.length})</h2>
<p>These orders ARE saved. Only the email or text to you had a problem. Each one retries by itself up to 4 times.</p>
${alerts.map((a) => `<div class="alert-row"><b>#${esc(a.order_no)} ${esc(a.name)}</b> <a href="sms:+1${esc(a.phone)}">${esc(formatPhone(a.phone))}</a> <span class="muted">${esc(a.bake_day_label)}</span>
${(['email', 'sms'] as const).filter((ch) => a[`${ch}_bad`]).map((ch) => `<div><span class="pill failed">${ch === 'sms' ? 'Text' : 'Email'} ${a[`${ch}_status`] === 'failed' ? 'failed' : 'stuck'}</span> <span class="muted">${esc(a[`${ch}_error`] ?? 'No answer yet')} (${a[`${ch}_attempts`]} tries)</span>
<form method="post" action="/admin/resend" class="inline"><input type="hidden" name="id" value="${a.id}"><button class="alt" name="ch" value="${ch}">Resend ${ch === 'sms' ? 'text' : 'email'}</button></form></div>`).join('')}</div>`).join('')}</div>` : ''

  const handForm = `<details class="card"><summary><b>Add an order by hand</b> <span class="muted">(someone texted you, or you got a backup email)</span></summary>
<form method="post" action="/admin/add"><label>Name <input name="name" maxlength="60" required></label>
<label>Phone <input name="phone" type="tel" required></label>
<label>${fl} <input type="number" name="qtyFlavor" min="0" max="48" placeholder="0"></label>
<label>The OG <input type="number" name="qtyOg" min="0" max="48" placeholder="0"></label>
<label>Pickup <select name="pickup">${week.bakeDays.flatMap((d) => d.stops.map((x) => `<option value="${esc(d.id)}|${esc(x.id)}">${esc(d.label)}, ${esc(x.where)}</option>`)).join('')}</select></label>
<label>Backup code <input name="code" maxlength="8" placeholder="only from a backup email" style="width:190px"></label>
<label>Note <input name="note" maxlength="200"></label> <button type="submit">Add order</button></form>
<p class="muted">It must fit your limits, just like a website order. If it was already saved, it won't be counted twice.</p></details>`

  const orderRows = rows.map((r) => `<tr class="${r.test ? 'test' : ''}">
<td><b>#${esc(r.order_no)}</b>${r.test ? ' <span class="pill test">TEST</span>' : ''}${r.source !== 'web' ? ` <span class="pill">${r.source === 'backup' ? 'from backup email' : 'by hand'}</span>` : ''}<div class="muted">${esc(kcFormat(r.created_at))}</div></td>
<td><b class="status-${esc(r.status)}">${esc(r.name)}</b><div><a href="sms:+1${esc(r.phone)}">${esc(formatPhone(r.phone))}</a></div></td>
<td>${r.qty_flavor ? `${r.qty_flavor} x ${esc(r.flavor_name)}<br>` : ''}${r.qty_og ? `${r.qty_og} x The OG` : ''}<div class="muted">${r.rolls} rolls, <b>$${r.total}</b>${r.price_note ? `<br>${esc(r.price_note)}` : ''}</div></td>
<td>${esc(r.bake_day_label)}<div class="muted">${esc(r.stop_where)}, ${esc(r.stop_when)}</div></td>
<td><form method="post" action="/admin/order"><input type="hidden" name="id" value="${r.id}">
<select name="status" aria-label="Status for #${esc(r.order_no)}">${STATUSES.map((s) => `<option value="${s}" ${s === r.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
<label><input type="checkbox" name="paid" ${r.paid ? 'checked' : ''}> Paid</label>
<input name="note" value="${esc(r.admin_note ?? '')}" placeholder="Note" maxlength="200" style="width:120px"> <button type="submit">Save</button></form></td>
<td>${r.source === 'web' ? `<span class="pill ${esc(r.email_status)}">Email ${esc(r.email_status)}</span><br><span class="pill ${esc(r.sms_status)}">Text ${esc(r.sms_status)}</span>` : '<span class="muted">none needed</span>'}</td></tr>`).join('')

  const body = `<header><b>G&amp;C KC orders</b><span>${esc(week.flavor.name)} week</span>
<span><a href="/admin/export.csv">Download CSV</a> &nbsp; <a href="/admin?all=${showAll ? '0' : '1'}">${showAll ? 'Hide' : 'Show'} canceled</a> &nbsp; <a href="/admin/logout">Sign out</a></span></header>
<main>${prodWarn}${flash ? `<p class="ok">${esc(flash)}</p>` : ''}
${week.practice ? `<p class="warn">PRACTICE bake days.${isProd(env) ? ' The real site refuses all orders until the real week is loaded.' : ' Dates and limits are made up for testing.'}</p>` : ''}
${alertCard}
<div class="card"><form method="post" action="/admin/ordering"><b>Online ordering is ${st.orderingOpen ? 'ON' : 'OFF'}</b>
<span class="muted"> (site schedule: ${esc(week.announce)} to ${esc(week.ends)} KC time; phase now: ${esc(st.phase)})</span>
<input type="hidden" name="open" value="${settings.orderingOpen ? '0' : '1'}"> <button type="submit">${settings.orderingOpen ? 'Turn ordering off' : 'Turn ordering on'}</button></form></div>
<h2>Bake days</h2><div class="days">${dayCards}</div>
<h2>Orders (${rows.length})</h2>${handForm}<div class="wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Rolls</th><th>Pickup</th><th>Status / paid</th><th>Alerts</th></tr></thead>
<tbody>${orderRows || '<tr><td colspan="6">No orders yet for this week.</td></tr>'}</tbody></table></div>
<h2>Confused Cast votes</h2><div class="card">${votes.length ? votes.map((v) => `<div>${esc(v.name)}: <b>${v.votes}</b> <span class="muted">(${v.connections} connections)</span></div>`).join('') : 'No votes yet.'}</div>
<p class="muted">Text credits: ${creditInfo ? `${creditInfo.left} left as of ${esc(kcFormat(creditInfo.at))}${creditInfo.left < 15 ? ' <b class="status-canceled" style="text-decoration:none">Running low, top up at Textbelt.</b>' : ''}` : 'shown here after the first real text.'}</p>
<p class="muted">Statuses: pending = request waiting for your text; confirmed = you texted back; completed = picked up; canceled = frees up the rolls. Nothing on this page is ever deleted automatically.</p></main>`
  return html(page('G&C KC orders', body))
}

async function exportCsv(env: Env) {
  const rows = (await env.DB.prepare(`SELECT * FROM orders WHERE week_key IN ${inDates()} ORDER BY created_at`).bind(...weekDates()).all<Row>()).results ?? []
  const cols = ['order_no', 'created', 'status', 'paid', 'name', 'phone', 'bake_day', 'pickup', 'flavor_qty', 'og_qty', 'rolls', 'total', 'price_note', 'email', 'sms', 'test', 'note', 'source']
  const q = (v: unknown) => {
    let s = String(v ?? '')
    if (/^[=+\-@]/.test(s)) s = `'${s}` // stop spreadsheet formula injection
    return `"${s.replace(/"/g, '""')}"`
  }
  const lines = rows.map((r) => [r.order_no, kcFormat(r.created_at), r.status, r.paid ? 'yes' : 'no', r.name, formatPhone(r.phone), r.bake_day_label, `${r.stop_where} ${r.stop_when}`, r.qty_flavor, r.qty_og, r.rolls, r.total, r.price_note, r.email_status, r.sms_status, r.test ? 'yes' : '', r.admin_note, r.source].map(q).join(','))
  return new Response([cols.join(','), ...lines].join('\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="gc-orders-${weekDates()[0]}.csv"`, 'cache-control': 'no-store' },
  })
}

export async function handleAdmin(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url)
  if (req.method === 'POST') {
    // Forms must come from this site (blocks cross-site form tricks).
    if (!sameOrigin(req)) return html('Forbidden', 403)
  }
  if (url.pathname === '/admin/login' && req.method === 'POST') return login(req, env)
  if (!(await isAuthed(req, env))) return html(loginPage(), 401)
  if (url.pathname === '/admin/logout') return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': `${COOKIE}=; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0` } })
  if (url.pathname === '/admin/export.csv') return exportCsv(env)
  if (req.method === 'POST') {
    const f = await req.formData()
    let flash = 'Saved.'
    if (url.pathname === '/admin/order') {
      const id = Number(f.get('id')), status = String(f.get('status'))
      if (!STATUSES.includes(status as (typeof STATUSES)[number])) return html('Bad status', 400)
      const was = await env.DB.prepare('SELECT status FROM orders WHERE id = ?').bind(id).first<{ status: string }>()
      await env.DB.prepare('UPDATE orders SET status = ?, paid = ?, admin_note = ? WHERE id = ?').bind(status, f.get('paid') ? 1 : 0, String(f.get('note') ?? '').slice(0, 200), id).run()
      flash = 'Order updated.'
      if (was?.status === 'canceled' && status !== 'canceled') flash = 'Order is back on. Check the day card above: if it says you are over your limit, bake more or adjust.'
    } else if (url.pathname === '/admin/day') {
      const dayId = String(f.get('day'))
      if (!week.bakeDays.some((d) => d.id === dayId)) return html('Unknown day', 400)
      const num = (k: string) => { const v = String(f.get(k) ?? '').trim(); return v === '' ? null : Math.max(0, Math.min(500, Math.floor(Number(v)))) }
      await saveDaySettings(env, dayId, {
        open: !!f.get('open'), limit: num('limit'), flavorLimit: num('flavorLimit'), ogLimit: num('ogLimit'),
        flavorSoldOut: !!f.get('flavorSoldOut'), ogSoldOut: !!f.get('ogSoldOut'),
        cutoff: String(f.get('cutoff') ?? '').replace('T', ' ').slice(0, 16),
      })
      const saved = dayStates(Date.now(), await loadSettings(env), {}, true).days.find((d) => d.day.id === dayId)
      flash = saved?.reason === 'no_limit' ? 'Saved, but this day is CLOSED: it needs a roll limit.' : 'Bake day saved. The website shows the change within a minute.'
    } else if (url.pathname === '/admin/hold') {
      const dayId = String(f.get('day')), kind = String(f.get('kind'))
      if (!week.bakeDays.some((d) => d.id === dayId) || !HOLD_KINDS[kind]) return html('Unknown day or type', 400)
      const q = (k: string) => { const n = Math.floor(Number(f.get(k) || 0)); return Number.isFinite(n) ? Math.max(0, Math.min(500, n)) : 0 }
      const qf = q('qtyFlavor'), qo = q('qtyOg')
      if (qf + qo === 0) flash = 'Nothing set aside: enter how many rolls.'
      else {
        await env.DB.prepare('INSERT INTO holds (created_at, week_key, bake_day_id, kind, label, qty_flavor, qty_og) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(Date.now(), dateOf(dayId), dayId, kind, String(f.get('label') ?? '').trim().slice(0, 60) || null, qf, qo).run()
        flash = `${qf + qo} rolls set aside. The website can no longer sell them.`
      }
    } else if (url.pathname === '/admin/release') {
      await env.DB.prepare('UPDATE holds SET released_at = ? WHERE id = ? AND released_at IS NULL').bind(Date.now(), Number(f.get('id'))).run()
      flash = 'Released. Those rolls are back on sale.'
    } else if (url.pathname === '/admin/add') {
      flash = await addOrderByHand(env, f)
    } else if (url.pathname === '/admin/ordering') {
      await setOrderingOpen(env, String(f.get('open')) === '1')
      flash = 'Ordering switch saved.'
    } else if (url.pathname === '/admin/resend') {
      const ch = String(f.get('ch')) === 'sms' ? 'sms' : 'email'
      const r = await resend(env, Number(f.get('id')), ch)
      flash = r === 'skipped' ? 'Nothing sent: that alert already went out, or is going out right now.' : r === 'sent' ? `Resent the ${ch === 'sms' ? 'text' : 'email'}.` : `The ${ch === 'sms' ? 'text' : 'email'} failed again. Check the setup, or text the customer directly.`
    }
    return new Response(null, { status: 303, headers: { location: `/admin?flash=${encodeURIComponent(flash)}` } })
  }
  return dashboard(req, env, url.searchParams.get('flash') ?? '')
}
