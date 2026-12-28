// The weekly drop editor. Plain JavaScript on purpose: nothing to build, nothing to update.
const B = JSON.parse(document.getElementById('boot').textContent)
let D = B.data, rev = B.rev, dirty = false, warned = false
const root = document.getElementById('editor')
const h = (tag, a = {}, ...kids) => {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(a)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'value') e.value = v; else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v) }
  e.append(...kids.flat().filter((x) => x != null && x !== false)); return e
}
const touch = () => { dirty = true; warned = false; msg('Not saved yet'); top.replaceChildren(); document.activeElement?.closest?.('.step')?.classList.remove('bad') }
const msg = (t) => { const m = document.getElementById('bar-msg'); if (m) m.textContent = t }
const field = (label, input, hint) => h('label', { class: 'field' }, label, input, hint && h('small', {}, hint))
const text = (get, set, a = {}) => h('input', { value: get() ?? '', ...a, oninput: (e) => { set(e.target.value); touch(); a.after?.() } })
const check = (label, get, set, after) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: get(), onchange: (e) => { set(e.target.checked); touch(); after?.() } }), label)
// Things most weeks don't need stay folded, unless they're already filled in.
const fold = (title, open, ...kids) => h('details', { open: !!open }, h('summary', {}, title), h('div', { class: 'stack' }, kids))
const num = (v) => (v === '' ? null : Number(v))
const src = (p) => (!p ? '' : p.startsWith('/') ? p : `/img/${p}_fr.webp`)
const label = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '')
const existing = () => B.flavors.find((f) => f.no === D.flavorNo)

// ---------- 1. Flavor ----------
function flavorStep() {
  const pick = h('select', { id: 'f-pick', onchange: (e) => choose(e.target.value) }, h('option', { value: '' }, 'A brand-new flavor'), B.flavors.map((f) => h('option', { value: f.no }, `No. ${f.no}  ${f.name}`)))
  pick.value = existing() ? String(D.flavorNo) : ''
  const own = B.introduces && D.flavorNo === B.introduces
  return step(1, 'flavor', 'Flavor',
    own ? null : field('Which roll?', pick, 'Pick one you\'ve made before and the details fill in. New ones join the Confused Cast by themselves.'),
    h('div', { class: 'two' },
      field('Flavor name', text(() => D.name, (v) => { D.name = v }, { id: 'f-name', maxlength: 28, after: () => { document.getElementById('ed-title').textContent = D.name || 'New drop'; drawSwatches() } })),
      field('What is it?', text(() => D.aka, (v) => { D.aka = v }, { id: 'f-aka', maxlength: 50, placeholder: 'Cookies & cream cinnamon roll' }))),
    field('One-line description', h('textarea', { id: 'f-blurb', rows: 2, maxlength: 160, oninput: (e) => { D.blurb = e.target.value; touch() } }, D.blurb), 'Up to 160 letters. Say what it tastes like.'),
    field('Toppings, one per line', h('textarea', { id: 'f-build', rows: 4, oninput: (e) => { D.build = e.target.value.split('\n'); touch() } }, D.build.join('\n')), 'Up to 6. They show as little tags on the website.'),
    h('div', {}, h('b', {}, 'Allergens'), h('p', { class: 'muted' }, `Every roll already lists ${B.base.join(', ').toLowerCase()}. Tick anything else in this one:`),
      h('div', { class: 'chips' }, B.extra.map((a) => check(a, () => D.allergens.includes(a), (on) => { D.allergens = on ? [...D.allergens, a] : D.allergens.filter((x) => x !== a) }))),
      check('I checked this against the recipe and the labels', () => D.allergensChecked, (v) => { D.allergensChecked = v })),
    fold('Extras (optional)', false,
      field('Small tag (optional)', text(() => D.note, (v) => { D.note = v }, { id: 'f-note', maxlength: 30, placeholder: 'Back by request' }), 'Leave it empty for "This week only".'),
      existing() && !own ? check(`Also update its Confused Cast card (No. ${D.flavorNo})`, () => D.updateCast, (v) => { D.updateCast = v }) : null))
}
function choose(v) {
  const f = B.flavors.find((x) => String(x.no) === v)
  if (f) Object.assign(D, { flavorNo: f.no, name: f.name, aka: f.aka, blurb: f.blurb, build: [...f.build], photo: f.photo, allergens: [...f.allergens], accent: f.accent || D.accent, note: 'Back by request' })
  else Object.assign(D, { flavorNo: null, name: '', aka: '', blurb: '', build: [], photo: '', allergens: [], note: '' })
  D.allergensChecked = false; D.updateCast = false; touch(); draw()
}

// ---------- 2. Photos ----------
const files = {} // the original picture, so the crop can be changed again
function photoBox(key, fallback, name) {
  const box = h('div', { class: 'photo-row' }), input = h('input', { type: 'file', accept: 'image/*', id: `p-${key}`, onchange: (e) => { const f = e.target.files[0]; if (f) { files[key] = URL.createObjectURL(f); crop(files[key]) } } })
  const thumb = (el) => h('div', { class: 'thumbs' }, h('figure', {}, h('div', { class: 'sq' }, el), 'On the order form'))
  const show = () => {
    const s = src(D[key]) || fallback
    box.replaceChildren(h('div', { class: 'frame done' }, s ? h('img', { src: s, alt: `${name} photo` }) : h('span', { class: 'muted' }, 'No photo yet')),
      h('div', {}, field(s ? 'Change the photo' : 'Choose a photo', input), s && thumb(h('img', { src: s, alt: '' })),
        s && h('button', { type: 'button', class: 'alt small', onclick: () => crop(files[key] || s) }, 'Adjust the crop'),
        key === 'ogPhoto' && D.ogPhoto ? h('button', { type: 'button', class: 'alt small', onclick: () => { D.ogPhoto = ''; touch(); show() } }, 'Use the standard OG photo') : null))
  }
  const crop = (url) => {
    const img = new Image()
    img.onerror = () => { alert('This photo can\'t be opened here. On an iPhone, take a screenshot of it and use that, or set Settings > Camera > Formats to "Most Compatible".'); show() }
    img.onload = () => {
      const frame = h('div', { class: 'frame crop', tabindex: 0, 'aria-label': 'Drag to move the photo. Arrow keys work too.' }, img), sq = h('canvas', { width: 128, height: 128 }), zoom = h('input', { type: 'range', min: 1, max: 4, step: 0.01, value: 1, 'aria-label': 'Zoom' })
      const use = h('button', { type: 'button', class: 'go', onclick: () => save() }, 'Use this photo')
      box.replaceChildren(frame, h('div', {}, h('p', {}, h('b', {}, 'Drag the photo to line it up. '), 'What\'s in the frame is exactly what customers see.'), field('Zoom', zoom), thumb(sq), h('div', { class: 'acts' }, use, h('button', { type: 'button', class: 'alt', onclick: show }, 'Cancel'))))
      const W = frame.clientWidth, H = frame.clientHeight, base = Math.max(W / img.naturalWidth, H / img.naturalHeight)
      let z = 1, x = (W - img.naturalWidth * base) / 2, y = (H - img.naturalHeight * base) / 2
      const place = () => {
        const s = base * z, w = img.naturalWidth * s, hh = img.naturalHeight * s
        x = Math.min(0, Math.max(W - w, x)); y = Math.min(0, Math.max(H - hh, y))
        img.style.width = `${w}px`; img.style.height = `${hh}px`; img.style.transform = `translate(${x}px, ${y}px)`
        paint(sq, 128, 128, -x / s, (-y + (H - W) / 2) / s, W / s, W / s)
      }
      const paint = (c, w, hh, sx, sy, sw, sh) => { const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); g.imageSmoothingQuality = 'high'; g.drawImage(img, sx, sy, sw, sh, 0, 0, w, hh) }
      const zoomTo = (n, cx = W / 2, cy = H / 2) => { n = Math.min(4, Math.max(1, n)); x = cx - (cx - x) * (n / z); y = cy - (cy - y) * (n / z); z = n; zoom.value = z; place() }
      zoom.addEventListener('input', () => zoomTo(Number(zoom.value)))
      const pts = new Map(); let gap = 0
      frame.addEventListener('pointerdown', (e) => { frame.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); gap = 0 })
      frame.addEventListener('pointermove', (e) => {
        const p = pts.get(e.pointerId); if (!p) return
        if (pts.size === 1) { x += e.clientX - p[0]; y += e.clientY - p[1]; place() }
        pts.set(e.pointerId, [e.clientX, e.clientY])
        if (pts.size === 2) { const [a, b] = [...pts.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]), r = frame.getBoundingClientRect(); if (gap) zoomTo(z * (g / gap), (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); gap = g }
      })
      for (const ev of ['pointerup', 'pointercancel']) frame.addEventListener(ev, (e) => { pts.delete(e.pointerId); gap = 0 })
      frame.addEventListener('wheel', (e) => { e.preventDefault(); zoomTo(z * (e.deltaY < 0 ? 1.06 : 0.94)) }, { passive: false })
      frame.addEventListener('keydown', (e) => { const m = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key]; if (m) { e.preventDefault(); x += m[0]; y += m[1]; place() } })
      const save = async () => {
        use.disabled = true; use.textContent = 'Saving photo…'
        const c = h('canvas', { width: 880, height: 1100 }), s = base * z; paint(c, 880, 1100, -x / s, -y / s, W / s, H / s)
        let q = 0.86, data = ''
        do { data = c.toDataURL('image/jpeg', q).split(',')[1]; q -= 0.12 } while (data.length > 1200000 && q > 0.3)
        const r = await call('/admin/api/photo', { data, label: name })
        if (r.ok) { D[key] = r.path; touch(); show() } else { use.disabled = false; use.textContent = 'Use this photo'; alert(r.error) }
      }
      place()
      if (Math.min(img.naturalWidth, img.naturalHeight) < 600) use.after(h('p', { class: 'muted' }, 'Heads up: this photo is small and may look soft.'))
    }
    img.src = url; img.draggable = false; img.alt = ''
  }
  show(); return box
}
const photoStep = () => step(2, 'photo', 'Photo', h('p', { class: 'muted' }, 'A real photo of your roll. No faces, kids, work logos or home address in the picture.'), photoBox('photo', '', D.name || 'Weekly flavor'),
  h('details', {}, h('summary', {}, 'Change The OG photo (optional)'), h('p', { class: 'muted' }, 'It stays until you change it again.'), photoBox('ogPhoto', '/img/og_side_fr.webp', 'The OG')))

// ---------- 3. Color ----------
const sw = h('div', { class: 'swatches' })
const drawSwatches = () => sw.replaceChildren(...Object.entries(B.palette).map(([k, c]) => h('button', { type: 'button', class: 'sw', style: `background:${c.bg};color:${c.ink}`, 'aria-pressed': String(D.accent === k), onclick: () => { D.accent = k; touch(); drawSwatches() } }, D.name || 'Flavor', h('small', {}, c.label))))
const colorStep = () => { drawSwatches(); return step(3, 'color', 'Color of the week', h('p', { class: 'muted' }, 'The big panel behind this week\'s roll. All of these are your brand colors and easy to read.'), sw) }

// ---------- 4. Bake days ----------
const lim = (d, k, l, ph) => field(l, h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 500, value: d.limits[k] ?? '', placeholder: ph || 'none', 'data-lim': k, oninput: (e) => { d.limits[k] = num(e.target.value); touch() } }))
// A deadline typed in by hand moves with its bake day. The usual 8 PM the night before needs no help.
const moveDeadline = (d, to) => {
  if (!d.cutoff || !d.date || !to) return
  const x = new Date(`${d.cutoff.slice(0, 10)}T12:00:00Z`)
  x.setTime(x.getTime() + Date.parse(`${to}T12:00:00Z`) - Date.parse(`${d.date}T12:00:00Z`)); d.cutoff = `${x.toISOString().slice(0, 10)}${d.cutoff.slice(10)}`
}
function dayCard(d, i) {
  const redraw = () => card.replaceWith(dayCard(d, i))
  const card = h('div', { class: 'bday' },
    h('div', { class: 'bday-h' }, h('h3', {}, label(d.date) || `Bake day ${i + 1}`), h('button', { type: 'button', class: 'alt small', onclick: () => { D.days.splice(i, 1); touch(); draw('days') } }, 'Remove')),
    h('div', { class: 'stack' },
      field('Date', h('input', { type: 'date', value: d.date, onchange: (e) => { moveDeadline(d, e.target.value); d.date = e.target.value; touch(); redraw() } })),
      h('div', { class: 'chips' }, check('Pre-order only', () => d.preorderOnly, (v) => { d.preorderOnly = v }), check('I\'ll text them the spot and time', () => d.byText, (v) => { d.byText = v }, redraw)),
      d.byText ? h('p', { class: 'muted' }, 'Know the area and a rough time? Untick this and type them as a pickup spot, like "Lee\'s Summit" and "around 5 p.m." People order more easily when they can plan, and the site still says the exact spot comes by text.') : h('div', {}, h('b', {}, 'Pickup spots'), d.stops.map((s, j) => h('div', { class: 'stoprow' }, text(() => s.where, (v) => { s.where = v }, { placeholder: 'Lee\'s Summit', 'aria-label': 'Place', maxlength: 40 }), text(() => s.when, (v) => { s.when = v }, { placeholder: '9:30 a.m.', 'aria-label': 'Time', maxlength: 30 }), h('button', { type: 'button', class: 'alt', 'aria-label': 'Remove this spot', onclick: () => { d.stops.splice(j, 1); touch(); redraw() } }, '×'))),
        d.stops.length < 4 ? h('button', { type: 'button', class: 'alt small', onclick: () => { d.stops.push({ where: '', when: '' }); touch(); redraw() } }, 'Add a pickup spot') : null),
      h('div', {}, h('b', {}, 'How many are you baking?'), h('p', { class: 'muted' }, 'Fill in both flavors, so you can see what\'s left of each at pickup. The website stops selling when it hits these.'), h('div', { class: 'three' }, lim(d, 'flavor', D.name || 'Flavor'), lim(d, 'og', 'The OG'), lim(d, 'all', 'All rolls'))),
      fold(d.cutoff ? 'Order deadline' : 'Orders close at 8 PM the night before. Change it', d.cutoff, field('Orders close', h('input', { type: 'datetime-local', value: d.cutoff.replace(' ', 'T'), onchange: (e) => { d.cutoff = e.target.value.replace('T', ' '); touch() } }), 'Kansas City time. Empty = 8 PM the night before.'))))
  return card
}
const daysStep = () => step(4, 'days', 'Bake days', h('div', {}, D.days.map(dayCard)),
  D.days.length < 5 ? h('button', { type: 'button', class: 'alt', onclick: () => { const last = D.days[D.days.length - 1]; D.days.push({ date: '', preorderOnly: false, byText: false, stops: last ? last.stops.map((s) => ({ ...s })) : [{ where: '', when: '' }], limits: { all: null, flavor: null, og: null }, cutoff: '' }); touch(); draw('days') } }, 'Add a bake day') : null,
  fold('Take it off the website early or late (optional)', D.closes, field('Comes off', h('input', { type: 'datetime-local', value: D.closes.replace(' ', 'T'), onchange: (e) => { D.closes = e.target.value.replace('T', ' '); touch() } }), 'Kansas City time. Empty = 3 PM on the last bake day.')))

// ---------- 5. Prices ----------
function pricesStep() {
  const P = D.prices, box = (o, k, l) => h('td', {}, h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 500, step: 1, value: o[k], 'aria-label': l, oninput: (e) => { o[k] = num(e.target.value); touch(); show() } }))
  const line = () => `Prices: flavor $${P.flavor.one} / $${P.flavor.six} / $${P.flavor.twelve}, OG $${P.og.one} / $${P.og.six} / $${P.og.twelve}`, sum = h('summary', {}, line())
  // Flavor at the OG price: every roll counts together, so the mixed box price has nothing to do.
  const one = () => ['one', 'six', 'twelve'].every((k) => P.flavor[k] === P.og[k])
  const mixedRow = h('tr', {}, h('th', {}, 'Mixed box'), h('td', {}), box(P.mixed, 'six', 'Mixed, 6'), box(P.mixed, 'twelve', 'Mixed, 12'))
  const same = h('p', { class: 'muted', id: 'one-price' }, 'Same price for both, so any 6 or any 12 counts as a box. No mixed box price this week. The next drop goes back to your usual flavor price.')
  const show = () => { sum.textContent = line(); mixedRow.hidden = one(); same.hidden = !one() }
  show()
  return step(5, 'prices', 'Prices', h('p', { class: 'muted' }, 'Same as last time unless you change them. Orders you already have keep their old price.'),
    h('details', {}, sum, h('table', { class: 'price-t' }, h('thead', {}, h('tr', {}, h('td', {}), ['1', '6', '12'].map((x) => h('th', {}, x)))), h('tbody', {},
      h('tr', {}, h('th', {}, 'Flavor'), box(P.flavor, 'one', 'Flavor, 1'), box(P.flavor, 'six', 'Flavor, 6'), box(P.flavor, 'twelve', 'Flavor, 12')),
      h('tr', {}, h('th', {}, 'The OG'), box(P.og, 'one', 'OG, 1'), box(P.og, 'six', 'OG, 6'), box(P.og, 'twelve', 'OG, 12')),
      mixedRow)), same))
}

// ---------- 6. Publish ----------
// The Monday after your last bake day, so a new drop never cuts the current week short.
const nextMonday = () => { const d = new Date(`${B.after}T12:00:00Z`); do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() !== 1); return `${d.toISOString().slice(0, 10)}T12:00` }
let mode = B.state === 'scheduled' || B.after > B.today ? 'later' : 'now', at = B.state === 'scheduled' ? B.publishAt.replace(' ', 'T') : nextMonday()
function publishStep() {
  if (B.state === 'out') return step(6, 'publish', 'Publish changes', h('p', {}, 'This drop is on the website. Your changes go out the moment you publish. Orders you already have keep their flavor, price and pickup.'), h('button', { type: 'button', class: 'big go', id: 'publish', onclick: () => publish() }, 'Publish changes'))
  const when = h('input', { type: 'datetime-local', id: 'at', value: at, onchange: (e) => { at = e.target.value; mode = 'later'; warned = false; draw('publish') } })
  const radio = (v, l) => h('label', { class: 'radio' }, h('input', { type: 'radio', name: 'mode', checked: mode === v, onchange: () => { mode = v; warned = false; draw('publish') } }), l)
  return step(6, 'publish', 'Publish', h('div', {}, radio('now', 'Put it on the website now'), radio('later', 'Schedule it')), mode === 'later' ? field('Goes out', when, 'Kansas City time, wherever you are. It happens by itself.') : null,
    h('button', { type: 'button', class: 'big go', id: 'publish', onclick: () => publish() }, mode === 'now' ? 'Publish now' : B.state === 'scheduled' ? 'Save the schedule' : 'Schedule it'))
}

// ---------- Frame ----------
const step = (n, id, title, ...kids) => h('section', { class: 'card step', id: `step-${id}` }, h('h2', {}, h('span', {}, String(n)), title), h('div', { class: 'stack' }, kids))
const STEPS = { flavor: flavorStep, photo: photoStep, color: colorStep, days: daysStep, prices: pricesStep, publish: publishStep }
const top = h('div', { id: 'ed-top' })
function draw(only) {
  if (only) { document.getElementById(`step-${only}`).replaceWith(STEPS[only]()); return }
  const names = { draft: 'Draft, only you can see it', scheduled: `Scheduled for ${B.publishAt}`, out: 'On the website' }
  root.replaceChildren(h('div', { class: 'ed-head' }, h('h1', { id: 'ed-title' }, D.name || 'New drop'), h('span', { class: `pill ${B.state === 'draft' ? 'pending' : 'sent'}` }, names[B.state])),
    B.hasDraft ? h('p', { class: 'note' }, 'You have changes here that aren\'t published yet.') : '', top, ...Object.values(STEPS).map((f) => f()),
    h('div', { class: 'bar' }, h('button', { type: 'button', class: 'alt', id: 'save', onclick: () => save() }, 'Save draft'), h('button', { type: 'button', class: 'alt', id: 'preview', onclick: preview }, 'Preview'), h('button', { type: 'button', class: 'go', onclick: () => document.getElementById('step-publish').scrollIntoView({ behavior: 'smooth' }) }, 'Publish')),
    h('p', { class: 'bar-msg', id: 'bar-msg', role: 'status' }, dirty ? 'Not saved yet' : 'All saved'))
}

async function call(url, body) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (r.status === 401) return { ok: false, error: 'You were signed out. Your changes are still here: open the dashboard in a new tab, sign in, then come back and try again.' }
    return await r.json()
  } catch { return { ok: false, error: 'No connection. Your changes are still here. Try again in a moment.' } }
}
const problem = (title, list) => { top.replaceChildren(h('div', { class: 'flash bad problems', role: 'alert' }, title, list ? h('ul', {}, list.map((p) => h('li', {}, h('a', { href: `#step-${p.at}` }, p.msg)))) : '')); top.scrollIntoView({ block: 'start' }) }
async function save(quiet) {
  msg('Saving…')
  const r = await call(`/admin/api/drop/${B.id}/save`, { rev, data: D })
  if (!r.ok) { msg('Not saved'); problem(r.error); return false }
  rev = r.rev; dirty = false; msg(quiet ? '' : `${r.msg} (${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })})`); return true
}
async function preview() {
  const w = window.open('', '_blank') // opened right away so phones don't block it
  if (await save()) { if (w) w.location = `/admin/preview/${B.id}`; else location.href = `/admin/preview/${B.id}` } else w?.close()
}
async function publish() {
  const btn = document.getElementById('publish'); btn.disabled = true; msg('Publishing…')
  const r = await call(`/admin/api/drop/${B.id}/publish`, { rev, data: D, when: B.state === 'out' || mode === 'now' ? 'now' : at.replace('T', ' '), confirm: warned })
  btn.disabled = false
  if (r.rev) { rev = r.rev; dirty = false }
  if (r.ok) { dirty = false; location.href = `/admin/drops?flash=${encodeURIComponent(r.msg)}`; return }
  document.querySelectorAll('.step.bad').forEach((s) => s.classList.remove('bad')); msg('Not published')
  if (r.errors) { r.errors.forEach((e) => document.getElementById(`step-${e.at}`)?.classList.add('bad')); problem(`Not published yet. ${r.errors.length === 1 ? 'One thing' : `${r.errors.length} things`} to fix:`, r.errors); return }
  if (r.warnings) {
    top.replaceChildren(h('div', { class: 'warnbox', role: 'alert' }, h('b', {}, 'Before it goes out, check this:'), h('ul', {}, r.warnings.map((w) => h('li', {}, w))), h('div', { class: 'acts' }, h('button', { type: 'button', class: 'go', id: 'anyway', onclick: () => { warned = true; publish() } }, 'That\'s fine, publish'), h('button', { type: 'button', class: 'alt', onclick: () => top.replaceChildren() }, 'Go back and fix it'))))
    top.scrollIntoView({ block: 'start' }); return
  }
  problem(r.error)
}
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault() })
if (location.search.includes('flash=')) history.replaceState(null, '', location.pathname)
draw()
