(function(){
var GC = window.GC, U = window.GCU, h = U.h, $ = U.$, money = U.money;
var PRODUCTS = [
  {id:'og1',  g:{og:1},      price:5,  label:'Single'},
  {id:'og6',  g:{og:6},      price:25, label:'Half dozen'},
  {id:'og12', g:{og:12},     price:48, label:'Dozen'},
  {id:'cf1',  g:{cf:1},      price:6,  label:'Single'},
  {id:'cf6',  g:{cf:6},      price:32, label:'Half dozen'},
  {id:'cf12', g:{cf:12},     price:60, label:'Dozen'},
  {id:'mx6',  g:{og:3,cf:3}, price:29, label:'Half dozen mixed (3 OG + 3 flavor)'},
  {id:'mx12', g:{og:6,cf:6}, price:54, label:'Dozen mixed (6 OG + 6 flavor)'},
  {id:'po1',  g:{po:1},      price:8,  label:'Single'},
  {id:'po6',  g:{po:6},      price:42, label:'Half dozen'},
  {id:'po12', g:{po:12},     price:78, label:'Dozen'}
];
var cart = {}, day = '', pay = 'later', method = 'Venmo', result = null;
var isOpen = GC.days.length > 0;

function prod(id){ return PRODUCTS.filter(function(p){ return p.id === id; })[0]; }
function used(){
  var u = {og:0, cf:0, po:0}, id, p, g;
  for (id in cart){ if (!cart[id]) continue; p = prod(id); for (g in p.g) u[g] += p.g[g] * cart[id]; }
  return u;
}
function canAdd(id){
  if (!isOpen) return false;
  var p = prod(id), u = used(), g, c;
  for (g in p.g){
    if (!U.groupOpen(g)) return false;
    c = U.capOf(g);
    if (c !== null && u[g] + p.g[g] > c) return false;
  }
  return true;
}
function total(){ var t = 0, id; for (id in cart) t += (cart[id] || 0) * prod(id).price; return t; }
function count(){ var n = 0, id; for (id in cart) n += cart[id] || 0; return n; }

function productCard(title, desc, ids, g, badges, photo){
  var open = g ? U.groupOpen(g) : (U.groupOpen('og') && U.groupOpen('cf'));
  var bs = (badges || []).slice();
  if (!open && isOpen) bs.push(h('span', {class:'badge b-out'}, 'Sold out'));
  else if (g){
    var L = U.left(g, used()[g]);
    if (L !== null) bs.push(h('span', {class:'badge ' + (L <= GC.lowAt ? 'b-low' : 'b-left')}, (L <= GC.lowAt ? 'Only ' + L + ' left' : L + ' left')));
  }
  return h('div', {class:'card prod' + (open ? '' : ' off')},
    photo ? h('div', {class:'photo'}, h('img', {src:photo, alt:title, loading:'lazy'})) : null,
    h('h3', null, title, bs),
    desc ? h('p', {class:'d'}, desc) : null,
    ids.map(function(id){
      var p = prod(id), q = cart[id] || 0;
      return h('div', {class:'line'},
        h('div', null, h('div', null, p.label), h('div', {class:'p'}, money(p.price))),
        h('div', {class:'qty'},
          h('button', {type:'button', 'aria-label':'Remove one ' + p.label, disabled: q === 0, onclick:function(){ cart[id] = Math.max(0, q - 1); result = null; draw(); }}, '−'),
          h('output', null, String(q)),
          h('button', {type:'button', 'aria-label':'Add one ' + p.label, disabled: !canAdd(id), onclick:function(){ cart[id] = q + 1; result = null; draw(); }}, '+')));
    }));
}

function buildMsg(){
  var lines = [(GC.test ? '[TEST ORDER] ' : '') + 'Pre-order for Glazed & Confused KC:'], f = GC.flavor;
  PRODUCTS.forEach(function(p){ var q = cart[p.id]; if (!q) return;
    var name = p.id.indexOf('og') === 0 ? 'OG' : p.id.indexOf('cf') === 0 ? f.name : p.id.indexOf('po') === 0 ? 'Possessed' : 'Mixed';
    lines.push('- ' + q + ' x ' + name + ' ' + p.label.toLowerCase() + ' (' + money(q * p.price) + ')'); });
  lines.push('Total: ' + money(total()));
  lines.push('Bake day: ' + day);
  lines.push('Pickup: ' + $('#spot').value);
  lines.push('Payment: ' + (pay === 'now' ? 'Paying now with ' + method : 'Paying at pickup'));
  var note = $('#note').value.trim(); if (note) lines.push('Notes: ' + note);
  lines.push('Name: ' + $('#name').value.trim());
  lines.push('Phone: ' + $('#phone').value.trim());
  return lines.join('\n');
}

function draw(){
  var box = $('#cartbox'), f = GC.flavor, cards = [
    productCard('The OG', GC.og.desc, ['og1','og6','og12'], 'og', [], GC.og.photo),
    productCard(f.name, f.desc, ['cf1','cf6','cf12'], 'cf', f.nuts ? [h('span', {class:'badge b-nut'}, 'Contains nuts')] : [], f.photo),
    productCard('Mixed box', 'An even split of the OG and this week’s flavor.', ['mx6','mx12'], null)
  ];
  if (GC.groups.po.enabled) cards.push(productCard('The Possessed', GC.po.desc, ['po1','po6','po12'], 'po'));
  box.replaceChildren.apply(box, cards);
  $('#tot').textContent = money(total());
  $('#paynow').hidden = pay !== 'now';
  $('#resultcard').hidden = !result;
  var st = U.status(), s = $('#statusline');
  s.className = 'tag-closed status ' + st.k; U.fill(s, [st.text + (st.sub ? ' ' : ''), st.sub ? h('span', {class:'note', style:'font-weight:400'}, st.sub) : null]);
  $('#go').disabled = !isOpen;
}

function validate(){
  if (!isOpen) return 'Ordering is closed right now. The next bake day is announced on Instagram and Facebook.';
  if (!count()) return 'Add at least one roll to your order.';
  if (!day) return 'Pick a bake day.';
  if (!$('#name').value.trim()) return 'Add your name so I know whose order it is.';
  if ($('#phone').value.replace(/\D/g, '').length < 10) return 'Add a phone number I can text you at.';
  if (!$('#mo').checked) return 'Check the box to confirm you are in Missouri and picking up.';
  return '';
}

function copy(text, btn, src){
  var done = function(){ var o = btn.textContent; btn.textContent = 'Copied'; setTimeout(function(){ btn.textContent = o; }, 1500); };
  function sel(){ if (src){ var r = document.createRange(); r.selectNodeContents(src); var s = getSelection(); s.removeAllRanges(); s.addRange(r); } }
  try { navigator.clipboard.writeText(text).then(done, sel); } catch(e){ sel(); }
}

function showResult(ok, m){
  var rc = $('#resultcard'), kids, msgEl = h('div', {class:'msg'}, m);
  rc.className = 'card result ' + (ok ? 'done' : 'send');
  if (ok){
    kids = [h('h2', null, 'Order sent!'),
      h('p', null, 'Thank you! I will text you at ', h('b', null, $('#phone').value.trim()), ' to confirm your pickup time and spot. Your order is not locked in until I text back.'),
      msgEl];
  } else {
    var sms = h('a', {class:'btn', href:'sms:' + GC.phoneTxt + '?&body=' + encodeURIComponent(m)}, 'Open Messages');
    var cb = h('button', {type:'button', class:'btn ghost', onclick:function(){ copy(m, cb, msgEl); }}, 'Copy order text');
    kids = [h('h2', null, 'One more step: text it to me'),
      h('p', null, 'The order form had a hiccup. Please text this order to ', h('b', null, GC.phoneShow), ' and I will confirm.'),
      msgEl, h('div', {class:'acts'}, cb, sms)];
  }
  rc.replaceChildren.apply(rc, kids);
  result = ok ? 'ok' : 'fail';
  draw();
  rc.scrollIntoView({behavior:'smooth', block:'start'});
}

function submitOrder(btn, err){
  var e = validate(); err.textContent = e; if (e) return;
  if ($('#hp').value) { showResult(true, buildMsg()); return; }
  var m = buildMsg(), nm = $('#name').value.trim();
  btn.disabled = true; var label = btn.textContent; btn.textContent = 'Sending...';
  function fail(){ btn.disabled = false; btn.textContent = label; showResult(false, m); }
  if (!GC.accessKey || GC.accessKey.indexOf('PASTE') === 0) { fail(); return; }
  fetch('https://api.web3forms.com/submit', {
    method:'POST',
    headers:{'Content-Type':'application/json', 'Accept':'application/json'},
    body: JSON.stringify({
      access_key: GC.accessKey,
      subject: (GC.test ? '[TEST] ' : '') + 'New order: ' + nm + ' (' + money(total()) + ')',
      from_name: 'Glazed & Confused KC site',
      name: nm, phone: $('#phone').value.trim(), message: m
    })
  }).then(function(r){ return r.json(); }).then(function(j){
    btn.disabled = false; btn.textContent = label;
    if (j && j.success) showResult(true, m); else fail();
  }).catch(fail);
}

function build(){
  var root = $('#orderform');
  /* U.fill replaces children; the form root starts empty so this is safe */
  var dayBox = h('div', {class:'days', role:'radiogroup', 'aria-label':'Bake day'});
  GC.days.forEach(function(d){
    dayBox.append(h('label', {class:'dchip'}, h('input', {type:'radio', name:'day', value:d, onchange:function(){ day = d; result = null; draw(); }}), h('span', null, d)));
  });
  if (GC.days.length === 1){ day = GC.days[0]; dayBox.querySelector('input').checked = true; }

  var payBox = h('div', {class:'pay'},
    h('label', {class:'opt'}, h('input', {type:'radio', name:'pay', value:'later', checked:true, onchange:function(){ pay = 'later'; result = null; draw(); }}), h('span', null, h('b', null, 'Pay at pickup'), h('small', null, 'Cash, Venmo, Cash App or Zelle when you grab your rolls.'))),
    h('label', {class:'opt'}, h('input', {type:'radio', name:'pay', value:'now', onchange:function(){ pay = 'now'; result = null; draw(); }}), h('span', null, h('b', null, 'Pay now'), h('small', null, 'Send it before pickup so your order is locked in.'))));
  var handles = h('div', {class:'handles', id:'paynow', hidden:true},
    h('p', {class:'note'}, 'Put your name in the payment note.'),
    [['Venmo','@Carlos-Perez-1967','https://venmo.com/Carlos-Perez-1967'], ['Cash App','$perezoso17','https://cash.app/$perezoso17'], ['Zelle','(816) 585-9617 (Carlos A Perez)', null]].map(function(r){
      var cc = h('code', null, r[1]);
      var b = h('button', {type:'button', class:'btn ghost small', onclick:function(){ method = r[0]; var t = (r[0] === 'Zelle') ? '8165859617' : r[1]; copy(t, b, cc); }}, 'Copy');
      return h('div', {class:'h'}, h('label', {class:'chk'}, h('input', {type:'radio', name:'meth', checked: r[0] === 'Venmo', onchange:function(){ method = r[0]; result = null; }}), r[0]), cc, r[2] ? h('a', {class:'btn ghost small', href:r[2], target:'_blank', rel:'noopener'}, 'Open') : null, b);
    }));
  payBox.append(handles);

  var err = h('p', {class:'err', role:'alert', id:'err'});
  var go = h('button', {type:'button', class:'btn', id:'go', onclick:function(){ submitOrder(go, err); }}, 'Place my pre-order');

  U.fill(root, [
    GC.test ? h('div', {class:'preview-bar'}, h('b', null, 'Preview mode. '), 'This is how ordering looks when a bake day is open. Orders sent from here arrive in the inbox marked TEST.') : null,
    h('p', {id:'statusline'}),
    h('section', {class:'sec'}, h('p', {class:'stepno'}, 'Step 1'), h('h2', null, 'Pick a bake day'), isOpen ? dayBox : h('p', {class:'note'}, 'No bake day is open right now. Ordering opens when the next one is announced.')),
    h('section', {class:'sec'}, h('p', {class:'stepno'}, 'Step 2'), h('h2', null, 'Build your order'), h('div', {id:'cartbox', style:'display:flex;flex-direction:column;gap:14px'}),
      h('div', {class:'total'}, h('span', null, 'Total'), h('output', {id:'tot'}, '$0'))),
    h('section', {class:'sec'}, h('p', {class:'stepno'}, 'Step 3'), h('h2', null, 'Your details'),
      h('label', {class:'f'}, 'Name', h('input', {type:'text', id:'name', autocomplete:'name'})),
      h('label', {class:'f'}, 'Phone number (I text you to confirm)', h('input', {type:'tel', id:'phone', autocomplete:'tel', inputmode:'tel'})),
      h('label', {class:'f'}, 'Pickup spot', h('select', {id:'spot'}, h('option', null, 'Lee’s Summit'), h('option', null, 'Downtown KC'), h('option', null, 'Not sure, text me'))),
      h('label', {class:'f'}, 'Notes (optional)', h('textarea', {id:'note', placeholder:'Best times to pick up, questions, anything I should know'})),
      h('div', {class:'hp', 'aria-hidden':'true'}, h('label', null, 'Leave this empty', h('input', {type:'text', id:'hp', tabindex:'-1', autocomplete:'off'})))),
    h('section', {class:'sec'}, h('p', {class:'stepno'}, 'Step 4'), h('h2', null, 'Payment'), payBox,
      h('label', {class:'chk'}, h('input', {type:'checkbox', id:'mo'}), 'I am in Missouri and will pick up my order.'),
      err, go),
    h('section', {id:'resultcard', hidden:true})
  ].map(function(x){ return x; }));
  draw();
}
build();
})();
