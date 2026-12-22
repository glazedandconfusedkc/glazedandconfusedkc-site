// Small helpers for the dashboard: confirm questions, copy buttons, the week picker, backup and restore.
document.addEventListener('submit', (e) => { const q = e.target.dataset?.confirm; if (q && !confirm(q)) e.preventDefault() })
document.addEventListener('change', (e) => { if (e.target.matches('[data-go]')) e.target.form.submit() })
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]')
  if (!b) return
  const label = b.textContent
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied. Paste it in your texts' } catch { prompt('Copy this:', b.dataset.copy) }
  setTimeout(() => { b.textContent = label }, 2500)
})
if (location.search.includes('flash=')) { const u = new URL(location.href); u.searchParams.delete('flash'); history.replaceState(null, '', u) }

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
