(function(){
var GC = window.GC;
if (/[?&]preview/.test(location.search)) { GC.days = ['Saturday (preview)']; GC.test = true; }

function h(tag, a){
  var e = document.createElement(tag), k, v, kids = Array.prototype.slice.call(arguments, 2);
  a = a || {};
  for (k in a){ v = a[k];
    if (k === 'class') e.className = v;
    else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  (function add(list){ for (var i = 0; i < list.length; i++){ var c = list[i];
    if (c == null || c === false) continue;
    if (Array.isArray(c)) add(c); else e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }})(kids);
  return e;
}
function $(s, r){ return (r || document).querySelector(s); }
function money(n){ return '$' + n; }
function capOf(g){ var c = GC.groups[g].cap; return (c === null || c === undefined || c === '') ? null : Number(c); }
function groupOpen(g){
  var G = GC.groups[g];
  if (g === 'po' && !G.enabled) return false;
  if (G.soldOut) return false;
  var c = capOf(g); if (c !== null && c <= 0) return false;
  return true;
}
function left(g, used){ var c = capOf(g); return c === null ? null : Math.max(0, c - (used || 0)); }

/* One word for where the drop stands: closed | open | low | out */
function status(){
  if (!GC.days.length) return {k:'closed', text:'Ordering is closed right now.', sub:'The next bake day is announced on Instagram and Facebook.'};
  var og = groupOpen('og'), cf = groupOpen('cf');
  if (!og && !cf) return {k:'out', text:'Sold out for this drop.', sub:'Follow us on Instagram for the next one. Good things come back around.'};
  var lows = [];
  [['og','OG'],['cf',GC.flavor.name]].forEach(function(p){
    var L = left(p[0]); if (L !== null && L > 0 && L <= GC.lowAt) lows.push('Only ' + L + ' ' + p[1] + ' left');
  });
  if (lows.length) return {k:'low', text:lows.join(' · '), sub:'Grab yours before they roll out.'};
  var c = capOf('cf'), c2 = capOf('og');
  if (c !== null || c2 !== null){
    var parts = [];
    if (c2 !== null) parts.push(c2 + ' OG left');
    if (c !== null) parts.push(c + ' ' + GC.flavor.name + ' left');
    return {k:'open', text:'Ordering is open · ' + parts.join(' · '), sub:''};
  }
  return {k:'open', text:'Ordering is open.', sub:''};
}

function fill(el, kids){ el.replaceChildren.apply(el, kids.filter(function(k){ return k != null && k !== false; })); }
window.GCU = {fill:fill, h:h, $:$, money:money, capOf:capOf, groupOpen:groupOpen, left:left, status:status};

/* mobile menu */
var side = $('.side'), btn = $('.menu-btn');
if (btn){ btn.addEventListener('click', function(){
  var o = side.classList.toggle('open'); btn.setAttribute('aria-expanded', o ? 'true' : 'false'); btn.textContent = o ? 'Close' : 'Menu';
}); }

/* footer allergen line */
var al = $('#foot-allergen');
if (al) al.textContent = 'Every roll contains wheat, milk and eggs.' + (GC.flavor.nuts ? ' ' + GC.flavor.name + ' also contains nuts (pecans).' : '') + ' Full ingredients and allergens are printed on each label.';

/* "This week's drop" card (home) */
var drop = $('#drop');
if (drop){
  var st = status(), f = GC.flavor;
  fill(drop, [
    h('p', {class:'eyebrow'}, 'This week’s drop'),
    f.photo ? h('div', {class:'photo'}, h('img', {src:f.photo, alt:f.name + ' cinnamon roll', loading:'lazy'})) : null,
    h('h3', null, f.name, ' ', f.nuts ? h('span', {class:'badge b-nut'}, 'Contains nuts') : null),
    h('p', null, f.desc),
    GC.days.length ? h('div', {class:'chips'}, GC.days.map(function(d){ return h('span', {class:'chip'}, d); })) : null,
    h('p', {class:'status ' + st.k}, st.text),
    st.sub ? h('p', {class:'note'}, st.sub) : null,
    h('div', {class:'row-btns'}, h('a', {class:'btn', href:'order.html'}, 'Get Rolling'), h('a', {class:'btn ghost', href:'menu.html'}, 'See the menu'))
  ]);
}

/* Home hero photo + gallery */
var ha = $('#hero-art');
if (ha && GC.hero){ fill(ha, [h('div', {class:'photo'}, h('img', {src:GC.hero, alt:'Glazed & Confused KC cinnamon rolls'}))]); }
var gal = $('#gallery');
if (gal && GC.gallery && GC.gallery.length){
  gal.hidden = false;
  gal.append.apply(gal, GC.gallery.map(function(p){ return h('div', {class:'photo'}, h('img', {src:p.src, alt:p.alt || '', loading:'lazy'})); }));
}
var hp = $('#hands-photo');
if (hp && GC.handsPhoto){ hp.hidden = false; hp.append(h('div', {class:'photo'}, h('img', {src:GC.handsPhoto, alt:'Carlos shaping cinnamon rolls by hand', loading:'lazy'}))); }

/* About page photo */
var cp = $('#carlos-photo');
if (cp && GC.carlosPhoto){
  cp.append(h('img', {src:GC.carlosPhoto, alt:'Carlos Perez, chef and founder of Glazed & Confused KC', loading:'lazy'}));
  cp.hidden = false; $('.about-top').classList.add('has-photo');
}

/* Menu page: fill flavor + photos + status */
var mf = $('#menu-flavor');
if (mf){
  var f2 = GC.flavor, has = !!f2.photo;
  mf.className = 'card item' + (has ? ' has-photo' : '');
  var body = h('div', null,
    h('p', {class:'eyebrow'}, 'Flavor of the week'),
    h('h3', null, f2.name, ' ', f2.nuts ? h('span', {class:'badge b-nut'}, 'Contains nuts') : null),
    h('p', {style:'margin:8px 0'}, f2.desc),
    h('div', {class:'price-list'}, h('div', null, h('span', null, 'Single'), h('span', null, '$6')), h('div', null, h('span', null, 'Half dozen'), h('span', null, '$32')), h('div', null, h('span', null, 'Dozen'), h('span', null, '$60'))));
  fill(mf, [body, has ? h('div', {class:'photo'}, h('img', {src:f2.photo, alt:f2.name + ' cinnamon roll', loading:'lazy'})) : null]);
}
var mo = $('#menu-og');
if (mo && GC.og.photo){
  mo.classList.add('has-photo');
  mo.append(h('div', {class:'photo'}, h('img', {src:GC.og.photo, alt:'The OG cinnamon roll', loading:'lazy'})));
}
var ms = $('#menu-status');
if (ms){ var s3 = status(); ms.className = 'status ' + s3.k; ms.textContent = s3.text; }
var mdesc = $('#menu-og-desc'); if (mdesc) mdesc.textContent = GC.og.desc;
var po = $('#menu-po');
if (po){ if (GC.groups.po.enabled){ po.hidden = false; $('#menu-po-desc').textContent = GC.po.desc; } }
})();
