/* ห้องปฏิบัติการวงจรนิวเมติกส์ — main app
   อ่านข้อมูลอุปกรณ์ทั้งหมดจาก data/devices.json (หรือข้อมูลร่างจากหน้าหลังบ้าน)
   แล้วสร้างหน้าแรก หน้าความรู้ และหน้าวาดวงจร */
(async () => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

/* ---------- load data ---------- */
let DATA = null, draft = false;
try {
  if (localStorage.getItem('pn-preview') === '1' && localStorage.getItem('pn-draft')) {
    DATA = JSON.parse(localStorage.getItem('pn-draft')); draft = true;
  }
} catch (e) {}
if (!DATA) {
  try {
    const r = await fetch('data/devices.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    DATA = await r.json();
  } catch (e) {
    const el = $('loadErr'); el.hidden = false;
    el.innerHTML = '<h2>โหลดข้อมูลอุปกรณ์ไม่ได้</h2><p>ต้องเปิดเว็บผ่านเว็บเซิร์ฟเวอร์ (เช่น GitHub Pages หรือคำสั่ง <code>python -m http.server</code>) ไม่ใช่ดับเบิลคลิกเปิดไฟล์ index.html โดยตรง ดูวิธีใน README.md</p>';
    document.querySelectorAll('section,main').forEach(s => s.style.display = 'none');
    return;
  }
}
if (draft) { $('draftBar').hidden = false; $('bExitDraft').onclick = () => { try { localStorage.removeItem('pn-preview'); } catch (e) {} location.reload(); }; }

const LIST = DATA.devices;
const DEV = Object.fromEntries(LIST.map(d => [d.id, d]));
const B = t => DEV[t]?.behavior || 'none';
const isV32 = t => ['v32push', 'v32roller', 'v32pilot'].includes(B(t));
const isCyl = t => ['cyl1', 'cyl2'].includes(B(t));
const LAB = LIST.filter(d => d.behavior && d.behavior !== 'none').map(d => d.id);

/* ---------- geometry ---------- */
const TOP = 20, RD = 100, WW = 1800, WH = 1200;
const TOUCH = matchMedia('(pointer: coarse)').matches;
const svg = $('cv'), layer = $('layer'), wrap = $('wrap');
let mode = 'sym', zoom = 1, comps = [], tubes = [], sel = null, conn = null, mouse = { x: 0, y: 0 }, drag = null, nid = 1, hist = [];

function spot(t, view, id, i) {               // port position in image pixels, with a fallback for ports not placed yet
  const V = DEV[t][view], q = V.ports && V.ports[id];
  if (q) return q;
  const n = DEV[t].ports.length; return [V.w * (i + 1) / (n + 1), V.h, 'd'];
}
/* ก้านสูบ: กำหนดด้วย 2 จุดบนรูป rod = {tip: x ปลายก้าน, body: x จุดที่ก้านออกจากตัวกระบอก}
   ถ้า tip < body ก้านยื่นไปทางซ้าย ถ้า tip > body ก้านยื่นไปทางขวา ใช้ได้กับรูปกระบอกสูบทุกแบบ */
function rodOf(t, view) {
  const V = DEV[t][view], r = V && V.rod;
  if (!isCyl(t) || !r || r.tip == null || r.body == null || (r.tip === r.body && !r.synth)) return null;
  const cs = view === 'symbol' && r.cs;
  return { tip: r.tip, body: r.body, y: r.y ?? V.h / 2, left: r.synth ? r.side === 'l' : r.tip < r.body, synth: !!r.synth, thick: r.thick || V.h * .25, cs, travel: view === 'real' ? RD : cs ? Math.max(0, cs.left ? -cs.s1 : cs.s1) : (r.travel || Math.round(V.w * .3)) };
}
const useMove = t => { const a = DEV[t].symbol.anim; return isCyl(t) && a && a.move; };
function rgeo(t) { const R = DEV[t].real, k = (R.width || 160) / R.w, r = rodOf(t, 'real'), o = r && r.left ? RD : 0; return { k, o, w: R.w * k + (r ? RD : 0), h: TOP + R.h * k + 24 }; }
function symOff(t) { const r = !useMove(t) && rodOf(t, 'symbol'); return r && r.left ? r.travel : 0; }
function sgeo(t) { const S = DEV[t].symbol, s = S.scale || 1, a = S.anim || {}, r = !useMove(t) && rodOf(t, 'symbol'); return { s, w: (S.w + (a.extra || (r ? r.travel : 0))) * s, h: S.h * s + (isCyl(t) && !useMove(t) && !r ? 10 * s : 0) }; }
function box(t) { if (mode === 'sym') { const g = sgeo(t); return { w: g.w, h: g.h }; } const g = rgeo(t); return { w: g.w, h: g.h }; }
function portList(c) {
  const t = c.type;
  if (mode === 'sym') { const s = sgeo(t).s, off = symOff(t); return DEV[t].ports.map((p, i) => { const q = spot(t, 'symbol', p.id, i); return { ...p, x: (q[0] + off) * s, y: q[1] * s, d: q[2] }; }); }
  const g = rgeo(t);
  return DEV[t].ports.map((p, i) => { const q = spot(t, 'real', p.id, i); return { ...p, x: g.o + q[0] * g.k, y: TOP + q[1] * g.k, d: q[2] }; });
}
/* each device keeps its own position in each view */
function P0(c) { return mode === 'sym' ? { x: c.x, y: c.y } : { x: c.rx ?? c.x, y: c.ry ?? c.y }; }
function setP(c, x, y) { if (mode === 'sym') { c.x = x; c.y = y; } else { c.rx = x; c.ry = y; } }
function portXY(c, id) { const p = portList(c).find(q => q.id === id), o = P0(c); return { x: o.x + p.x, y: o.y + p.y, d: p.d }; }
function placeRoller(r) {
  const L = r.link && byId(r.link.c); if (!L) return;
  const g = rgeo(L.type), lx = L.rx ?? L.x, ly = L.ry ?? L.y, tip = lx + realRodX(L.type, r.link.p === 'a1' ? 1 : 0), rd = rodOf(L.type, 'real');
  const away = (rd && !rd.left ? 1 : -1) * (r.link.p === 'a1' ? 60 : 0);
  r.rx = Math.round(tip - 16 + away); r.ry = Math.round(ly + g.h + 6);
}

/* image defs: symbol and real images, masks for the moving parts of symbols */
function rect(r) { return `<rect x="${r[0]}" y="${r[1]}" width="${r[2] - r[0]}" height="${r[3] - r[1]}"/>`; }
function defs() {
  let d = '';
  for (const t of LAB) {
    const S = DEV[t].symbol, R = DEV[t].real, a = S.anim || {};
    d += `<image id="sy-${t}" href="${esc(S.img)}" width="${S.w}" height="${S.h}"/><image id="re-${t}" href="${esc(R.img)}" width="${R.w}" height="${R.h}"/>`;
    const cs = S.rod && S.rod.cs && !(a.move && isCyl(t));
    if (cs) {                                  // ช่องในกระบอก (ลูกสูบ+ก้าน) เลื่อน ผนังกระบอกอยู่กับที่
      const c = S.rod.cs, hole = c.left ? [0, c.y0 + 2, c.cap - 1, c.y1 - 1] : [c.cap + 2, c.y0 + 2, S.w, c.y1 - 1], view = c.left ? [-4000, c.y0 + 2, c.cap - 1, c.y1 - 1] : [c.cap + 2, c.y0 + 2, S.w + 4000, c.y1 - 1], wl = (c.wl ?? c.bw) - 2, wr = (c.wr ?? c.bw) + 3, wall = [wl, c.y0 + 2, wr, c.y1 - 1];
      d += `<mask id="mc-${t}" maskUnits="userSpaceOnUse" x="0" y="0" width="${S.w}" height="${S.h}"><rect width="${S.w}" height="${S.h}" fill="#fff"/>${rect(hole).replace('/>', ' fill="#000"/>')}</mask><clipPath id="cm-${t}">${rect(view)}</clipPath><mask id="mi-${t}" maskUnits="userSpaceOnUse" x="-4000" y="0" width="${S.w + 8000}" height="${S.h}">${rect(hole).replace('/>', ' fill="#fff"/>')}${[[wl, c.y0, wr, (c.r0 ?? c.y0) - 1], [wl, (c.r0 ?? c.y0) + 3, wr, (c.r1 ?? c.y1) - 2], [wl, (c.r1 ?? c.y1) + 2, wr, c.y1 + 1]].filter(r => r[3] > r[1]).map(r => rect(r).replace('/>', ' fill="#000"/>')).join('')}</mask><clipPath id="cw-${t}">${rect(wall)}</clipPath>`;
    }
    const mv = a.band ? [a.band] : (a.move || []);
    if (!mv.length) continue;
    const holes = mv.concat(a.squeeze ? [a.squeeze] : [], a.cover ? [a.cover] : []).map(r => rect(r).replace('/>', ' fill="#000"/>')).join('');
    d += `<mask id="ms-${t}" maskUnits="userSpaceOnUse" x="0" y="0" width="${S.w}" height="${S.h}"><rect width="${S.w}" height="${S.h}" fill="#fff"/>${holes}</mask>`;
    mv.forEach((r, i) => { d += `<clipPath id="cl-${t}-${i}">${rect(r)}</clipPath>`; });
  }
  d += '<linearGradient id="chrome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8d969e"/><stop offset=".35" stop-color="#f3f5f7"/><stop offset=".6" stop-color="#c9cfd5"/><stop offset="1" stop-color="#7d868e"/></linearGradient>';
  $('defs').insertAdjacentHTML('beforeend', d);
}

/* ---------- model ---------- */
const byId = id => comps.find(c => c.id === id);
function label(t) {
  const ls = comps.map(c => c.label); let n = 1;
  if (isCyl(t)) { while (ls.includes(n + 'A1')) n++; return n + 'A1'; }
  const pre = DEV[t].prefix || 'X'; while (ls.includes(pre + n)) n++; return pre + n;
}
function add(t, x, y, extra) {
  const c = Object.assign({ id: 'c' + (nid++), type: t, x: Math.round(x), y: Math.round(y), rx: Math.round(x), ry: Math.round(y), label: label(t), on: ['source', 'manifold'].includes(B(t)), act: false, hold: false, latch: false, st: 'B', pos: 0, f: 50, link: null }, extra || {});
  comps.push(c);
  if (B(t) === 'v32roller' && !c.link) { const cy = comps.find(o => isCyl(o.type)); if (cy) { const has1 = comps.some(o => o !== c && o.link && o.link.c === cy.id && o.link.p === 'a1'); c.link = { c: cy.id, p: has1 ? 'a0' : 'a1' }; placeRoller(c); } }
  if (isCyl(t)) { let n = 0; for (const o of comps) if (B(o.type) === 'v32roller' && !o.link) { o.link = { c: c.id, p: n++ % 2 ? 'a0' : 'a1' }; placeRoller(o); } }
  return c;
}
function snap() { hist.push(JSON.stringify(save())); if (hist.length > 60) hist.shift(); }
function save() { return { comps: comps.map(c => ({ id: c.id, type: c.type, x: c.x, y: c.y, rx: c.rx, ry: c.ry, label: c.label, on: c.on, latch: c.latch, f: c.f, link: c.link, st: c.st })), tubes }; }
function load(o) {
  comps = []; tubes = []; sel = null; conn = null;
  for (const c of o.comps) if (DEV[c.type]) comps.push(Object.assign({ act: false, hold: false, pos: 0 }, c));
  tubes = o.tubes.filter(t => byId(t.a.split(':')[0]) && byId(t.b.split(':')[0]));
  nid = 1 + Math.max(0, ...comps.map(c => +c.id.slice(1) || 0));
  info();
}

/* ---------- simulation ---------- */
let P = {}, leaks = new Set(), warns = [];
function solve() {
  const par = {}; const f = k => { while (par[k] !== k) k = par[k] = par[par[k]]; return k; };
  for (const c of comps) for (const p of DEV[c.type].ports) par[c.id + ':' + p.id] = c.id + ':' + p.id;
  for (const t of tubes) if (par[t.a] && par[t.b]) par[f(t.a)] = f(t.b);
  for (let it = 0; it < 6; it++) {
    const pr = {}, edges = [];
    for (const c of comps) {
      const b = B(c.type), k = p => f(c.id + ':' + p), two = (a, z, w = 1) => { if (par[c.id + ':' + a] && par[c.id + ':' + z]) edges.push([k(a), k(z), w], [k(z), k(a), 1]); };
      if (b === 'source' && c.on) for (const p of DEV[c.type].ports) pr[k(p.id)] = 1;
      if (b === 'pass') two('1', '2');
      if (b === 'manifold' && c.on) for (const p of DEV[c.type].ports) if (p.id !== 'in') two('in', p.id);
      if (b === 'flow') two('1', '2', c.f / 100);
      if (isV32(c.type) && c.act) two('1', '2');
      if (b === 'v52') two('1', c.st === 'A' ? '4' : '2');
    }
    let ch = true, n = 0;
    while (ch && n++ < 60) { ch = false; for (const [a, z, w] of edges) { const v = Math.min(pr[a] || 0, w); if (v > (pr[z] || 0)) { pr[z] = v; ch = true; } } }
    P = {}; for (const k in par) P[k] = pr[f(k)] || 0;
    let changed = false;
    for (const c of comps) {
      const b = B(c.type); let a = c.act;
      if (b === 'v32push') a = c.hold;
      if (b === 'v32roller') { const L = c.link && byId(c.link.c); a = c.hold || (!!L && (c.link.p === 'a1' ? L.pos > .985 : L.pos < .015)); }
      if (b === 'v32pilot') a = P[c.id + ':12'] > 0;
      if (a !== c.act) { c.act = a; changed = true; }
      if (b === 'v52') { const p14 = P[c.id + ':14'] > 0, p12 = P[c.id + ':12'] > 0; const s = p14 && !p12 ? 'A' : p12 && !p14 ? 'B' : c.st; if (s !== c.st) { c.st = s; changed = true; } }
    }
    if (!changed) break;
  }
  leaks = new Set(); warns = [];
  const tubed = new Set(tubes.flatMap(t => [t.a, t.b]));
  for (const c of comps) for (const p of DEV[c.type].ports) { const k = c.id + ':' + p.id; if (P[k] > 0 && !tubed.has(k) && !p.ex && !p.seal) leaks.add(k); }
  if (leaks.size) warns.push('มีลมรั่วออกจากรูที่ไม่ได้ต่อท่อ (' + [...leaks].map(k => { const [c, p] = k.split(':'); return byId(c).label + '/' + p; }).join(', ') + ')');
  for (const c of comps) if (B(c.type) === 'v52' && P[c.id + ':14'] > 0 && P[c.id + ':12'] > 0) warns.push(c.label + ': มีลมที่ 14 และ 12 พร้อมกัน วาล์วจึงไม่สลับกลับ (สัญญาณซ้อน) แก้โดยปล่อยปุ่มก่อนก้านชนลิมิต หรือต่อลิมิต a0 อนุกรมกับปุ่มเริ่ม แบบวงจรตัวอย่างที่ 3');
  for (const c of comps) if (B(c.type) === 'v32roller' && !(c.link && byId(c.link.c))) warns.push(c.label + ': ยังไม่ได้ตั้งว่าลูกกลิ้งถูกกดที่ปลายก้านสูบตัวไหน คลิกที่วาล์วแล้วเลือกที่แผงด้านขวา');
  if (comps.some(c => B(c.type) === 'source') && !comps.some(c => c.type === 'frl')) warns.push('ควรต่อชุดปรับปรุงคุณภาพลม (FRL) ถัดจากถังลมก่อนเข้าวาล์ว');
}
function tick(dt) {
  for (const c of comps) {
    const b = B(c.type);
    if (b === 'cyl1') { const p = P[c.id + ':1']; c.pos = p > 0 ? Math.min(1, c.pos + dt * 1.1 * Math.min(1, p * 2)) : Math.max(0, c.pos - dt * 1.4); }
    if (b === 'cyl2') { const a = P[c.id + ':A'], z = P[c.id + ':B']; if (a > 0 && !z) c.pos = Math.min(1, c.pos + dt * 1.1 * Math.min(1, a * 2)); else if (z > 0 && !a) c.pos = Math.max(0, c.pos - dt * 1.1 * Math.min(1, z * 2)); }
  }
}

/* ---------- drawing: symbol view (uploaded symbol images, moving parts slide) ---------- */
function symImg(c) {
  const t = c.type, S = DEV[t].symbol, a = S.anim || {};
  const ln = (x1, x2, y) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#000" stroke-width="2"/>`;
  if (a.band) {
    const on = B(t) === 'v52' ? c.st === 'A' : c.act, s = on ? a.shift : 0;
    let g = `<use href="#sy-${t}" mask="url(#ms-${t})"/><g transform="translate(${s},0)"><g clip-path="url(#cl-${t}-0)"><use href="#sy-${t}"/></g></g>`;
    for (const [x1, x2, y] of a.lines || []) g += ln(x1, x2 + s, y);
    if (a.tail) g += ln(a.tail[0] + s, a.tail[1], a.tail[2]) + `<circle cx="${a.tail[1] + 6}" cy="${a.tail[2]}" r="6" fill="#fff" stroke="#000" stroke-width="2"/>`;
    return g;
  }
  if (a.move && isCyl(t)) {
    const d = (a.dmax || 0) * c.pos;
    const sl = (sx, sy, sw, sh, X, W) => `<svg x="${X}" y="${sy}" width="${Math.max(0, W)}" height="${sh}" viewBox="${sx} ${sy} ${sw} ${sh}" preserveAspectRatio="none"><use href="#sy-${t}"/></svg>`;
    let g = `<use href="#sy-${t}" mask="url(#ms-${t})"/><g transform="translate(${d},0)">${a.move.map((r, i) => `<g clip-path="url(#cl-${t}-${i})"><use href="#sy-${t}"/></g>`).join('')}</g>`;
    if (a.squeeze) { const [x0, y0, x1, y1] = a.squeeze; g += sl(x0, y0, x1 - x0, y1 - y0, x0 + d, x1 - x0 - d); }
    if (a.fill && d > 0) { const [x0, y0, x1, y1, at] = a.fill; g += sl(x0, y0, x1 - x0, y1 - y0, at, d); }
    return g;
  }
  const rd = isCyl(t) && rodOf(t, 'symbol');
  if (rd && rd.cs) {                          // ลูกสูบและก้านเลื่อนพร้อมกัน ผนังกระบอกอยู่กับที่
    const cc = rd.cs, s = cc.s0 + (cc.s1 - cc.s0) * c.pos;
    if (cc.spring) {                           // ลูกสูบเลื่อน สปริงหด ก้านยื่น ผนังอยู่กับที่
      const Y0 = cc.y0 + 2, Y1 = cc.y1 - 1, Hh = Y1 - Y0, L = cc.left;
      const box = (x0, x1) => `<rect x="${Math.min(x0, x1)}" y="${Y0}" width="${Math.abs(x1 - x0)}" height="${Hh}"/>`;
      const sl = (sx, sw, X, w, y0 = Y0, hh = Hh) => w > 0.5 ? `<svg x="${X}" y="${y0}" width="${w}" height="${hh}" viewBox="${sx} ${y0} ${sw} ${hh}" preserveAspectRatio="none"><use href="#sy-${t}"/></svg>` : '';
      let g = `<use href="#sy-${t}" mask="url(#mc-${t})"/>`;
      if (!L) {
        const pe = cc.p1 + 1, w0 = (cc.wl ?? cc.bw) - 2;
        g += `<g clip-path="url(#cm-${t})"><g transform="translate(${s},0)"><svg overflow="visible"><defs><clipPath id="cp-${c.id}">${box(cc.cap + 2, pe)}</clipPath></defs><g clip-path="url(#cp-${c.id})"><use href="#sy-${t}"/></g></svg></g></g>`;
        g += sl(pe, w0 - pe, pe + s, w0 - pe - s);
        g += `<g transform="translate(${s},0)"><svg overflow="visible"><defs><clipPath id="co-${c.id}">${box(w0, S.w + 4000)}</clipPath></defs><g clip-path="url(#co-${c.id})"><use href="#sy-${t}" mask="url(#mi-${t})"/></g></svg></g>`;
        if (s > 0) g += sl((cc.wr ?? cc.bw) + 4, 5, w0, s + 1, cc.r0 - 1, cc.r1 - cc.r0 + 3);
      } else {
        const pe = cc.p0 - 1, w0 = (cc.wr ?? cc.bw) + 3;
        g += `<g clip-path="url(#cm-${t})"><g transform="translate(${s},0)"><svg overflow="visible"><defs><clipPath id="cp-${c.id}">${box(pe, cc.cap - 1)}</clipPath></defs><g clip-path="url(#cp-${c.id})"><use href="#sy-${t}"/></g></svg></g></g>`;
        g += sl(w0, pe - w0, w0, pe + s - w0);
        g += `<g transform="translate(${s},0)"><svg overflow="visible"><defs><clipPath id="co-${c.id}">${box(-4000, w0)}</clipPath></defs><g clip-path="url(#co-${c.id})"><use href="#sy-${t}" mask="url(#mi-${t})"/></g></svg></g>`;
        if (s < 0) g += sl((cc.wl ?? cc.bw) - 9, 5, w0 + s - 1, -s + 1, cc.r0 - 1, cc.r1 - cc.r0 + 3);
      }
      g += `<g clip-path="url(#cw-${t})"><use href="#sy-${t}"/></g>`;
      return `<g transform="translate(${symOff(t)},0)">${g}</g>`;
    }
    return `<g transform="translate(${symOff(t)},0)"><use href="#sy-${t}" mask="url(#mc-${t})"/><g clip-path="url(#cm-${t})"><g transform="translate(${s},0)"><use href="#sy-${t}" mask="url(#mi-${t})"/></g></g><g clip-path="url(#cw-${t})"><use href="#sy-${t}"/></g></g>`;
  }
  if (rd) {                                   // ยืดก้านสูบจากจุด 2 จุดที่ตั้งไว้
    const d = rd.travel * c.pos, H = S.h, W = S.w;
    const sl = (sx, sw, X, w) => `<svg x="${X}" y="0" width="${Math.max(0, w)}" height="${H}" viewBox="${sx} 0 ${sw} ${H}" preserveAspectRatio="none"><use href="#sy-${t}"/></svg>`;
    const g = rd.left ? sl(rd.body, W - rd.body, rd.body, W - rd.body) + sl(rd.tip, rd.body - rd.tip, rd.tip - d, rd.body - rd.tip + d) + sl(0, rd.tip, -d, rd.tip)
                      : sl(0, rd.body, 0, rd.body) + sl(rd.body, rd.tip - rd.body, rd.body, rd.tip - rd.body + d) + sl(rd.tip, W - rd.tip, rd.tip + d, W - rd.tip);
    return `<g transform="translate(${symOff(t)},0)">${g}</g>`;
  }
  let g = `<use href="#sy-${t}"/>`;
  if (isCyl(t)) g += `<rect x="0" y="${S.h + 2}" width="${S.w}" height="6" rx="3" fill="#e3e9ee"/><rect x="0" y="${S.h + 2}" width="${S.w * c.pos}" height="6" rx="3" fill="#1f3fbf"/>`;
  if ((isV32(t) && c.act) || (B(t) === 'v52' && c.st === 'A')) g += `<rect x="-4" y="-4" width="${S.w + 8}" height="${S.h + 8}" fill="none" stroke="#f26b1d" stroke-width="4" rx="8"/>`;
  return g;
}
/* ---------- drawing: real view (cut-out photos) ---------- */
function stat(c) {
  const t = c.type, b = B(t);
  if (isCyl(t)) return c.pos > .98 ? 'ยื่นสุด (+)' : c.pos < .02 ? 'หดสุด (−)' : 'กำลังเคลื่อนที่';
  if (b === 'v52') return c.st === 'A' ? 'ลม 1→4' : 'ลม 1→2';
  if (b === 'flow') return 'เปิด ' + c.f + '%';
  return '';
}
function realArt(c) {
  const t = c.type, R = DEV[t].real, g = rgeo(t), k = g.k;
  const rd = isCyl(t) && rodOf(t, 'real');
  if (rd) {
    const h = R.h * k, d = RD * c.pos, o = g.o;
    const sl = (sx, sw, X, W) => `<svg x="${X}" y="${TOP}" width="${Math.max(0, W)}" height="${h}" viewBox="${sx} 0 ${sw} ${R.h}" preserveAspectRatio="none"><use href="#re-${t}"/></svg>`;
    if (rd.synth) {                            // วาดก้านเงินระหว่างตัวกระบอกกับหัวก้าน แล้วเลื่อนหัวก้านออก
      const th = rd.thick * .8 * k, ry = TOP + rd.y * k - th / 2, x0 = o + rd.tip * k;
      const bar = (x, w) => w > 0.5 ? `<rect x="${x}" y="${ry}" width="${w}" height="${th}" fill="url(#chrome)" stroke="#6b737b" stroke-width=".6"/>` : '';
      if (rd.left) return sl(rd.tip, R.w - rd.tip, x0, (R.w - rd.tip) * k) + bar(x0 - d, d + 1) + sl(0, rd.tip, o - d, rd.tip * k);
      return sl(0, rd.tip, 0, rd.tip * k) + bar(x0 - 1, d + 1) + sl(rd.tip, R.w - rd.tip, x0 + d, (R.w - rd.tip) * k);
    }
    if (rd.left) return sl(rd.body, R.w - rd.body, o + rd.body * k, (R.w - rd.body) * k) + sl(rd.tip, rd.body - rd.tip, o - d + rd.tip * k - .6, d + (rd.body - rd.tip) * k + 1.2) + sl(0, rd.tip, o - d, rd.tip * k);
    return sl(0, rd.body, 0, rd.body * k) + sl(rd.body, rd.tip - rd.body, rd.body * k - .6, d + (rd.tip - rd.body) * k + 1.2) + sl(rd.tip, R.w - rd.tip, rd.tip * k + d, (R.w - rd.tip) * k);
  }
  let o = '';
  if (B(t) === 'v32push' && c.hold && R.button) { const [a, b2, w, hh] = R.button; o += `<ellipse cx="${a + w / 2}" cy="${b2 + hh / 2}" rx="${w / 2}" ry="${hh / 2.4}" fill="#000" opacity=".38"/>`; }
  if (B(t) === 'manifold' && R.handle) { const [cx, cy, r] = R.handle; o += `<g class="ctl" data-ctl="mf" data-id="${c.id}"><ellipse cx="${cx}" cy="${cy}" rx="${r + 6}" ry="${r + 6}" fill="rgba(31,122,224,.12)" stroke="#1f7ae0" stroke-width="6" stroke-dasharray="16 12"/><rect x="${cx + r + 20}" y="${cy - 36}" width="150" height="72" rx="36" fill="${c.on ? '#127a3a' : '#c2410c'}"/><text x="${cx + r + 95}" y="${cy + 18}" text-anchor="middle" font-size="50" font-weight="700" fill="#fff">${c.on ? 'ON' : 'OFF'}</text></g>`; }
  let extra = '';
  if (isCyl(t)) extra = `<rect x="0" y="${TOP + R.h * k + 4}" width="${R.w * k}" height="6" rx="3" fill="#e3e9ee"/><rect x="0" y="${TOP + R.h * k + 4}" width="${R.w * k * c.pos}" height="6" rx="3" fill="#1f7ae0"/>`;
  return `<g transform="translate(${g.o},${TOP}) scale(${k})"><use href="#re-${t}"/>${o}</g>${extra}`;
}
function controls(c) {
  const t = c.type, b = B(t), { w, h } = box(t); let g = ''; const y = mode === 'sym' ? h + 4 : h - 24;
  if (b === 'source') g += `<g class="ctl" data-ctl="power" data-id="${c.id}"><rect x="${w / 2 - 34}" y="${y}" width="68" height="22" rx="11" fill="${c.on ? '#127a3a' : '#8a97a3'}"/><text x="${w / 2}" y="${y + 15}" font-size="12" fill="#fff" text-anchor="middle">${c.on ? 'ลม: เปิด' : 'ลม: ปิด'}</text></g>`;
  if (b === 'manifold' && (mode === 'sym' || !DEV[t].real.handle)) { const cx = mode === 'sym' && DEV[t].symbol.control ? DEV[t].symbol.control[0] * sgeo(t).s : 4, cy = mode === 'sym' && DEV[t].symbol.control ? DEV[t].symbol.control[1] * sgeo(t).s : y; g += `<g class="ctl" data-ctl="mf" data-id="${c.id}"><rect x="${cx}" y="${cy}" width="68" height="22" rx="11" fill="${c.on ? '#127a3a' : '#c2410c'}"/><text x="${cx + 34}" y="${cy + 15}" font-size="12" fill="#fff" text-anchor="middle">${c.on ? 'เปิด (ON)' : 'ปิด (OFF)'}</text></g>`; }
  if (b === 'v32push' || b === 'v32roller') g += `<g class="ctl" data-ctl="press" data-id="${c.id}"><rect x="2" y="${y}" width="58" height="22" rx="11" fill="${c.hold ? '#f26b1d' : '#127a3a'}"/><text x="31" y="${y + 15}" font-size="12" fill="#fff" text-anchor="middle">${c.hold ? 'กดอยู่' : (c.latch ? 'กด (ค้าง)' : 'กดค้างไว้')}</text></g>`;
  if (b === 'v32roller') { const L = c.link && byId(c.link.c); g += L ? `<text x="66" y="${y + 15}" font-size="13" font-weight="700" fill="#f26b1d">${esc(c.link.p)} · ${esc(L.label)}</text>` : `<text x="66" y="${y + 15}" font-size="12" font-weight="700" fill="#c62828">ยังไม่ได้ตั้งตำแหน่งลูกกลิ้ง</text>`; }
  if (b === 'v52' && P[c.id + ':14'] > 0 && P[c.id + ':12'] > 0) g += `<rect x="${w / 2 - 80}" y="-30" width="160" height="22" rx="11" fill="#c62828"/><text x="${w / 2}" y="-15" font-size="12" fill="#fff" text-anchor="middle">สัญญาณ 14 และ 12 ซ้อนกัน</text>`;
  return g;
}
function ports(c) {
  let g = '';
  for (const p of portList(c)) {
    const k = c.id + ':' + p.id, on = P[k] > 0, hot = conn === k, lb = p.l || p.id;
    if (mode === 'sym') {
      g += `<g class="port" data-port="${k}"><circle cx="${p.x}" cy="${p.y}" r="${TOUCH ? 16 : 9}" fill="transparent"/><circle cx="${p.x}" cy="${p.y}" r="4" fill="${hot ? '#f26b1d' : on ? '#1f3fbf' : 'transparent'}"/></g>`;
    } else {
      if (p.ex && !tubes.some(q => q.a === k || q.b === k)) continue;
      g += `<g class="port" data-port="${k}"><circle cx="${p.x}" cy="${p.y}" r="16" fill="transparent"/><circle cx="${p.x}" cy="${p.y}" r="10" fill="${hot ? '#f26b1d' : on ? '#1f7ae0' : '#26323d'}" stroke="#fff" stroke-width="2"/><text x="${p.x}" y="${p.y + 4}" font-size="${lb.length > 1 ? 9 : 11}" fill="#fff" text-anchor="middle">${esc(B(c.type) === 'manifold' && p.id === 'in' ? 'IN' : lb)}</text></g>`;
    }
    if (leaks.has(k)) g += `<circle class="leak" cx="${p.x}" cy="${p.y}" r="6" fill="none" stroke="#f26b1d" stroke-width="2"/>`;
  }
  return g;
}
function pathOf(a, b) {
  const o = 20, v = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
  if (mode === 'real') { const k = Math.max(40, Math.hypot(b.x - a.x, b.y - a.y) * .4); return `M${a.x},${a.y} C${a.x + v[a.d][0] * k},${a.y + v[a.d][1] * k} ${b.x + v[b.d][0] * k},${b.y + v[b.d][1] * k} ${b.x},${b.y}`; }
  const a1 = { x: a.x + v[a.d][0] * o, y: a.y + v[a.d][1] * o }, b1 = { x: b.x + v[b.d][0] * o, y: b.y + v[b.d][1] * o };
  const m = (a.d === 'u' || a.d === 'd') ? `L${a1.x},${b1.y}` : `L${b1.x},${a1.y}`;
  return `M${a.x},${a.y} L${a1.x},${a1.y} ${m} L${b1.x},${b1.y} L${b.x},${b.y}`;
}
function rodEnd(cy, p) {
  const e = p === 'a1' ? 1 : 0, o = P0(cy);
  if (mode === 'sym') {
    const S = DEV[cy.type].symbol, a = S.anim || {}, s = sgeo(cy.type).s, rd = !useMove(cy.type) && rodOf(cy.type, 'symbol');
    if (rd && rd.cs) return { x: o.x + (symOff(cy.type) + rd.tip + rd.cs.s0 + (rd.cs.s1 - rd.cs.s0) * e) * s, y: o.y + rd.y * s };
    if (rd) return { x: o.x + (symOff(cy.type) + rd.tip + (rd.left ? -1 : 1) * e * rd.travel) * s, y: o.y + rd.y * s };
    return { x: o.x + ((a.rodEnd ?? S.w) + e * (a.dmax || 0)) * s, y: o.y + (a.rodY ?? S.h / 2) * s };
  }
  const g = rgeo(cy.type), rd = rodOf(cy.type, 'real');
  return { x: o.x + realRodX(cy.type, e), y: o.y + TOP + (rd ? rd.y : DEV[cy.type].real.h / 2) * g.k };
}
function realRodX(t, e) {                       // ตำแหน่งปลายก้านในมุมมองอุปกรณ์จริง (เทียบกับมุมซ้ายของอุปกรณ์)
  const g = rgeo(t), rd = rodOf(t, 'real');
  if (!rd) return g.w * (e ? .1 : .3);
  return g.o + rd.tip * g.k + (rd.left ? -1 : 1) * RD * e;
}
function render() {
  let g = '';
  tubes.forEach((t, i) => {
    const [ca, pa] = t.a.split(':'), [cb, pb] = t.b.split(':'); const A = byId(ca), Z = byId(cb); if (!A || !Z) return;
    const d = pathOf(portXY(A, pa), portXY(Z, pb)), on = P[t.a] > 0, s = sel && sel.tube === i;
    g += `<g class="tube" data-tube="${i}"><path d="${d}" fill="none" stroke="transparent" stroke-width="16"/>`;
    if (mode === 'real') { g += `<path d="${d}" fill="none" stroke="${s ? '#f26b1d' : '#1d5fae'}" stroke-width="8" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${on ? '#59b0ff' : '#3b8be0'}" stroke-width="4" stroke-linecap="round"/>`; if (on) g += `<path class="flowing" d="${d}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="6 18" opacity=".9"/>`; }
    else { g += `<path d="${d}" fill="none" stroke="${s ? '#f26b1d' : on ? '#1f3fbf' : 'var(--ink)'}" stroke-width="${on ? 2.8 : 1.5}"/>`; if (on) g += `<path class="flowing" d="${d}" fill="none" stroke="#8fa8ff" stroke-width="2.8" stroke-dasharray="4 20"/>`; }
    g += '</g>';
  });
  let top = '';
  for (const c of comps) {
    const s = sel && sel.comp === c.id, { w, h } = box(c.type), o = P0(c);
    g += `<g transform="translate(${o.x},${o.y})"><g class="comp" data-id="${c.id}">`;
    if (mode === 'sym') {
      g += `<rect x="-4" y="-4" width="${w + 8}" height="${h + 8}" fill="transparent" stroke="${s ? '#f26b1d' : 'none'}" stroke-dasharray="6 4" rx="6"/><g transform="scale(${sgeo(c.type).s})">${symImg(c)}</g><text x="0" y="-8" font-size="13" font-weight="700" fill="var(--ink)">${esc(c.label)}</text>`;
      if (B(c.type) === 'flow') g += `<text x="${w / 2}" y="${h + 12}" font-size="12" text-anchor="middle" fill="var(--ink)">${c.f}%</text>`;
    } else {
      g += `<rect x="-6" y="-4" width="${w + 12}" height="${h + 8}" rx="10" fill="${s ? 'rgba(242,107,29,.06)' : 'transparent'}" stroke="${s ? '#f26b1d' : 'none'}" stroke-dasharray="6 4" stroke-width="2"/>`;
      g += realArt(c);
      const on = c.act || (B(c.type) === 'v52' && c.st === 'A');
      g += `<text x="0" y="14" font-size="13" font-weight="700" fill="${on ? '#f26b1d' : 'var(--ink)'}">${esc(c.label)}</text>`;
      const st = isV32(c.type) ? '' : stat(c); if (st) g += `<text x="0" y="${h - 8}" font-size="12" fill="var(--mut)">${esc(st)}</text>`;
    }
    g += `</g></g>`;
    top += `<g transform="translate(${o.x},${o.y})" style="color:var(--ink)">${controls(c)}${ports(c)}</g>`;
  }
  g += top;
  for (const c of comps) {
    if (B(c.type) !== 'v32roller' || !c.link) continue; const L = byId(c.link.c); if (!L) continue;
    const e = rodEnd(L, c.link.p);
    if (mode === 'sym') { g += `<line x1="${e.x}" y1="${e.y - 30}" x2="${e.x}" y2="${e.y - 16}" stroke="#f26b1d" stroke-width="2"/><text x="${e.x}" y="${e.y - 34}" font-size="12" font-weight="700" fill="#f26b1d" text-anchor="middle">${esc(c.link.p)}</text>`; continue; }
    const o = P0(c), r = { x: o.x + box(c.type).w / 2, y: o.y + TOP + 4 };
    g += `<path d="M${r.x},${r.y} L${e.x},${e.y}" stroke="#f26b1d" stroke-width="1.5" stroke-dasharray="4 5" fill="none" pointer-events="none" opacity=".8"/><circle cx="${e.x}" cy="${e.y}" r="4" fill="#f26b1d"/>`;
  }
  if (conn) { const [ci, pi] = conn.split(':'); const a = portXY(byId(ci), pi); g += `<line x1="${a.x}" y1="${a.y}" x2="${mouse.x}" y2="${mouse.y}" stroke="#f26b1d" stroke-width="2" stroke-dasharray="6 4"/>`; }
  layer.innerHTML = g;
  hint();
}
function hint() {
  const h = $('hint');
  const m = conn ? '<b>กำลังต่อท่อ:</b> คลิกหรือแตะรูของอุปกรณ์อีกตัวเพื่อต่อ (แตะที่ว่างเพื่อยกเลิก)' : (TOUCH ? '<b>วิธีใช้:</b> แตะรู แล้วแตะอีกรูเพื่อต่อสาย · สองนิ้วเพื่อซูม' : '<b>วิธีใช้:</b> คลิกที่รูต่อ (วงกลม) แล้วคลิกอีกรูเพื่อต่อท่อลม · ลากอุปกรณ์เพื่อย้าย · ลากที่ว่างเพื่อเลื่อน · Ctrl + ล้อเมาส์เพื่อซูม · คลิกท่อ/อุปกรณ์แล้วกด Delete เพื่อลบ');
  const w = warns.map(x => `<span class="warn">${esc(x)}</span>`).join('');
  if (h._m !== m + w) { h.innerHTML = m + w; h._m = m + w; }
}

/* ---------- palette & info panel ---------- */
const pal = $('pal');
function drawPal() {
  pal.querySelectorAll('.pi').forEach(e => e.remove());
  pal.insertAdjacentHTML('beforeend', LAB.map(k => `<button class="pi" draggable="true" data-t="${esc(k)}"><img alt="" src="${esc(mode === 'sym' ? DEV[k].symbol.img : DEV[k].real.img)}"><span>${esc(DEV[k].name)}</span></button>`).join(''));
}
function portRows(d) {
  if (d.behavior === 'manifold') { const ins = d.ports.filter(p => !p.seal), outs = d.ports.filter(p => p.seal); return ins.concat(outs.length ? [{ id: outs.map(p => p.l || p.id).join(', '), t: 'ช่องจ่ายลมออก ' + outs.length + ' ช่อง' }] : []); }
  return d.ports;
}
function info() {
  const el = $('info');
  const c = sel && sel.comp && byId(sel.comp);
  if (!c && comps.length) { el.innerHTML = guide(); bindGuide(); return; }
  if (!c) {
    el.innerHTML = `<h2>คำแนะนำ</h2><h3>ทดลองต่อวงจร</h3><p>เลือก “วงจรตัวอย่าง” ด้านบน หรือคลิกอุปกรณ์ทางซ้ายเพื่อวางลงกระดาน</p><ul><li>ปุ่ม <b>สัญลักษณ์ / อุปกรณ์จริง</b> สลับมุมมองได้ทุกเมื่อ วงจรเดิมยังทำงานต่อ</li><li>แต่ละมุมมองจัดตำแหน่งอุปกรณ์ได้อิสระ</li><li>ท่อที่มีลมแรงดันจะเป็นสีน้ำเงินและมีลมไหล</li><li>วงกลมสีส้มกะพริบ = ลมรั่วจากรูที่ยังไม่ได้ต่อ</li></ul>`;
    return;
  }
  const D = DEV[c.type], b = D.behavior;
  let h = `<h2>${esc(c.label)}</h2><h3>${esc(D.name)}</h3><div class="pair"><figure><img alt="ภาพอุปกรณ์จริง" src="${esc(D.real.img)}"><figcaption>อุปกรณ์จริง</figcaption></figure><figure><img alt="สัญลักษณ์" src="${esc(D.symbol.img)}"><figcaption>สัญลักษณ์</figcaption></figure></div><p>${esc(D.fn)}</p><ul>${portRows(D).map(p => `<li><b>${esc(p.id)}</b> – ${esc(p.t)}${P[c.id + ':' + p.id] > 0 ? ' <span class="ok">● มีลม</span>' : ''}</li>`).join('')}</ul><p><a href="#learn-${esc(c.type)}">อ่านความรู้เพิ่มเติม →</a></p>`;
  if (b === 'flow') h += `<label for="fs">เปิดรูหรี่: <b id="fv">${c.f}%</b></label><input id="fs" type="range" min="10" max="100" step="5" value="${c.f}">`;
  if (b === 'v32roller') { const cy = comps.filter(x => isCyl(x.type)); h += `<label for="lk">ลูกกลิ้งถูกกดโดย</label><select id="lk"><option value="">— ไม่ได้ติดตั้ง —</option>${cy.flatMap(x => ['a0', 'a1'].map(p => `<option value="${x.id}|${p}" ${c.link && c.link.c === x.id && c.link.p === p ? 'selected' : ''}>กระบอกสูบ ${esc(x.label)} – ${p === 'a0' ? 'a0 (หดสุด)' : 'a1 (ยื่นสุด)'}</option>`)).join('')}</select>`; }
  if (b === 'v32push' || b === 'v32roller') h += `<label><input id="lt" type="checkbox" ${c.latch ? 'checked' : ''}> ปุ่มแบบกดค้าง (คลิกเปิด/ปิด)</label>`;
  h += `<button class="del" id="bDel">ลบอุปกรณ์นี้</button>`;
  el.innerHTML = h;
  const fs = $('fs'); if (fs) fs.oninput = () => { c.f = +fs.value; $('fv').textContent = c.f + '%'; };
  const lk = $('lk'); if (lk) lk.onchange = () => { snap(); c.link = lk.value ? { c: lk.value.split('|')[0], p: lk.value.split('|')[1] } : null; placeRoller(c); };
  const lt = $('lt'); if (lt) lt.onchange = () => { c.latch = lt.checked; c.hold = false; };
  $('bDel').onclick = () => removeSel();
}
/* ---------- wiring guide: how to connect the circuit ---------- */
let curEx = null;
const pname = (c, id) => { const p = DEV[c.type].ports.find(q => q.id === id); return p ? p.t : ''; };
function guide() {
  const E = curEx != null ? EX[curEx] : null;
  const steps = tubes.map((t, i) => {
    const [ca, pa] = t.a.split(':'), [cb, pb] = t.b.split(':'), A = byId(ca), Z = byId(cb); if (!A || !Z) return '';
    const on = sel && sel.tube === i;
    return `<li><button class="step${on ? ' on' : ''}" data-step="${i}"><b>${esc(A.label)}</b> รู ${esc(pa)} <small>(${esc(pname(A, pa))})</small> → <b>${esc(Z.label)}</b> รู ${esc(pb)} <small>(${esc(pname(Z, pb))})</small></button></li>`;
  }).join('');
  const parts = comps.map(c => `<li><b>${esc(c.label)}</b> ${esc(DEV[c.type].name)}</li>`).join('');
  let h = `<h2>วิธีต่อวงจร</h2><h3>${E ? esc(E.title) : 'วงจรบนกระดาน'}</h3>`;
  if (E) h += `<p>${esc(E.goal)}</p>`;
  h += `<details class="gd"><summary>อุปกรณ์ที่ใช้ (${comps.length})</summary><ul>${parts}</ul></details>`;
  h += tubes.length ? `<h4>ขั้นตอนต่อสายลม</h4><p class="sm">คลิกแต่ละขั้นเพื่อดูสายเส้นนั้นบนวงจร (สีส้ม)</p><ol class="steps">${steps}</ol>` : `<p class="warn">ยังไม่มีสายลม คลิกรูต่อ (วงกลม) แล้วคลิกอีกรูเพื่อต่อ</p>`;
  if (E) h += `<h4>วิธีทดลอง</h4><ol class="sm2">${E.run.map(x => `<li>${esc(x)}</li>`).join('')}</ol><h4>หลักการทำงาน</h4><p>${esc(E.how)}</p>`;
  h += `<details class="gd"${E ? '' : ' open'}><summary>หลักการต่อวงจรนิวเมติกส์ทั่วไป</summary><ol class="sm2">
    <li>เริ่มจากแหล่งจ่ายลม (0P1) ต่อเข้าชุด FRL (0Z1) ก่อนเสมอ</li>
    <li>จาก FRL ต่อเข้าตัวกระจายลม หรือต่อเข้ารู <b>1</b> (ลมเข้า) ของวาล์วโดยตรง</li>
    <li>รู <b>2</b> และ <b>4</b> ของวาล์วคือทางลมออก ต่อไปยังกระบอกสูบหรือรูสัญญาณของวาล์วตัวอื่น</li>
    <li>รู <b>3</b> และ <b>5</b> เป็นรูระบายลมทิ้ง ไม่ต้องต่อสาย</li>
    <li>รู <b>12</b> และ <b>14</b> เป็นรูสัญญาณ รับลมจากรู 2 ของวาล์ว 3/2 (ปุ่มกดหรือลิมิตสวิตช์)</li>
    <li>กระบอกสูบสองทาง: ลมเข้ารู A ก้านยื่นออก ลมเข้ารู B ก้านหดกลับ จึงต้องใช้วาล์ว 5/2 คุม</li></ol></details>`;
  return h;
}
function bindGuide() {
  document.querySelectorAll('#info [data-step]').forEach(b => b.onclick = () => { const i = +b.dataset.step; sel = sel && sel.tube === i ? null : { tube: i }; info(); });
}
function removeSel() {
  if (!sel) return; snap();
  if (sel.comp) { const id = sel.comp; comps = comps.filter(c => c.id !== id); tubes = tubes.filter(t => !t.a.startsWith(id + ':') && !t.b.startsWith(id + ':')); for (const c of comps) if (c.link && c.link.c === id) c.link = null; }
  else if (sel.tube != null) tubes.splice(sel.tube, 1);
  sel = null; info();
}

/* ---------- events ---------- */
function pt(e) { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }; }
let pressing = null;
/* pointers: mouse and touch. one finger on empty space pans, two fingers pinch-zoom */
const ptrs = new Map(); let pan = null, pinch = null;
function startPinch() {
  const [a, b] = [...ptrs.values()], r = wrap.getBoundingClientRect(), mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
  pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: zoom, wx: (wrap.scrollLeft + mx) / zoom, wy: (wrap.scrollTop + my) / zoom };
  if (drag && !drag.moved) hist.pop(); drag = null; pan = null; conn = null;
  if (pressing) { pressing.hold = false; pressing = null; }
}
svg.addEventListener('pointerdown', e => {
  if (e.isPrimary) ptrs.clear();            // a new first finger means earlier ones were lifted
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { svg.setPointerCapture(e.pointerId); } catch (_) {}
  if (ptrs.size === 2) { startPinch(); return; }
  if (ptrs.size > 2) return;
  const p = pt(e); mouse = p;
  const port = e.target.closest('.port'), ctl = e.target.closest('.ctl'), comp = e.target.closest('.comp'), tube = e.target.closest('.tube');
  if (port) {
    const k = port.dataset.port;
    if (conn && conn !== k) { if (!tubes.some(t => (t.a === conn && t.b === k) || (t.a === k && t.b === conn))) { snap(); tubes.push({ a: conn, b: k }); } conn = null; }
    else conn = conn === k ? null : k; return;
  }
  if (ctl) {
    const c = byId(ctl.dataset.id);
    if (ctl.dataset.ctl === 'power' || ctl.dataset.ctl === 'mf') c.on = !c.on;
    else { c.hold = c.latch ? !c.hold : true; if (!c.latch) { svg.setPointerCapture(e.pointerId); pressing = c; c.t0 = performance.now(); } }
    return;
  }
  if (comp) { conn = null; const c = byId(comp.dataset.id); sel = { comp: c.id }; snap(); const o = P0(c); drag = { c, dx: p.x - o.x, dy: p.y - o.y, moved: false }; svg.setPointerCapture(e.pointerId); info(); return; }
  if (tube) { conn = null; sel = { tube: +tube.dataset.tube }; info(); return; }
  pan = { x: e.clientX, y: e.clientY, sl: wrap.scrollLeft, st: wrap.scrollTop, moved: false }; svg.setPointerCapture(e.pointerId);
});
svg.addEventListener('pointermove', e => {
  if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()], r = wrap.getBoundingClientRect(), mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
    setZoom(pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) || 1) / pinch.d);
    wrap.scrollLeft = pinch.wx * zoom - mx; wrap.scrollTop = pinch.wy * zoom - my; return;
  }
  const p = pt(e); mouse = p;
  if (pan) { const dx = e.clientX - pan.x, dy = e.clientY - pan.y; if (Math.abs(dx) + Math.abs(dy) > 4) pan.moved = true; wrap.scrollLeft = pan.sl - dx; wrap.scrollTop = pan.st - dy; return; }
  if (drag) { setP(drag.c, Math.max(0, Math.round((p.x - drag.dx) / 10) * 10), Math.max(0, Math.round((p.y - drag.dy) / 10) * 10)); drag.moved = true; }
});
const release = e => {
  ptrs.delete(e.pointerId);
  if (pinch) { if (ptrs.size < 2) pinch = null; return; }
  if (pan) { if (!pan.moved) { conn = null; sel = null; info(); } pan = null; }
  if (drag && !drag.moved) hist.pop(); drag = null;
  if (pressing) { const c = pressing, w = 220 - (performance.now() - c.t0); if (w > 0) setTimeout(() => { if (pressing !== c) c.hold = false; }, w); else c.hold = false; pressing = null; }
};
svg.addEventListener('pointerup', release); svg.addEventListener('pointercancel', release);
/* ctrl + mouse wheel (or trackpad pinch) zooms around the pointer */
wrap.addEventListener('wheel', e => {
  if (!e.ctrlKey) return; e.preventDefault();
  const r = wrap.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, wx = (wrap.scrollLeft + mx) / zoom, wy = (wrap.scrollTop + my) / zoom;
  setZoom(zoom * (e.deltaY > 0 ? .9 : 1.1)); wrap.scrollLeft = wx * zoom - mx; wrap.scrollTop = wy * zoom - my;
}, { passive: false });
document.addEventListener('keydown', e => {
  if (document.body.dataset.view !== 'lab' || e.target.matches('input,select,textarea')) return;
  if (e.key === 'Escape') conn = null;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSel(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
});
function undo() { const s = hist.pop(); if (s) load(JSON.parse(s)); }
function setMode(m) { mode = m; $('mSym').setAttribute('aria-pressed', m === 'sym'); $('mReal').setAttribute('aria-pressed', m === 'real'); drawPal(); fit(); try { localStorage.setItem('pn-mode', m); } catch (e) {} }
$('mSym').onclick = () => setMode('sym'); $('mReal').onclick = () => setMode('real');
function viewCenter() { return { x: (wrap.scrollLeft + wrap.clientWidth / 2) / zoom - 80, y: (wrap.scrollTop + wrap.clientHeight / 2) / zoom - 60 }; }
pal.addEventListener('click', e => { const b = e.target.closest('.pi'); if (!b) return; snap(); const v = viewCenter(); const n = comps.length % 5 * 20; const c = add(b.dataset.t, v.x + n, v.y + n); sel = { comp: c.id }; info(); });
pal.addEventListener('dragstart', e => { const b = e.target.closest('.pi'); if (b) e.dataTransfer.setData('text/plain', b.dataset.t); });
wrap.addEventListener('dragover', e => e.preventDefault());
wrap.addEventListener('drop', e => { e.preventDefault(); const t = e.dataTransfer.getData('text/plain'); if (!DEV[t]) return; snap(); const p = pt(e); const b = box(t); const c = add(t, p.x - b.w / 2, p.y - b.h / 2); sel = { comp: c.id }; info(); });
function setZoom(z) { zoom = Math.min(1.6, Math.max(.2, Math.round(z * 100) / 100)); svg.setAttribute('width', WW * zoom); svg.setAttribute('height', WH * zoom); svg.setAttribute('viewBox', `0 0 ${WW} ${WH}`); }
$('zIn').onclick = () => setZoom(zoom + .1); $('zOut').onclick = () => setZoom(zoom - .1);
$('bUndo').onclick = undo;
$('bClear').onclick = () => { snap(); curEx = null; load({ comps: [], tubes: [] }); };
/* ---------- example circuits (use the built-in device ids) ---------- */
const T = (a, x, b, y) => tubes.push({ a: a.id + ':' + x, b: b.id + ':' + y });
const EX = [
  { title: 'ควบคุมกระบอกสูบทางเดียวโดยตรง', goal: 'กดปุ่มแล้วก้านสูบยื่นออก ปล่อยปุ่มแล้วก้านสูบหดกลับ เป็นวงจรพื้นฐานที่สุด',
    run: ['กดปุ่ม “กดค้างไว้” ใต้วาล์ว 1S1 ค้างไว้ ก้านสูบ 1A1 จะยื่นออก', 'ปล่อยปุ่ม ก้านสูบหดกลับเองด้วยแรงสปริง'],
    how: 'ลมจากถังลม 0P1 ผ่านชุด FRL 0Z1 ไปรออยู่ที่รู 1 ของวาล์ว 1S1 เมื่อกดปุ่ม วาล์วเลื่อนให้รู 1 ต่อกับรู 2 ลมจึงไหลเข้ากระบอกสูบดันก้านออก เมื่อปล่อยปุ่ม สปริงดันวาล์วกลับ รู 2 ต่อกับรู 3 ลมในกระบอกสูบระบายทิ้ง สปริงในกระบอกสูบดันก้านกลับ',
    need: ['source', 'frl', 'v32push', 'cyl1'], f: () => { const s = add('source', 40, 520), f = add('frl', 220, 540), v = add('v32push', 460, 400), a = add('cyl1', 430, 140); T(s, 'P', f, '1'); T(f, '2', v, '1'); T(v, '2', a, '1'); } },
  { title: 'ควบคุมกระบอกสูบสองทางผ่านวาล์ว 5/2 (ควบคุมทางอ้อม)', goal: 'กดปุ่ม 1S1 ครั้งเดียวก้านสูบยื่นออกและค้างไว้ กดปุ่ม 1S2 ก้านสูบหดกลับ',
    run: ['กดปุ่มใต้ 1S1 แล้วปล่อย ก้านสูบ 1A1 ยื่นออกและค้างอยู่', 'กดปุ่มใต้ 1S2 แล้วปล่อย ก้านสูบหดกลับ', 'ลองกดทั้งสองปุ่มค้างพร้อมกัน จะเห็นป้ายเตือน “สัญญาณซ้อน”'],
    how: 'ลมจาก 0P1 ผ่าน 0Z1 เข้าตัวกระจายลม 0Z2 แล้วแยกไปสามทาง: รู 1 ของวาล์ว 1V1 (ลมกำลัง) และรู 1 ของปุ่ม 1S1, 1S2 (ลมสัญญาณ) เมื่อกด 1S1 ลมไปที่รู 14 วาล์ว 1V1 จึงเลื่อนให้ลมจากรู 1 ไปรู 4 เข้าช่อง A ก้านยื่นออก เมื่อกด 1S2 ลมไปที่รู 12 วาล์วเลื่อนกลับให้ลมไปรู 2 เข้าช่อง B ก้านหดกลับ วาล์ว 5/2 แบบนี้จำตำแหน่งไว้ได้ จึงไม่ต้องกดปุ่มค้าง',
    need: ['source', 'frl', 'mf', 'v32push', 'v52', 'cyl2'], f: () => { const s = add('source', 30, 800), f = add('frl', 180, 810), m = add('mf', 400, 760), b1 = add('v32push', 220, 500), b2 = add('v32push', 820, 500), v = add('v52', 520, 260), a = add('cyl2', 520, 40); T(s, 'P', f, '1'); T(f, '2', m, 'in'); T(m, 't1', b1, '1'); T(m, 't3', b2, '1'); T(m, 't2', v, '1'); T(b1, '2', v, '14'); T(b2, '2', v, '12'); T(v, '4', a, 'A'); T(v, '2', a, 'B'); } },
  { title: 'เดินหน้า–ถอยกลับอัตโนมัติ (ลิมิตสวิตช์ a0, a1)', goal: 'เปิดปุ่มเริ่ม แล้วกระบอกสูบยื่นออกและหดกลับเองต่อเนื่อง โดยมีลิมิตสวิตช์ตรวจตำแหน่งปลายก้าน',
    run: ['ปุ่มใต้ 1S1 เป็นแบบกดค้าง กดหนึ่งครั้งเพื่อเริ่ม กดอีกครั้งเพื่อหยุด', 'ดูก้านสูบ 1A1 ยื่นออกช้า ๆ (ถูกหรี่ด้วย 1V2) แล้วหดกลับเมื่อชนลิมิต a1', 'คลิกที่ 1V2 แล้วเลื่อนแถบด้านขวาเพื่อปรับความเร็ว'],
    how: 'ลิมิต 1S2 (a0) ถูกกดอยู่ตอนก้านหดสุด และต่ออนุกรมกับปุ่มเริ่ม 1S1 เมื่อเปิดปุ่มเริ่ม ลมผ่าน 1S1 และ 1S2 ไปที่รู 14 ของ 1V1 ก้านจึงยื่นออก (ผ่านวาล์วหรี่ 1V2 จึงช้าลง) เมื่อก้านยื่นสุดไปกดลิมิต 1S3 (a1) ลมไปที่รู 12 วาล์วสลับ ก้านหดกลับ พอก้านกลับไปกด a0 อีกครั้ง ถ้าปุ่มเริ่มยังเปิดอยู่ก็จะวนรอบใหม่ การต่อ a0 อนุกรมกับปุ่มเริ่มช่วยกันสัญญาณซ้อนที่รู 14 และ 12',
    need: ['source', 'frl', 'mf', 'v32push', 'v32roller', 'v52', 'flow', 'cyl2'], f: () => { const s = add('source', 30, 900), f = add('frl', 180, 910), m = add('mf', 420, 880), st = add('v32push', 200, 640, { latch: true }), r0 = add('v32roller', 200, 420), r1 = add('v32roller', 1080, 520), v = add('v52', 580, 290), fc = add('flow', 780, 160), a = add('cyl2', 1000, 20); r0.link = { c: a.id, p: 'a0' }; r1.link = { c: a.id, p: 'a1' }; fc.f = 35; fc.rx = 620; fc.ry = 120; v.rx = 560; v.ry = 300; T(s, 'P', f, '1'); T(f, '2', m, 'in'); T(m, 't1', st, '1'); T(st, '2', r0, '1'); T(r0, '2', v, '14'); T(m, 't3', r1, '1'); T(r1, '2', v, '12'); T(m, 't2', v, '1'); T(v, '4', fc, '1'); T(fc, '2', a, 'A'); T(v, '2', a, 'B'); } }
];
function loadEx(i) {
  const E = EX[i]; if (!E) return;
  const miss = E.need.filter(k => !DEV[k] || B(k) === 'none');
  snap(); comps = []; tubes = []; nid = 1; sel = null;
  if (miss.length) { info(); $('info').insertAdjacentHTML('afterbegin', `<p class="warn">วงจรตัวอย่างนี้ต้องใช้อุปกรณ์รหัส ${esc(miss.join(', '))} ซึ่งถูกลบหรือเปลี่ยนรหัสในหลังบ้าน</p>`); return; }
  E.f(); curEx = i; for (const c of comps) if (B(c.type) === 'v32roller') placeRoller(c); info(); fit();
}
function fit() { if (!comps.length || !wrap.clientWidth) return; const bs = comps.map(c => ({ c: P0(c), b: box(c.type) })); const x0 = Math.min(...bs.map(o => o.c.x)), y0 = Math.min(...bs.map(o => o.c.y)), x1 = Math.max(...bs.map(o => o.c.x + o.b.w)), y1 = Math.max(...bs.map(o => o.c.y + o.b.h)); setZoom(Math.min(1, (wrap.clientWidth - 40) / (x1 - x0 + 60), (wrap.clientHeight - 80) / (y1 - y0 + 60))); requestAnimationFrame(() => wrap.scrollTo(Math.max(0, (x0 - 30) * zoom), Math.max(0, (y0 - 30) * zoom))); }
$('ex').onchange = e => { if (e.target.value !== '') loadEx(+e.target.value); e.target.value = ''; };

/* ---------- home & knowledge pages ---------- */
function drawHome() {
  const pick = (ids, f) => ids.filter(k => DEV[k]).concat(LIST.map(d => d.id)).filter((k, i, a) => a.indexOf(k) === i).slice(0, 3).map(k => `<img alt="" src="${esc(f(DEV[k]))}">`).join('');
  $('homeLearn').innerHTML = pick(['v52', 'cyl2', 'v32push'], d => d.symbol.img);
  $('homeLab').innerHTML = pick(['source', 'v52', 'cyl2'], d => d.real.img);
}
function drawLearn(k) {
  const el = $('vLearn');
  if (!k || !DEV[k]) {
    const cats = [...new Set(LIST.map(d => d.category || 'อื่น ๆ'))];
    el.innerHTML = `<h2 class="t">ความรู้อุปกรณ์นิวเมติกส์</h2><p style="color:var(--mut);margin:0">เลือกอุปกรณ์เพื่อดูสัญลักษณ์คู่กับอุปกรณ์จริง หน้าที่ และหลักการทำงาน</p>
    ${cats.map(cat => `<h3 class="cat">${esc(cat)}</h3><div class="cards">${LIST.filter(d => (d.category || 'อื่น ๆ') === cat).map(d => `<a class="card" href="#learn-${esc(d.id)}"><div class="two"><img alt="" src="${esc(d.symbol.img)}"><img alt="" src="${esc(d.real.img)}"></div><b>${esc(d.name)}</b><span>${esc(d.short)}</span></a>`).join('')}</div>`).join('')}
    <div class="code"><h3>การอ่านเลขรูต่อของวาล์ว (มาตรฐาน ISO 5599)</h3><div class="row"><span><b>1</b>ลมเข้า (จ่ายลม)</span><span><b>2</b><b>4</b>ทางออกใช้งาน</span><span><b>3</b><b>5</b>ระบายลมทิ้ง</span><span><b>12</b><b>14</b>รูสัญญาณควบคุม</span></div></div>`;
    return;
  }
  const D = DEV[k], i = LIST.indexOf(D), pv = LIST[(i + LIST.length - 1) % LIST.length], nx = LIST[(i + 1) % LIST.length];
  const rows = portRows(D);
  el.innerHTML = `<a class="back" href="#learn">← อุปกรณ์ทั้งหมด</a>
  <div class="det"><div class="figs"><figure><img alt="สัญลักษณ์ ${esc(D.name)}" src="${esc(D.symbol.img)}"><figcaption>สัญลักษณ์</figcaption></figure><figure><img alt="ภาพ ${esc(D.name)}" src="${esc(D.real.img)}"><figcaption>อุปกรณ์จริง</figcaption></figure></div>
  <div><h2>${esc(D.name)}</h2><h3>หน้าที่</h3><p>${esc(D.fn)}</p>${(D.how || []).length ? `<h3>หลักการทำงาน</h3><ul>${D.how.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
  ${rows.length ? `<h3>รูต่อ</h3><table><thead><tr><th>รู</th><th>ความหมาย</th></tr></thead><tbody>${rows.map(p => `<tr><td>${esc(p.id)}</td><td>${esc(p.t)}</td></tr>`).join('')}</tbody></table>` : ''}
  ${D.tip ? `<p class="tip">${esc(D.tip)}</p>` : ''}${D.behavior !== 'none' ? '<button class="try" id="bTry">ลองใช้ในหน้าวาดวงจร</button>' : ''}</div></div>
  <div class="pager"><a href="#learn-${esc(pv.id)}">← ${esc(pv.name)}</a><a href="#learn-${esc(nx.id)}">${esc(nx.name)} →</a></div>`;
  const bt = $('bTry'); if (bt) bt.onclick = () => { location.hash = 'lab'; requestAnimationFrame(() => { if (D.example != null && EX[D.example]) loadEx(D.example); else { snap(); comps = []; tubes = []; nid = 1; const c = add(k, 300, 200); sel = { comp: c.id }; info(); fit(); } }); };
}
function showView() {
  const h = location.hash.slice(1) || 'home';
  const v = h.startsWith('learn') ? 'learn' : h === 'lab' ? 'lab' : 'home';
  document.body.dataset.view = v;
  document.querySelectorAll('.nav a[data-v]').forEach(a => { if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (v === 'learn') { drawLearn(h.slice(6)); window.scrollTo(0, 0); }
  if (v === 'lab') requestAnimationFrame(fit);
}

/* หาตำแหน่งก้านสูบจากรูปอัตโนมัติ: ดูความสูงของภาพในแต่ละคอลัมน์ ก้านสูบคือช่วงที่บางที่สุดที่ติดขอบซ้ายหรือขวา */
async function detectRod(src, W, H, check) {
  try {
    const img = new Image(); img.src = src; await img.decode();
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); g.drawImage(img, 0, 0, W, H);
    const a = g.getImageData(0, 0, W, H).data; let clear = 0;
    for (let i = 3; i < a.length; i += 4) if (a[i] < 20) clear++;
    const transparent = clear > W * H * .1;
    const top = new Int32Array(W).fill(-1), bot = new Int32Array(W).fill(-1);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; const ink = transparent ? a[i + 3] > 60 : a[i] + a[i + 1] + a[i + 2] < 600; if (!ink) continue; if (top[x] < 0) top[x] = y; bot[x] = y; }
    const span = x => top[x] < 0 ? 0 : bot[x] - top[x] + 1; let max = 0; for (let x = 0; x < W; x++) max = Math.max(max, span(x));
    if (!max) return null;
    if (check) {                     // จุดที่บันทึกไว้อยู่บนก้าน (ส่วนที่บาง) จริงไหม
      const lo = Math.max(0, Math.min(check.tip, check.body)), hi = Math.min(W - 1, Math.max(check.tip, check.body)); let m = 0, n = 0;
      for (let x = lo; x <= hi; x++) { m += span(x); n++; }
      let lo2 = Infinity, hi2 = 0; for (let x = lo; x <= hi; x++) { lo2 = Math.min(lo2, span(x)); hi2 = Math.max(hi2, span(x)); }
      if (check.synth && n && m / n > 0 && m / n <= max * .6) return { ok: true };
      if (n && m / n > 0 && m / n <= max * .55 && (hi2 - lo2) <= Math.max(4, m / n * .35)) return { ok: true };
    }
    // ก้านสูบ = ช่วงที่บางและความสูงคงที่ ยาวที่สุด อยู่ใกล้ปลายด้านซ้ายหรือขวา (หัวก้านจะหนาหรือบางก็ได้)
    const lim = max * .5, minLen = Math.max(3, Math.round(W * .012)), segs = [];
    let cur = null, ref = 0;
    for (let x = 0; x <= W; x++) {
      const v = x < W ? span(x) : 0, ok = v >= max * .04 && v <= lim;
      if (ok && cur && Math.abs(v - ref) <= Math.max(2, ref * .12)) { cur[1] = x; continue; }
      if (cur && cur[1] - cur[0] + 1 >= minLen) segs.push(cur);
      cur = ok ? [x, x] : null; ref = v;
    }
    const cand = segs.filter(g => g[0] <= W * .25 || g[1] >= W * .75).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
    if (!cand.length) {
      // ไม่มีก้านให้เห็น (หัวก้านติดตัวกระบอก): หาคอคอดใกล้ปลาย แล้วให้ระบบวาดก้านเงินเติมเอง
      let pick = null;
      for (const side of [1, -1]) {
        const xs = side > 0 ? [0, Math.round(W * .35)] : [Math.round(W * .65), W - 1];
        let mx = null; for (let x = xs[0]; x <= xs[1]; x++) { const v = span(x); if (v < max * .15) continue; if (mx == null || v < span(mx)) mx = x; }
        if (mx == null || span(mx) > max * .6) continue;
        const inner = mx + (side > 0 ? 30 : -30); if (inner < 0 || inner >= W || span(inner) < max * .8) continue;
        if (!pick || span(mx) < span(pick.x)) pick = { x: mx, left: side > 0 };
      }
      if (!pick) return null;
      return { tip: pick.x, body: pick.x, y: Math.round((top[pick.x] + bot[pick.x]) / 2), thick: span(pick.x), synth: true, side: pick.left ? 'l' : 'r', auto: true };
    }
    const left = (cand[0][0] + cand[0][1]) / 2 < W / 2, longest = cand[0][1] - cand[0][0];
    // ฝั่งเดียวกัน เลือกช่วงที่อยู่ติดตัวกระบอกที่สุด (ก้านอยู่ระหว่างตัวกระบอกกับหัวก้าน)
    const side = cand.filter(g => ((g[0] + g[1]) / 2 < W / 2) === left && g[1] - g[0] >= longest * .4);
    const best = side.sort((a, b) => left ? b[1] - a[1] : a[0] - b[0])[0];
    let ys = 0; for (let x = best[0]; x <= best[1]; x++) ys += (top[x] + bot[x]) / 2;
    const y = Math.round(ys / (best[1] - best[0] + 1));
    return left ? { tip: best[0], body: best[1], y, auto: true, synth: false } : { tip: best[1], body: best[0], y, auto: true, synth: false };
  } catch (e) { return null; }
}

/* หาผนังกระบอกและลูกสูบในรูปสัญลักษณ์ เพื่อให้ลูกสูบกับก้านเลื่อนพร้อมกัน โดยผนังกระบอกอยู่กับที่ */
async function analyzeCyl(src, W, H, rod) {
  try {
    const img = new Image(); img.src = src; await img.decode();
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); g.drawImage(img, 0, 0, W, H);
    const a = g.getImageData(0, 0, W, H).data; let clear = 0;
    for (let i = 3; i < a.length; i += 4) if (a[i] < 20) clear++;
    const tr = clear > W * H * .1, ink = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return false; const i = (y * W + x) * 4; return tr ? a[i + 3] > 60 : a[i] + a[i + 1] + a[i + 2] < 600; };
    const left = rod.tip < rod.body, bw = Math.round(rod.body), dir = left ? 1 : -1;
    // ผนังบน–ล่าง: มองแนวตั้งในกระบอก ใกล้ผนังด้านที่ก้านออก
    let y0 = -1, y1 = -1; const px = bw + dir * 4;
    for (let y = 0; y < H; y++) if (ink(px, y)) { if (y0 < 0) y0 = y; y1 = y; }
    if (y0 < 0 || y1 - y0 < 8) return null;
    const near = (x, y) => ink(x, y) || ink(x, y - 1) || ink(x, y + 1);
    let cap = null; const full = [];
    for (let x = bw + dir * 2; x >= 0 && x < W; x += dir) {
      if (!near(x, y0) || !near(x, y1)) { cap = x - dir; break; }
      let c = 0; for (let y = y0 + 2; y <= y1 - 2; y++) if (ink(x, y)) c++;
      if (c >= (y1 - y0 - 3) * .8) full.push(x);
    }
    if (cap == null) cap = left ? W - 1 : 0;
    const pis = full.filter(x => Math.abs(x - cap) > 3 && Math.abs(x - bw) > 3);
    const inner = Math.abs(cap - bw);
    if (inner < 12) return null;
    let s0, s1;
    if (pis.length) {
      const p0 = Math.min(...pis), p1 = Math.max(...pis);
      // ตอนหดสุด ลูกสูบชิดผนังท้าย ตอนยื่นสุด ลูกสูบชิดผนังด้านก้าน
      if (left) { s0 = Math.max(0, (cap - 3) - p1); s1 = (bw + 3) - p0; } else { s0 = Math.min(0, (cap + 3) - p0); s1 = (bw - 3) - p1; }
    } else { s0 = 0; s1 = dir * -1 * Math.round(inner * .6); }
    if (Math.abs(s1 - s0) < 6) return null;
    // ความหนาของผนังด้านก้าน: คอลัมน์ใกล้ bw ที่มีเส้นเกือบเต็มช่วงจากผนังบนถึงแนวก้าน
    const wallCol = x => { let c = 0; for (let y = y0; y <= y0 + Math.max(4, (y1 - y0) * .3); y++) if (ink(x, y)) c++; return c >= Math.max(3, (y1 - y0) * .3 * .8); };
    let wl = null, wr = null; for (let x = bw - 8; x <= bw + 8; x++) if (wallCol(x) && Math.abs(x - bw) <= 8) { if (wl == null) wl = x; wr = x; }
    if (wl == null) wl = wr = bw;
    let r0 = -1, r1 = -1; const ox = bw - dir * 6;            // แนวก้านตรงที่ออกจากกระบอก
    for (let y = y0 + 1; y < y1; y++) if (ink(ox, y)) { if (r0 < 0) r0 = y; r1 = y; }
    if (r0 < 0) { r0 = r1 = Math.round(rod.y ?? (y0 + y1) / 2); }
    // สปริงในกระบอก (กระบอกสูบทางเดียว): มีเส้นอยู่เหนือแนวก้าน ระหว่างลูกสูบกับผนังด้านก้าน
    let spring = false, p0 = null, p1 = null;
    if (pis.length) {
      p0 = Math.min(...pis); p1 = Math.max(...pis);
      const a0 = left ? bw + 3 : p1 + 2, a1 = left ? p0 - 2 : bw - 3; let n = 0;
      for (let x = a0; x <= a1; x++) { let hit = false; for (let y = y0 + 3; y < r0 - 2; y++) if (ink(x, y)) { hit = true; break; } if (hit) n++; }
      spring = a1 - a0 > 8 && n > (a1 - a0) * .2;
      if (spring) { const room = left ? p0 - 1 - (bw + 3) : (bw - 2) - (p1 + 1); s1 = left ? Math.max(s1, -room * .72) : Math.min(s1, room * .72); }
    }
    return { y0, y1, cap, bw, s0, s1, left, r0, r1, spring, p0, p1, wl, wr };
  } catch (e) { return null; }
}
/* ---------- start ---------- */
await Promise.all(LAB.filter(isCyl).flatMap(t => ['symbol', 'real'].map(async v => {
  const V = DEV[t][v]; if (!V || !V.img || (v === 'symbol' && useMove(t))) return;
  const has = V.rod && V.rod.tip != null && V.rod.body != null;
  const r = await detectRod(V.img, V.w, V.h, has ? V.rod : null);
  if (r && !r.ok) V.rod = Object.assign({}, V.rod, r);   // ไม่มีจุด หรือจุดเดิมไม่ได้อยู่บนก้าน → ใช้จุดที่หาใหม่
  if (v === 'symbol' && V.rod && V.rod.tip != null) { const cs = await analyzeCyl(V.img, V.w, V.h, V.rod); if (cs) V.rod.cs = cs; }
})));
defs();
let m0 = 'sym'; try { m0 = localStorage.getItem('pn-mode') || 'sym'; } catch (e) {}
setMode(m0);
loadEx(1); hist = [];
drawHome();
window.addEventListener('hashchange', showView);
showView();
let last = performance.now();
function frame(t) { const dt = Math.min(.05, (t - last) / 1000); last = t; if (document.body.dataset.view === 'lab') { solve(); tick(dt); render(); } requestAnimationFrame(frame); }
requestAnimationFrame(frame);
})();
