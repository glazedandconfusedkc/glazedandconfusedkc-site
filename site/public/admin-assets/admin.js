// Small helpers for the dashboard: confirm questions, copy buttons, the week picker, backup and restore.
document.addEventListener('submit', (e) => { const q = e.target.dataset?.confirm; if (q && !confirm(q)) e.preventDefault() })
document.addEventListener('change', (e) => { if (e.target.matches('[data-go]')) e.target.form.submit() })
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]')
  if (!b) return
  const label = b.textContent
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied' } catch { prompt('Copy this:', b.dataset.copy) }
  setTimeout(() => { b.textContent = label }, 2500)
})
if (location.search.includes('flash=')) { const u = new URL(location.href); for (const k of ['flash', 'undo', 'walk', 'more']) u.searchParams.delete(k); history.replaceState(null, '', u) }


// ---------- Orders: Google Voice ----------
// Google Voice can't be handed a number or a message, and a paste holds one thing at a time. Two ways around that:
// Computer: a small box floats on top of Google Voice. 1 opens Voice with the number copied, 2 copies the message.
// Phone: nothing can float over the Voice app, but the keyboard keeps the last few copies. The message is copied when the box
// opens and the number when he leaves for Voice, so both are waiting on the keyboard's clipboard.
// It always starts a blank message: typing a number Voice already knows opens that person's old chat by itself.
const VOICE = 'https://voice.google.com/u/0/messages?itemId=draft'
const pretty = (p) => `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}`
// On Android, ask for the Voice app by name. If the phone won't hand the link to the app, it lands on the website as before.
const VOICE_APP = `intent://${VOICE.slice(8)}#Intent;scheme=https;package=com.google.android.apps.googlevoice;S.browser_fallback_url=${encodeURIComponent(VOICE)};end`
const make = (doc, tag, props = {}, ...kids) => { const x = Object.assign(doc.createElement(tag), props); x.append(...kids); return x }
const android = /Android/i.test(navigator.userAgent)
let box = null
const closeBox = () => { box?.close(); box = null }
/** Opens the box. Must be called straight from a tap. Returns { ready, fail }: the steps stay locked until the order is saved. */
const openBox = async (d, title) => {
  closeBox()
  let got = true
  if (android) navigator.clipboard.writeText(d.text).catch(() => { got = false })
  const mount = (doc, host) => {
    const status = make(doc, 'p', { className: 'gv-status' })
    status.setAttribute('role', 'status')
    // Finishes before the tap does, so leaving for another app can't cut it off.
    const copy = (text) => {
      const t = make(doc, 'textarea', { value: text, className: 'gv-copy', readOnly: true }); doc.body.append(t); t.select()
      let ok = false; try { ok = doc.execCommand('copy') } catch { /* not allowed */ }
      t.remove()
      if (!ok) status.textContent = 'Couldn\'t copy. Press and hold it below to copy it yourself.'
      return ok
    }
    // A real link, not a script: phones only open another app straight from a tap.
    const one = make(doc, 'a', { className: 'btn go', href: android ? VOICE_APP : VOICE, target: '_blank', rel: 'noopener' }, '1. Copy number + open Google Voice'), two = make(doc, 'button', { type: 'button' }, android ? 'Copy message again' : '2. Copy message')
    one.onclick = (e) => {
      if (one.classList.contains('off')) { e.preventDefault(); return }
      if (copy(d.voice)) status.textContent = android ? 'Number copied after the message. Paste the number first, then get the message from the clipboard button on your keyboard.' : 'Number copied. Paste it next to "To" and press Enter. Then tap 2.'
      one.classList.add('did'); sent.hidden = false
      // Back from Google Voice: shrink, so the next order is in reach.
      if (android) document.addEventListener('visibilitychange', () => { if (!document.hidden) host.classList.add('back') })
    }
    two.onclick = () => { if (copy(d.text)) { status.textContent = 'Message copied. Paste it, check it, send it.'; two.classList.add('did') } }
    // Saves "they got the text" and closes the box. Shows up once he has opened Google Voice.
    const sent = make(doc, 'button', { type: 'button', className: 'go gv-sent', hidden: true }, android ? 'I sent the text' : '3. I sent the text')
    sent.onclick = async () => {
      sent.disabled = true
      const r = await post('/admin/order', new URLSearchParams({ id: d.id, back: d.back, told: d.told }))
      if (!r.ok) { sent.disabled = false; status.textContent = r.msg; status.classList.add('bad'); host.classList.remove('back'); return }
      closeBox()
      try { await refresh(r.to) } catch { flash(`${r.msg} Reload the page to see it.`) }
    }
    const lock = (on) => { one.classList.toggle('off', on); one.setAttribute('aria-disabled', on); two.disabled = on }
    lock(true)
    const done = make(doc, 'button', { type: 'button', className: 'alt small', onclick: closeBox }, 'Close')
    host.append(make(doc, 'div', { className: 'gv-top' }, make(doc, 'b', {}, title), done), make(doc, 'p', { className: 'gv-num' }, `${d.who}: `, make(doc, 'b', {}, pretty(d.voice))), one, two, sent, status, make(doc, 'p', { className: 'gv-msg' }, d.text))
    status.textContent = 'Saving…'
    return {
      ready: () => { lock(false); status.textContent = !android ? 'Ready. Start with 1.' : got ? 'Message copied. Tap 1 to copy the number too and open Google Voice.' : 'Tap "Copy message again" first, then 1.' },
      fail: (msg) => { status.textContent = msg; status.classList.add('bad') },
    }
  }
  if (window.documentPictureInPicture) {
    try {
      const w = await documentPictureInPicture.requestWindow({ width: 360, height: 400 })
      const css = make(w.document, 'link', { rel: 'stylesheet', href: document.querySelector('link[rel=stylesheet]').href })
      w.document.head.append(css); w.document.title = title; w.document.body.className = 'gv'
      box = { close: () => w.close() }
      return mount(w.document, w.document.body)
    } catch { /* no floating box: use the page */ }
  }
  const el = make(document, 'div', { className: 'gv gv-page' })
  document.body.append(el); box = { close: () => el.remove() }
  return mount(document, el)
}
const flash = (text, bad) => {
  document.querySelector('main > .flash')?.remove()
  const p = document.createElement('div'); p.className = `flash${bad ? ' bad' : ''}`; p.setAttribute('role', 'status'); p.textContent = text
  document.querySelector('main').prepend(p)
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-open-voice]')
  if (b) (await openBox(b.dataset, 'Text the customer')).ready()
})
// Save a form in the background. keepalive: it still goes through if the phone switches to another app.
const save = (f) => post(f.action, new URLSearchParams(new FormData(f)))
const post = async (url, body) => {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'x-background': '1' }, body, keepalive: true })
    if (r.status === 401) return { ok: false, msg: 'NOT saved: you were signed out. Reload the page, sign in and try again.' }
    return await r.json()
  } catch { return { ok: false, msg: 'NOT saved: no connection. Try again before you send the text.' } }
}
// Show the saved result without leaving the page: leaving would close the floating box. A half-typed walk-up sale stays as it was.
const refresh = async (to) => {
  const u = new URL(to, location.href), r = await fetch(u), next = new DOMParser().parseFromString(await r.text(), 'text/html').querySelector('main')
  if (!r.ok || !next?.querySelector('.order, .flash')) throw new Error('no page')
  const walkNow = document.querySelector('main .walk'), walkNew = next.querySelector('.walk')
  if (walkNow && walkNew) { walkNow.querySelector('form[data-stock]').dataset.stock = walkNew.querySelector('form[data-stock]').dataset.stock; walkNew.replaceWith(walkNow); walkNow.querySelector('form[data-stock]').dispatchEvent(new Event('input')) }
  document.querySelector('main').replaceChildren(...next.childNodes)
}
// Confirm (or a cancel he said yes to): one tap saves it and opens the box with the number and the text.
document.addEventListener('submit', async (e) => {
  const f = e.target
  if (!f.matches('.o-acts form[data-voice]')) return
  e.preventDefault()
  const btn = f.querySelector('button'); btn.disabled = true
  const saving = save(f), b = await openBox(f.dataset, f.elements.status.value === 'canceled' ? 'Text: order canceled' : 'Text: order confirmed'), r = await saving
  if (!r.ok) { btn.disabled = false; b.fail(r.msg); flash(r.msg, true); return }
  b.ready()
  try { await refresh(r.to) } catch { flash(`${r.msg} Reload the page to see it.`) }
})
// "Are you sure?" has a way out.
document.addEventListener('click', (e) => { const k = e.target.closest('[data-keep]'); if (k) k.closest('details').open = false })
// Any other one-tap button: a second tap while it's saving does nothing.
document.addEventListener('submit', (e) => { if (!e.defaultPrevented && e.target.matches('.o-acts form, .walk form, .flash form')) setTimeout(() => e.target.querySelectorAll('button').forEach((b) => { b.disabled = true })) })
addEventListener('pageshow', (e) => { if (e.persisted) location.reload() })

// Your own note saves when you leave the box or press Enter.
const saveNote = async (f) => {
  const s = f.querySelector('[role=status]'); s.textContent = 'Saving…'
  s.textContent = (await save(f)).ok ? 'Saved' : 'NOT saved. Reload and try again.'
}
document.addEventListener('change', (e) => { const f = e.target.closest('[data-autosave]'); if (f) saveNote(f) })
document.addEventListener('submit', (e) => { if (e.target.matches('[data-autosave]')) { e.preventDefault(); document.activeElement?.blur() } })

// ---------- Walk-up sale ----------
const walk = document.querySelector('.walk form[data-stock]')
if (walk) {
  const prices = JSON.parse(walk.dataset.prices), qty = ['qtyFlavor', 'qtyOg'].map((k) => walk.elements[k]), total = walk.querySelector('.w-total'), max = prices.length - 1
  const show = () => {
    const [f, o] = qty.map((i) => Math.min(max, Math.max(0, Math.floor(Number(i.value) || 0)))), n = f + o
    // Rolls nobody has ordered or set aside, for the bake day that's picked.
    const day = walk.elements.pickup.value.split('|')[1], free = JSON.parse(walk.dataset.stock)[day] ?? {}, over = (have, want) => have != null && want > have
    walk.querySelectorAll('[data-free]').forEach((x) => { const have = free[x.dataset.free]; x.textContent = have == null ? '' : `${have} free`; x.classList.toggle('red', over(have, x.dataset.free === 'og' ? o : f)) })
    document.querySelectorAll('.w-baked').forEach((x) => { x.hidden = x.dataset.day !== day })
    const line = walk.querySelector('.w-free'), bad = over(free.all, n) || over(free.flavor, f) || over(free.og, o)
    line.textContent = bad ? 'Careful: that cuts into rolls people already ordered.' : free.all == null || free.flavor != null && free.og != null ? '' : `${free.all} roll${free.all === 1 ? '' : 's'} free to sell after pre-orders`
    line.classList.toggle('red', bad)
    total.textContent = n ? `${n} roll${n === 1 ? '' : 's'}: $${prices[f][o]}` : 'Tap + to add rolls'
    walk.querySelectorAll('.w-pay button').forEach((b) => { b.disabled = !n })
  }
  walk.addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]')
    if (!b) return
    const i = b.parentElement.querySelector('input'); i.value = Math.min(max, Math.max(0, (Number(i.value) || 0) + Number(b.dataset.step))); show()
  })
  walk.addEventListener('input', show)
  // Stay at the stop you sold from last.
  const spots = [...walk.querySelectorAll('[name=pickup]')], last = (() => { try { return sessionStorage.getItem('gc-spot') } catch { return null } })()
  const was = spots.find((s) => s.value === last); if (was) was.checked = true
  walk.addEventListener('change', (e) => { if (e.target.name === 'pickup') { try { sessionStorage.setItem('gc-spot', e.target.value) } catch { /* not kept */ } show() } })
  show()
}

const api = async (url, opt) => { const r = await fetch(url, opt); const d = await r.json().catch(() => ({})); if (r.status === 401) throw new Error('You were signed out. Reload the page and sign in.'); if (!d.ok) throw new Error(d.error || 'Something went wrong. Try again.'); return d }
const n = (x, w) => `${x} ${w}${x === 1 ? '' : 's'}`
const say = (id, t) => { document.getElementById(id).textContent = t }

document.getElementById('backup')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget; btn.disabled = true
  try {
    const { tables } = await api('/admin/api/backup'), out = { what: 'Glazed & Confused KC backup', made: new Date().toISOString(), tables: {} }
    for (const t of tables) {
      out.tables[t] = []
      for (let after = 0; after != null;) { say('backup-msg', `Saving ${t.replace('_', ' ')}…`); const d = await api(`/admin/api/backup?table=${t}&after=${after}`); out.tables[t].push(...d.rows); after = d.next }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' })); a.download = `gc-backup-${out.made.slice(0, 10)}.json`; a.click()
    say('backup-msg', `Done. ${n(out.tables.orders.length, 'order')}, ${n(out.tables.drops.length, 'drop')} and ${n(out.tables.photos.length, 'photo')} saved to your downloads.`)
  } catch (err) { say('backup-msg', `Backup didn't finish: ${err.message}`) }
  btn.disabled = false
})

document.getElementById('restore')?.addEventListener('change', async (e) => {
  const f = e.target.files[0]
  if (!f) return
  try {
    const b = JSON.parse(await f.text()), { tables } = await api('/admin/api/backup')
    if (!b.tables?.orders) throw new Error("that file isn't a backup from this website.")
    if (!confirm(`Put back anything missing from the backup made ${new Date(b.made).toLocaleString()}? Nothing here gets changed or deleted.`)) { e.target.value = ''; return }
    const added = {}
    for (const t of tables) {
      const rows = b.tables[t] ?? [], size = t === 'photos' ? 1 : 20
      added[t] = 0
      for (let i = 0; i < rows.length; i += size) { say('restore-msg', `Checking ${t.replace('_', ' ')}: ${i} of ${rows.length}`); added[t] += (await api('/admin/api/restore', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table: t, rows: rows.slice(i, i + size) }) })).added }
    }
    say('restore-msg', `Done. Added back ${n(added.orders, 'order')}, ${n(added.drops, 'drop')} and ${n(added.photos, 'photo')}. Everything else was already here.`)
  } catch (err) { say('restore-msg', `Restore stopped: ${err.message}`) }
  e.target.value = ''
})


// ---------- Order alerts on this phone ----------
async function orderAlerts() {
  const card = document.querySelector('[data-push]')
  if (!card) return
  const manage = card.dataset.push === 'manage', msg = card.querySelector('[data-push-msg]')
  const on = card.querySelector('[data-push-on]'), test = card.querySelector('[data-push-test]'), off = card.querySelector('[data-push-off]')
  const show = (isOn, text) => { msg.textContent = text; on.hidden = isOn; test.hidden = off.hidden = !isOn; card.hidden = !manage && isOn }
  const send = async (path, body) => {
    const r = await fetch(`/admin/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
    const j = await r.json().catch(() => ({}))
    if (!j.ok) throw new Error(j.error === 'signed_out' ? 'You got signed out. Sign in and try again.' : j.error || 'That didn\'t work. Try again.')
    return j
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    if (manage) msg.textContent = 'This browser can\'t do alerts. Open the dashboard in Chrome on your phone.'
    return
  }
  try {
    const reg = await navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin' })
    let sub = await reg.pushManager.getSubscription()
    if (sub && Notification.permission === 'granted') await send('push-on', sub.toJSON())
    else sub = null
    show(!!sub, sub ? 'Alerts are ON for this phone.' : 'Get a buzz when a new order comes in.')
    if (!manage) card.hidden = !!sub
    on.onclick = async () => {
      on.disabled = true
      try {
        if ((await Notification.requestPermission()) !== 'granted') throw new Error('Your phone blocked the alerts. Allow notifications for this site in Chrome settings, then try again.')
        const { key } = await (await fetch('/admin/api/push-key')).json()
        const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
        await navigator.serviceWorker.ready
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
        await send('push-on', sub.toJSON())
        await send('push-test')
        show(true, 'Alerts are ON. A test alert is on its way.')
        card.hidden = false
      } catch (e) { msg.textContent = /registration|push service|permission denied/i.test(e.message) ? 'This phone wouldn\'t turn alerts on. Check that notifications are allowed for Chrome, then try again.' : e.message }
      on.disabled = false
    }
    test.onclick = async () => {
      try { const r = await send('push-test'); msg.textContent = r.sent ? 'Test alert sent.' : 'The test didn\'t go. Turn alerts off, then on again.' } catch (e) { msg.textContent = e.message }
    }
    off.onclick = async () => {
      try { await send('push-off', { endpoint: sub.endpoint }); await sub.unsubscribe(); sub = null; show(false, 'Alerts are off for this phone.') } catch (e) { msg.textContent = e.message }
    }
  } catch (e) { if (manage) msg.textContent = e.message }
}
orderAlerts()
