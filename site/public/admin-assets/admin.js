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
if (location.search.includes('flash=')) { const u = new URL(location.href); for (const k of ['flash', 'undo', 'walk']) u.searchParams.delete(k); history.replaceState(null, '', u) }


// ---------- Orders: Google Voice ----------
// Google Voice can't be handed a message, so the text is copied first and Carlos pastes it.
// Someone he has confirmed before: open their chat. Someone new: open a blank message, where the number has to be typed or pasted.
const voiceUrl = (d) => `https://voice.google.com/u/0/messages?itemId=${'known' in d ? `t.%2B1${d.voice}` : 'draft'}`
const openVoice = async (d) => {
  let copied = true
  try { await navigator.clipboard.writeText(d.text) } catch { copied = false }
  // On an Android phone, ask the Google Voice app itself for a message to this number. If it can't, the website opens.
  if (/Android/i.test(navigator.userAgent)) location.href = `intent:+1${d.voice}#Intent;scheme=smsto;action=android.intent.action.SENDTO;package=com.google.android.apps.googlevoice;S.sms_body=${encodeURIComponent(d.text)};S.browser_fallback_url=${encodeURIComponent(voiceUrl(d))};end`
  else window.open(voiceUrl(d), 'gc-voice')
  return copied
}
const flash = (text, bad) => {
  document.querySelector('main > .flash')?.remove()
  const p = document.createElement('div'); p.className = `flash${bad ? ' bad' : ''}`; p.setAttribute('role', 'status'); p.textContent = text
  document.querySelector('main').prepend(p)
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-open-voice]')
  if (b) flash(await openVoice(b.dataset) ? 'Confirm text copied. Paste it in Google Voice.' : 'Google Voice is open, but the text didn\'t copy. Use "Copy confirm text".')
})
// Save a form in the background. keepalive: it still goes through if the phone switches to another app.
const save = async (f) => {
  try {
    const r = await fetch(f.action, { method: 'POST', headers: { 'x-background': '1' }, body: new URLSearchParams(new FormData(f)), keepalive: true })
    if (r.status === 401) return { ok: false, msg: 'NOT saved: you were signed out. Reload the page, sign in and try again.' }
    return await r.json()
  } catch { return { ok: false, msg: 'NOT saved: no connection. Try again before you send the text.' } }
}
// Confirm (or a cancel he said yes to): save, copy and open Google Voice from one tap.
document.addEventListener('submit', async (e) => {
  const f = e.target
  if (!f.matches('.o-acts form[data-voice]')) return
  e.preventDefault()
  const btn = f.querySelector('button'); btn.disabled = true
  const saving = save(f), copied = await openVoice(f.dataset), r = await saving
  if (!r.ok) { btn.disabled = false; flash(r.msg, true); return }
  const u = new URL(r.to, location.href)
  u.searchParams.set('flash', `${r.msg} ${copied ? 'Text copied: paste it in Google Voice.' : 'The text didn\'t copy, use "Copy confirm text".'}${'known' in f.dataset ? '' : ' New number? Use "Copy number" first.'}`)
  location.replace(u)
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
const walk = document.querySelector('.walk form')
if (walk) {
  const prices = JSON.parse(walk.dataset.prices), qty = ['qtyFlavor', 'qtyOg'].map((k) => walk.elements[k]), total = walk.querySelector('.w-total'), max = prices.length - 1
  const show = () => {
    const [f, o] = qty.map((i) => Math.min(max, Math.max(0, Math.floor(Number(i.value) || 0)))), n = f + o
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
  walk.addEventListener('change', (e) => { if (e.target.name === 'pickup') try { sessionStorage.setItem('gc-spot', e.target.value) } catch { /* not kept */ } })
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
