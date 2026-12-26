/* หน้าหลังบ้าน: จัดการข้อมูลอุปกรณ์ใน data/devices.json
   ไม่มีฐานข้อมูล ข้อมูลทั้งหมดอยู่ในไฟล์ JSON ไฟล์เดียว
   - ระหว่างแก้ไข เก็บเป็น "ร่าง" ใน localStorage ของเบราว์เซอร์นี้
   - เผยแพร่จริงโดย ดาวน์โหลด devices.json ไปแทนไฟล์เดิม หรือ บันทึกขึ้น GitHub ผ่าน API */
/* รหัสผ่านหลังบ้าน: เก็บเป็นค่า SHA-256 ไม่เก็บรหัสจริงไว้ในไฟล์
   เปลี่ยนรหัสผ่าน: ดูวิธีใน README.md หัวข้อ "เปลี่ยนรหัสผ่านหลังบ้าน" */
const ADMIN_PASSWORD_SHA256 = 'fc4e599ed8a66103443827306bd2981b2be0fff46182298988d4f3e0877dd8a9';

(async () => {
const $ = id => document.getElementById(id);
/* ---------- password gate ---------- */
async function sha256(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
const unlocked = () => { try { return sessionStorage.getItem('pn-admin') === ADMIN_PASSWORD_SHA256; } catch (e) { return false; } };
if (!unlocked()) {
  document.body.classList.add('locked');
  await new Promise(done => {
    $('gateForm').addEventListener('submit', async e => {
      e.preventDefault();
      const ok = (await sha256($('gatePw').value)) === ADMIN_PASSWORD_SHA256;
      if (!ok) { $('gateErr').hidden = false; $('gatePw').select(); return; }
      try { sessionStorage.setItem('pn-admin', ADMIN_PASSWORD_SHA256); } catch (_) {}
      document.body.classList.remove('locked'); done();
    });
  });
}
$('bLogout').onclick = () => { try { sessionStorage.removeItem('pn-admin'); sessionStorage.removeItem('pn-gh-token'); } catch (e) {} location.reload(); };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const status = (msg, err) => { const s = $('status'); s.textContent = msg; s.className = err ? 'err' : ''; clearTimeout(status.t); if (msg) status.t = setTimeout(() => s.textContent = '', 6000); };

/* พฤติกรรมในหน้าวาดวงจร และรูต่อที่ต้องมีของแต่ละแบบ */
const P = (id, t, o = {}) => ({ id, t, ...o });
const V32 = [P('2', 'ทางออกใช้งาน'), P('1', 'ลมเข้า'), P('3', 'ระบายทิ้ง', { ex: true })];
const BEH = {
  none:      { label: 'แสดงในหน้าความรู้อย่างเดียว (ไม่ใช้ในวงจร)', ports: null },
  source:    { label: 'แหล่งจ่ายลม (ปั๊มลม/ถังลม)', ports: [P('P', 'ทางจ่ายลมออก')] },
  pass:      { label: 'ลมผ่านตรง 1 ↔ 2 (เช่น ชุด FRL ตัวกรอง)', ports: [P('1', 'ลมเข้า'), P('2', 'ลมออก')] },
  manifold:  { label: 'ตัวกระจายลม มีวาล์วเปิด–ปิด', ports: [P('in', 'ลมเข้า', { l: 'เข้า' })].concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => P('t' + i, 'ช่องจ่ายลม ' + i, { seal: true, l: '' + i }))), free: true },
  flow:      { label: 'วาล์วควบคุมอัตราการไหล (หรี่ 1 → 2)', ports: [P('1', 'ทางที่ 1'), P('2', 'ทางที่ 2')] },
  v32push:   { label: 'วาล์ว 3/2 ปกติปิด – ปุ่มกด', ports: V32 },
  v32roller: { label: 'วาล์ว 3/2 ปกติปิด – ลูกกลิ้ง (ลิมิตสวิตช์)', ports: V32 },
  v32pilot:  { label: 'วาล์ว 3/2 ปกติปิด – สั่งด้วยลมที่รู 12', ports: V32.concat([P('12', 'สัญญาณลมสั่งงาน', { pil: true })]) },
  v52:       { label: 'วาล์ว 5/2 สั่งด้วยลมสองทาง (14 / 12)', ports: [P('4', 'ทางออก A (ดันออก)'), P('2', 'ทางออก B (ดึงกลับ)'), P('5', 'ระบายของ 4', { ex: true }), P('1', 'ลมเข้า'), P('3', 'ระบายของ 2', { ex: true }), P('14', 'สัญญาณ 14 (1→4)', { pil: true }), P('12', 'สัญญาณ 12 (1→2)', { pil: true })] },
  cyl1:      { label: 'กระบอกสูบทางเดียว (สปริงดันกลับ)', ports: [P('1', 'ลมเข้า')] },
  cyl2:      { label: 'กระบอกสูบสองทาง (A ยื่นออก / B หดกลับ)', ports: [P('A', 'ลมเข้าด้านท้าย → ยื่นออก'), P('B', 'ลมเข้าด้านก้าน → หดกลับ')] }
};
const PREFIX = { source: '0P', pass: '0Z', manifold: '0Z', flow: '1V', v32push: '1S', v32roller: '1S', v32pilot: '1V', v52: '1V', cyl1: 'A', cyl2: 'A' };
const isCylB = b => b === 'cyl1' || b === 'cyl2';
const DIRS = { u: 'ขึ้น', d: 'ลง', l: 'ซ้าย', r: 'ขวา' };
const EXAMPLES = ['— ไม่มี —', '1. ควบคุมกระบอกสูบทางเดียวโดยตรง', '2. ควบคุมกระบอกสูบสองทางผ่านวาล์ว 5/2', '3. เดินหน้า–ถอยกลับอัตโนมัติ'];

/* ---------- load ---------- */
let DATA, cur = null, placing = null;
async function loadLive() { const r = await fetch('data/devices.json', { cache: 'no-cache' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }
try { const d = localStorage.getItem('pn-draft'); if (d) { DATA = JSON.parse(d); status('โหลดข้อมูลร่างที่ยังไม่ได้เผยแพร่จากเบราว์เซอร์นี้'); } } catch (e) {}
if (!DATA) {
  try { DATA = await loadLive(); }
  catch (e) { status('โหลด data/devices.json ไม่ได้ ต้องเปิดผ่านเว็บเซิร์ฟเวอร์ (ดู README.md) หรือกด “นำเข้า JSON”', true); DATA = { version: 1, devices: [] }; }
}
const L = () => DATA.devices;

function saveDraft() {
  try { localStorage.setItem('pn-draft', JSON.stringify(DATA)); return true; }
  catch (e) { status('พื้นที่เก็บร่างในเบราว์เซอร์เต็ม (รูปภาพใหญ่เกินไป) ให้ดาวน์โหลด devices.json แทน', true); return false; }
}
let saveT; const touch = () => { clearTimeout(saveT); saveT = setTimeout(saveDraft, 300); drawList(); };

/* ---------- list ---------- */
function drawList() {
  $('devList').innerHTML = L().map((d, i) => `<li data-i="${i}" ${d === cur ? 'aria-current="true"' : ''}><img alt="" src="${esc(d.real?.img || d.symbol?.img || '')}"><div><b>${esc(d.name || '(ยังไม่ตั้งชื่อ)')}</b><small>${esc(d.id)} · ${esc(BEH[d.behavior]?.label.split(' (')[0] || '')}</small></div><div class="mv"><button data-mv="-1" aria-label="เลื่อนขึ้น">▲</button><button data-mv="1" aria-label="เลื่อนลง">▼</button></div></li>`).join('');
}
$('devList').addEventListener('click', e => {
  const li = e.target.closest('li'); if (!li) return; const i = +li.dataset.i;
  const mv = e.target.closest('[data-mv]');
  if (mv) { const j = i + +mv.dataset.mv; if (j < 0 || j >= L().length) return; [L()[i], L()[j]] = [L()[j], L()[i]]; touch(); return; }
  cur = L()[i]; placing = null; drawEditor(); drawList();
  if (isCylB(cur.behavior)) for (const v of ['symbol', 'real']) { const V = cur[v]; if (V?.img && V.rod?.tip != null && V.rod?.body != null) detectRod(V.img, V.w, V.h, V.rod).then(r => { if (r && !r.ok) status(`จุดก้านสูบบน${v === 'symbol' ? 'รูปสัญลักษณ์' : 'รูปอุปกรณ์จริง'}ไม่ได้อยู่บนก้าน กด “หาอัตโนมัติ” ใต้รูปนั้นเพื่อแก้`, true); }); }
});
$('bAdd').onclick = () => {
  let n = 1; while (L().some(d => d.id === 'device' + n)) n++;
  const d = { id: 'device' + n, name: 'อุปกรณ์ใหม่', short: '', category: 'วาล์ว', behavior: 'none', prefix: 'X', fn: '', how: [], tip: '', example: null, ports: [], symbol: { img: '', w: 300, h: 160, scale: .8, ports: {} }, real: { img: '', w: 400, h: 300, width: 170, ports: {} } };
  L().push(d); cur = d; placing = null; touch(); drawEditor();
  status('เพิ่มอุปกรณ์ใหม่แล้ว กรอกข้อมูลและอัปโหลดรูปด้านขวา');
};

/* ---------- editor ---------- */
function field(label, key, val, type = 'text', extra = '') { return `<label>${label}<input data-k="${key}" type="${type}" value="${esc(val ?? '')}" ${extra}></label>`; }
function drawEditor() {
  const ed = $('editor'); const d = cur;
  if (!d) { ed.innerHTML = `<h2>เลือกอุปกรณ์ทางซ้ายเพื่อแก้ไข</h2><p class="note">หรือกด “+ เพิ่มอุปกรณ์ใหม่” แก้ไขเสร็จแล้วกด “ดูตัวอย่างบนเว็บ” เพื่อตรวจ แล้ว “บันทึกขึ้น GitHub” หรือ “ดาวน์โหลด devices.json” เพื่อเผยแพร่</p>`; return; }
  const cats = [...new Set(L().map(x => x.category).filter(Boolean))];
  const B = BEH[d.behavior] || BEH.none, freePorts = !B.ports || B.free;
  ed.innerHTML = `
  <h2>${esc(d.name || 'อุปกรณ์')}</h2><p class="note">ทุกการแก้ไขถูกเก็บเป็นร่างอัตโนมัติในเบราว์เซอร์นี้ ยังไม่ขึ้นเว็บจริงจนกว่าจะเผยแพร่</p>
  <h3>ข้อมูลทั่วไป</h3>
  <div class="grid2">
    ${field('ชื่ออุปกรณ์', 'name', d.name)}
    ${field('รหัส (a–z, 0–9, ขีด) ใช้อ้างอิงในระบบ', 'id', d.id, 'text', 'pattern="[a-z0-9\\-]+"')}
    ${field('คำอธิบายสั้น (แสดงบนการ์ด)', 'short', d.short)}
    <label>หมวดหมู่<input data-k="category" list="cats" value="${esc(d.category)}"><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
    <label>พฤติกรรมในหน้าวาดวงจร<select data-k="behavior">${Object.entries(BEH).map(([k, v]) => `<option value="${k}" ${k === d.behavior ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
    ${field('ตัวอักษรนำหน้าชื่อในวงจร (เช่น 1V, 1S, 0Z)', 'prefix', d.prefix)}
    <label>ปุ่ม “ลองใช้ในหน้าวาดวงจร” เปิดวงจรตัวอย่าง<select data-k="example">${EXAMPLES.map((t, i) => `<option value="${i - 1}" ${(d.example ?? -1) === i - 1 ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
  </div>
  <h3>เนื้อหาหน้าความรู้</h3>
  <div class="grid2">
    <label>หน้าที่<textarea data-k="fn">${esc(d.fn)}</textarea></label>
    <label>หลักการทำงาน (บรรทัดละ 1 ข้อ)<textarea data-k="how">${esc((d.how || []).join('\n'))}</textarea></label>
    <label>ข้อควรรู้ / ข้อควรระวัง<textarea data-k="tip">${esc(d.tip)}</textarea></label>
  </div>
  <h3>รูต่อ</h3>
  <p class="note">${B.ports && !B.free ? 'รหัสรูถูกกำหนดตามพฤติกรรมที่เลือก แก้ได้เฉพาะความหมาย' : 'เพิ่ม/ลบรูได้เอง'} · “ระบายทิ้ง” = ไม่ต้องต่อสาย · “ไม่รั่ว” = ปล่อยว่างได้โดยไม่เตือนลมรั่ว</p>
  <table><thead><tr><th style="width:90px">รหัสรู</th><th>ความหมาย</th><th style="width:70px">ระบายทิ้ง</th><th style="width:60px">ไม่รั่ว</th>${freePorts ? '<th style="width:50px"></th>' : ''}</tr></thead><tbody>
  ${d.ports.map((p, i) => `<tr><td><input data-p="${i}" data-pk="id" value="${esc(p.id)}" ${freePorts ? '' : 'readonly'}></td><td><input data-p="${i}" data-pk="t" value="${esc(p.t)}"></td><td><input type="checkbox" data-p="${i}" data-pk="ex" ${p.ex ? 'checked' : ''}></td><td><input type="checkbox" data-p="${i}" data-pk="seal" ${p.seal ? 'checked' : ''}></td>${freePorts ? `<td><button data-delp="${i}" class="danger" aria-label="ลบรู">×</button></td>` : ''}</tr>`).join('')}
  </tbody></table>${freePorts ? '<button id="bAddPort" style="margin-top:8px">+ เพิ่มรู</button>' : ''}
  <h3>รูปภาพและตำแหน่งรูต่อ</h3>
  <p class="note">อัปโหลดรูป แล้วกดชื่อรูด้านล่างรูป จากนั้นคลิกบนรูปตรงตำแหน่งข้อต่อจริง ทิศทางคือด้านที่สายลมวิ่งออกจากรู</p>
  <div class="imgs">${imgBox('symbol', 'รูปสัญลักษณ์', d)}${imgBox('real', 'รูปอุปกรณ์จริง', d)}</div>
  <details style="margin-top:18px"><summary>ตั้งค่าขั้นสูง: การเคลื่อนไหวของรูป (JSON)</summary>
    <p class="note">ไม่ต้องกรอกก็ใช้งานได้ ถ้าไม่ตั้ง วาล์วที่ทำงานจะมีกรอบสีส้ม และกระบอกสูบจะแสดงแถบระยะชัก รายละเอียดแต่ละค่าอยู่ใน README.md หัวข้อ “โครงสร้างข้อมูล”</p>
    <div class="grid2"><label>symbol.anim<textarea data-json="symbol.anim" rows="5">${esc(d.symbol?.anim ? JSON.stringify(d.symbol.anim) : '')}</textarea></label>
    <label>real (button, handle)<textarea data-json="real.extra" rows="5">${esc(JSON.stringify(Object.fromEntries(['button', 'handle'].filter(k => d.real?.[k]).map(k => [k, d.real[k]]))))}</textarea></label></div>
  </details>
  <div class="actions"><button id="bDup">ทำสำเนาอุปกรณ์นี้</button><button id="bDel" class="danger">ลบอุปกรณ์นี้</button></div>`;
  bindEditor();
}
function imgBox(view, title, d) {
  const V = d[view] || {}, isSym = view === 'symbol';
  return `<div class="imgbox" data-view="${view}"><h4>${title}</h4>
  <div class="stage">${V.img ? stageSvg(view, d) : '<div class="empty">ยังไม่มีรูป</div>'}</div>
  <div class="pchips">${d.ports.map(p => { const q = V.ports?.[p.id]; return `<button data-place="${view}|${esc(p.id)}" class="${q ? 'set' : ''}" aria-pressed="${placing && placing.view === view && placing.id === p.id}">${esc(p.id)}${q ? ' · ' + DIRS[q[2]] : ''}</button>`; }).join('') || '<span class="note">ยังไม่มีรูต่อ</span>'}</div>
  ${isCylB(d.behavior) ? `<p class="note"><b>ก้านสูบ:</b> ระบบหาจุดให้อัตโนมัติ ถ้าเส้นสีส้มไม่ตรง กดปุ่มแล้วคลิกบนรูปเพื่อแก้</p>${placing && placing.view === view && placing.id.startsWith('@') ? `<p class="note" style="color:#c2410c"><b>คลิกบนรูปที่${placing.id === '@tip' ? 'ปลายก้านสูบ' : 'จุดที่ก้านออกจากตัวกระบอก'}</b></p>` : ''}<div class="pchips rod"><button data-autorod="${view}">หาอัตโนมัติ</button>${[['@tip', 'ปลายก้านสูบ'], ['@body', 'จุดที่ก้านออกจากตัวกระบอก']].map(([id, l]) => `<button data-place="${view}|${id}" class="${V.rod?.[id.slice(1)] != null ? 'set' : ''}" aria-pressed="${placing && placing.view === view && placing.id === id}">${l}${V.rod?.[id.slice(1)] != null ? ' ✓' : ''}</button>`).join('')}</div>` : ''}
  <div class="irow">
    <label>อัปโหลดรูป<input type="file" accept="image/*" data-up="${view}"></label>
    <label class="check"><input type="checkbox" data-cut="${view}" ${isSym ? 'checked' : 'checked'}> ลบพื้นหลังสีขาว</label>
  </div>
  <div class="irow">${isSym && isCylB(d.behavior) ? `<label>ระยะยืดของก้าน (px ของรูป)<input type="number" step="10" min="10" max="2000" data-num="symbol.rod.travel" value="${V.rod?.travel ?? Math.round((V.w || 300) * .3)}"></label>` : ''}${isSym ? `<label>ขนาดในวงจร (เท่าของรูป)<input type="number" step="0.05" min="0.1" max="3" data-num="symbol.scale" value="${V.scale ?? 1}"></label>` : `<label>ความกว้างในวงจร (px)<input type="number" step="10" min="40" max="800" data-num="real.width" value="${V.width ?? 170}"></label>`}
  ${placing && placing.view === view && !placing.id.startsWith('@') ? `<label>ทิศทางสายของรู ${esc(placing.id)}<select data-dir="${view}">${Object.entries(DIRS).map(([k, v]) => `<option value="${k}" ${(V.ports?.[placing.id]?.[2] || 'd') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>` : ''}</div>
  </div>`;
}
function stageSvg(view, d) {
  const V = d[view], r = Math.max(V.w, V.h) / 80;
  const marks = d.ports.map(p => { const q = V.ports?.[p.id]; if (!q) return ''; const hot = placing && placing.view === view && placing.id === p.id; const v = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] }[q[2]] || [0, 1];
    return `<line x1="${q[0]}" y1="${q[1]}" x2="${q[0] + v[0] * r * 4}" y2="${q[1] + v[1] * r * 4}" stroke="${hot ? '#f26b1d' : '#1f7ae0'}" stroke-width="${r / 2.5}"/><circle cx="${q[0]}" cy="${q[1]}" r="${r * 1.4}" fill="${hot ? '#f26b1d' : '#1f7ae0'}" stroke="#fff" stroke-width="${r / 3}"/><text x="${q[0]}" y="${q[1] + r * .55}" font-size="${r * 1.5}" text-anchor="middle" fill="#fff" font-family="sans-serif">${esc(p.l || p.id)}</text>`; }).join('');
  const rods = isCylB(d.behavior) && V.rod ? [['tip', 'ปลายก้าน'], ['body', 'ก้านออกจากกระบอก']].filter(([k]) => V.rod[k] != null).map(([k, l]) => `<line x1="${V.rod[k]}" y1="0" x2="${V.rod[k]}" y2="${V.h}" stroke="#f26b1d" stroke-width="${r / 3}" stroke-dasharray="${r} ${r / 2}"/><text x="${V.rod[k]}" y="${k === 'tip' ? -r * 1.5 : V.h + r * 3}" font-size="${r * 1.6}" text-anchor="middle" fill="#f26b1d" font-family="sans-serif">${l}</text>`).join('') : '';
  return `<svg viewBox="${-r * 6} ${-r * 6} ${V.w + r * 12} ${V.h + r * 12}" data-stage="${view}"><image href="${esc(V.img)}" width="${V.w}" height="${V.h}"/><rect width="${V.w}" height="${V.h}" fill="none" stroke="#c9d4df" stroke-dasharray="${r} ${r}" stroke-width="${r / 5}"/>${rods}${marks}</svg>`;
}
function setPath(o, path, v) { const k = path.split('.'); let x = o; while (k.length > 1) { const a = k.shift(); x = x[a] = x[a] || {}; } x[k[0]] = v; }
function bindEditor() {
  const d = cur, ed = $('editor');
  ed.querySelectorAll('[data-k]').forEach(el => el.addEventListener('change', () => {
    const k = el.dataset.k; let v = el.value;
    if (k === 'id') { v = v.toLowerCase().replace(/[^a-z0-9-]/g, ''); if (!v || L().some(x => x !== d && x.id === v)) { status('รหัสซ้ำหรือว่าง ใช้ไม่ได้', true); el.value = d.id; return; } }
    if (k === 'how') v = v.split('\n').map(s => s.trim()).filter(Boolean);
    if (k === 'example') v = +v < 0 ? null : +v;
    if (k === 'behavior') { applyBehavior(d, v); d.behavior = v; if (!d.prefix || d.prefix === 'X') d.prefix = PREFIX[v] || 'X'; touch(); drawEditor(); return; }
    d[k] = v; touch(); if (k === 'name') ed.querySelector('h2').textContent = v;
  }));
  ed.querySelectorAll('[data-p]').forEach(el => el.addEventListener('change', () => {
    const p = d.ports[+el.dataset.p], k = el.dataset.pk;
    if (k === 'id') { const nv = el.value.trim(); if (!nv || d.ports.some(q => q !== p && q.id === nv)) { el.value = p.id; return status('รหัสรูซ้ำหรือว่าง', true); } for (const v of ['symbol', 'real']) if (d[v]?.ports?.[p.id]) { d[v].ports[nv] = d[v].ports[p.id]; delete d[v].ports[p.id]; } p.id = nv; }
    else if (el.type === 'checkbox') { if (el.checked) p[k] = true; else delete p[k]; }
    else p[k] = el.value;
    touch(); drawEditor();
  }));
  ed.querySelectorAll('[data-delp]').forEach(el => el.onclick = () => { const p = d.ports.splice(+el.dataset.delp, 1)[0]; for (const v of ['symbol', 'real']) delete d[v]?.ports?.[p.id]; touch(); drawEditor(); });
  const ap = $('bAddPort'); if (ap) ap.onclick = () => { let n = 1; while (d.ports.some(p => p.id === 'p' + n)) n++; d.ports.push({ id: 'p' + n, t: '' }); touch(); drawEditor(); };
  ed.querySelectorAll('[data-place]').forEach(el => el.onclick = () => { const [view, id] = el.dataset.place.split('|'); placing = placing && placing.view === view && placing.id === id ? null : { view, id }; drawEditor(); });
  ed.querySelectorAll('[data-stage]').forEach(s => s.addEventListener('click', e => {
    if (!placing || placing.view !== s.dataset.stage) return status('กดชื่อรูใต้รูปก่อน แล้วค่อยคลิกบนรูป', true);
    const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const q = pt.matrixTransform(s.getScreenCTM().inverse());
    if (placing.id.startsWith('@')) {
      const V = d[placing.view], k = placing.id.slice(1);
      if (q.x < 0 || q.x > V.w || q.y < 0 || q.y > V.h) return status('คลิกให้อยู่บนตัวรูป (ห้ามคลิกนอกกรอบรูป)', true);
      V.rod = V.rod || {}; V.rod[k] = Math.round(q.x); if (k === 'tip') V.rod.y = Math.round(q.y);
      if (k === 'body' && V.rod.tip != null) detectRod(V.img, V.w, V.h, V.rod).then(r => { if (r && !r.ok) status('สองจุดนี้ไม่ได้อยู่บนก้านสูบ: ให้คลิก “ปลายก้าน” ตรงที่ก้านเงินต่อกับหัวก้าน และ “จุดที่ก้านออกจากตัวกระบอก” ตรงที่ก้านโผล่ออกจากตัวกระบอก ทั้งสองจุดอยู่บนก้านเงินเส้นเดียวกัน หรือกด “หาอัตโนมัติ”', true); else status('ตั้งจุดก้านสูบแล้ว'); });
      if (V.rod.tip != null && V.rod.body != null && placing.view === 'symbol') delete V.anim;   // ใช้ 2 จุดแทนค่าเคลื่อนไหวแบบเดิม
      placing = k === 'tip' ? { view: placing.view, id: '@body' } : null; touch(); drawEditor(); return;
    }
    const V = d[placing.view]; V.ports = V.ports || {}; const old = V.ports[placing.id];
    V.ports[placing.id] = [Math.round(q.x), Math.round(q.y), old?.[2] || guessDir(q, V)];
    const i = d.ports.findIndex(p => p.id === placing.id), nx = d.ports.slice(i + 1).find(p => !V.ports[p.id]);
    placing = nx ? { view: placing.view, id: nx.id } : placing; touch(); drawEditor();
  }));
  ed.querySelectorAll('[data-dir]').forEach(el => el.onchange = () => { const V = d[el.dataset.dir]; if (V.ports?.[placing.id]) { V.ports[placing.id][2] = el.value; touch(); drawEditor(); } });
  ed.querySelectorAll('[data-autorod]').forEach(el => el.onclick = async () => { const v = el.dataset.autorod, V = d[v]; if (!V?.img) return status('ยังไม่มีรูป', true); const rr = await detectRod(V.img, V.w, V.h); if (!rr) { placing = { view: v, id: '@tip' }; drawEditor(); return status('หาก้านสูบในรูปไม่เจอ ให้คลิกตั้งเอง 2 จุดบนรูป', true); } const { auto, ...p } = rr; V.rod = Object.assign({}, V.rod, p); if (v === 'symbol') delete V.anim; touch(); drawEditor(); status('ตั้งจุดก้านสูบอัตโนมัติแล้ว'); });
  ed.querySelectorAll('[data-num]').forEach(el => el.onchange = () => { setPath(d, el.dataset.num, +el.value); touch(); });
  ed.querySelectorAll('[data-up]').forEach(el => el.onchange = async () => {
    const f = el.files[0]; if (!f) return; const view = el.dataset.up, cut = ed.querySelector(`[data-cut="${view}"]`).checked;
    status('กำลังประมวลผลรูป…');
    try { const r = await processImage(f, cut, view === 'symbol' ? 700 : 800); const V = d[view] = d[view] || {}; const sx = V.w ? r.w / V.w : 1, sy = V.h ? r.h / V.h : 1;
      if (V.ports && V.img) for (const k in V.ports) { V.ports[k][0] = Math.round(V.ports[k][0] * sx); V.ports[k][1] = Math.round(V.ports[k][1] * sy); }
      if (V.rod && V.img) { for (const k of ['tip', 'body', 'travel']) if (V.rod[k] != null) V.rod[k] = Math.round(V.rod[k] * sx); if (V.rod.y != null) V.rod.y = Math.round(V.rod.y * sy); }
      Object.assign(V, { img: r.url, w: r.w, h: r.h }); if (view === 'symbol') delete V.anim; else { delete V.button; delete V.handle; }
      if (isCylB(d.behavior)) { const rr = await detectRod(r.url, r.w, r.h); if (rr) { const { auto, ...p } = rr; V.rod = Object.assign({}, V.rod, p); if (view === 'symbol') delete V.anim; } }
      placing = d.ports[0] ? { view, id: d.ports[0].id } : null; touch(); drawEditor(); status('อัปโหลดรูปแล้ว ' + r.w + '×' + r.h + ' px ต่อไปคลิกวางตำแหน่งรูต่อบนรูป' + (isCylB(d.behavior) ? ' (ระบบหาจุดก้านสูบให้แล้ว ตรวจเส้นสีส้มบนรูป)' : ''));
    } catch (e) { status('อ่านไฟล์รูปไม่ได้', true); }
  });
  ed.querySelectorAll('[data-json]').forEach(el => el.onchange = () => {
    let v = null; try { v = el.value.trim() ? JSON.parse(el.value) : null; } catch (e) { return status('JSON ไม่ถูกต้อง: ' + e.message, true); }
    if (el.dataset.json === 'symbol.anim') { if (v) d.symbol.anim = v; else delete d.symbol.anim; }
    else { for (const k of ['button', 'handle']) delete d.real[k]; Object.assign(d.real, v || {}); }
    touch(); status('บันทึกค่าขั้นสูงแล้ว');
  });
  $('bDel').onclick = () => { if (!confirmInline($('bDel'), 'กดอีกครั้งเพื่อยืนยันการลบ')) return; DATA.devices = L().filter(x => x !== d); cur = null; touch(); drawEditor(); status('ลบอุปกรณ์แล้ว (ยังเป็นร่าง)'); };
  $('bDup').onclick = () => { const c = JSON.parse(JSON.stringify(d)); let n = 2; while (L().some(x => x.id === d.id + '-' + n)) n++; c.id = d.id + '-' + n; c.name = d.name + ' (สำเนา)'; L().splice(L().indexOf(d) + 1, 0, c); cur = c; touch(); drawEditor(); };
}
function confirmInline(btn, msg) { if (btn.dataset.sure) return true; btn.dataset.sure = 1; const t = btn.textContent; btn.textContent = msg; setTimeout(() => { delete btn.dataset.sure; btn.textContent = t; }, 3000); return false; }
function guessDir(q, V) { const dl = q.x, dr = V.w - q.x, du = q.y, dd = V.h - q.y, m = Math.min(dl, dr, du, dd); return m === dl ? 'l' : m === dr ? 'r' : m === du ? 'u' : 'd'; }
function applyBehavior(d, b) {
  const T = BEH[b].ports; if (!T) return;
  const old = Object.fromEntries(d.ports.map(p => [p.id, p]));
  d.ports = T.map(p => ({ ...p, t: old[p.id]?.t || p.t }));
  const keep = new Set(d.ports.map(p => p.id));
  for (const v of ['symbol', 'real']) if (d[v]?.ports) for (const k in d[v].ports) if (!keep.has(k)) delete d[v].ports[k];
}

/* ย่อรูป และลบพื้นหลังสีขาวที่ต่อกับขอบรูป (flood fill) */
async function processImage(file, cut, max) {
  const url = URL.createObjectURL(file); const img = new Image(); img.src = url; await img.decode(); URL.revokeObjectURL(url);
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.round(img.naturalWidth * s), h = Math.round(img.naturalHeight * s);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.drawImage(img, 0, 0, w, h);
  if (cut) {
    const im = g.getImageData(0, 0, w, h), a = im.data, seen = new Uint8Array(w * h), st = [];
    const white = i => a[i * 4] > 232 && a[i * 4 + 1] > 232 && a[i * 4 + 2] > 232;
    for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
    while (st.length) { const i = st.pop(); if (seen[i] || !white(i)) continue; seen[i] = 1; a[i * 4 + 3] = 0; const x = i % w; if (x > 0) st.push(i - 1); if (x < w - 1) st.push(i + 1); if (i >= w) st.push(i - w); if (i < w * (h - 1)) st.push(i + w); }
    for (let i = 0; i < w * h; i++) if (!seen[i] && a[i * 4 + 3]) { const x = i % w; if ((x > 0 && seen[i - 1]) || (x < w - 1 && seen[i + 1]) || (i >= w && seen[i - w]) || (i < w * (h - 1) && seen[i + w])) a[i * 4 + 3] = 140; }
    g.putImageData(im, 0, 0);
    // ตัดขอบที่โปร่งใสออก
    let x0 = w, y0 = h, x1 = 0, y1 = 0; for (let i = 0; i < w * h; i++) if (a[i * 4 + 3] > 20) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 > x0 && y1 > y0) { const c2 = document.createElement('canvas'); c2.width = x1 - x0 + 1; c2.height = y1 - y0 + 1; c2.getContext('2d').drawImage(cv, -x0, -y0); return { url: toUrl(c2), w: c2.width, h: c2.height }; }
  }
  return { url: toUrl(cv), w, h };
}
function toUrl(cv) { const u = cv.toDataURL('image/webp', .85); return u.startsWith('data:image/webp') ? u : cv.toDataURL('image/png'); }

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

/* ---------- validate & publish ---------- */
function validate() {
  const errs = [], ids = new Set();
  for (const d of L()) {
    const n = d.name || d.id;
    if (!/^[a-z0-9-]+$/.test(d.id)) errs.push(`${n}: รหัสต้องเป็น a–z 0–9 หรือขีด`);
    if (ids.has(d.id)) errs.push(`${n}: รหัสซ้ำ`); ids.add(d.id);
    if (!d.symbol?.img) errs.push(`${n}: ยังไม่มีรูปสัญลักษณ์`);
    if (!d.real?.img) errs.push(`${n}: ยังไม่มีรูปอุปกรณ์จริง`);
    if (isCylB(d.behavior)) for (const v of ['symbol', 'real']) if (!(d[v]?.anim?.move) && (d[v]?.rod?.tip == null || d[v]?.rod?.body == null)) errs.push(`${n}: ยังไม่ได้ตั้งจุดก้านสูบบน${v === 'symbol' ? 'รูปสัญลักษณ์' : 'รูปอุปกรณ์จริง'} (ระบบจะพยายามหาเองตอนเปิดเว็บ แนะนำให้กด “หาอัตโนมัติ” แล้วตรวจ)`);
    if (d.behavior !== 'none') for (const v of ['symbol', 'real']) { const miss = d.ports.filter(p => !d[v]?.ports?.[p.id]).map(p => p.id); if (miss.length) errs.push(`${n}: ยังไม่ได้วางรู ${miss.join(', ')} บน${v === 'symbol' ? 'รูปสัญลักษณ์' : 'รูปอุปกรณ์จริง'}`); }
  }
  return errs;
}
const jsonText = () => JSON.stringify(DATA, null, 1);
function checkOrWarn() { const e = validate(); if (e.length) status('ยังมีจุดที่ควรแก้ (' + e.length + '): ' + e.slice(0, 3).join(' · ') + (e.length > 3 ? ' …' : ''), true); return e; }
$('bPreview').onclick = () => { if (!saveDraft()) return; checkOrWarn(); try { localStorage.setItem('pn-preview', '1'); } catch (e) {} window.open('index.html#learn', '_blank'); };
$('bDownload').onclick = () => {
  checkOrWarn();
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([jsonText()], { type: 'application/json' })); a.download = 'devices.json'; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$('bCopyJson').onclick = async () => { try { await navigator.clipboard.writeText(jsonText()); status('คัดลอก JSON แล้ว นำไปวางแทนเนื้อหาไฟล์ data/devices.json'); } catch (e) { status('คัดลอกไม่ได้ในเบราว์เซอร์นี้', true); } };
$('fImport').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const o = JSON.parse(await f.text()); if (!Array.isArray(o.devices)) throw 0; DATA = o; cur = null; touch(); drawEditor(); status('นำเข้าแล้ว ' + o.devices.length + ' อุปกรณ์'); } catch (_) { status('ไฟล์นี้ไม่ใช่ devices.json ที่ถูกต้อง', true); } e.target.value = ''; };
$('bReset').onclick = async () => {
  if (!confirmInline($('bReset'), 'กดอีกครั้ง: ทิ้งร่างทั้งหมด')) return;
  try { localStorage.removeItem('pn-draft'); localStorage.removeItem('pn-preview'); } catch (e) {}
  try { DATA = await loadLive(); cur = null; drawList(); drawEditor(); status('โหลดข้อมูลจริงแล้ว'); } catch (e) { status('โหลดข้อมูลจริงไม่ได้', true); }
};

/* commit ไฟล์ขึ้น GitHub ด้วย REST API (PUT /repos/{owner}/{repo}/contents/{path}) */
const dlg = $('ghDlg');
try { const g = JSON.parse(localStorage.getItem('pn-gh') || '{}'); for (const k of ['Owner', 'Repo', 'Branch', 'Path']) if (g[k]) $('gh' + k).value = g[k]; $('ghToken').value = sessionStorage.getItem('pn-gh-token') || ''; } catch (e) {}
$('bGithub').onclick = () => { $('ghOut').textContent = ''; dlg.showModal(); };
function b64(str) { const bytes = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
$('ghForm').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'go') return;
  e.preventDefault();
  const v = k => $('gh' + k).value.trim(), out = $('ghOut');
  try { localStorage.setItem('pn-gh', JSON.stringify({ Owner: v('Owner'), Repo: v('Repo'), Branch: v('Branch'), Path: v('Path') })); sessionStorage.setItem('pn-gh-token', v('Token')); } catch (_) {}
  const errs = validate(); if (errs.length) { out.textContent = 'ข้อมูลยังไม่ครบ: ' + errs.slice(0, 3).join(' · '); return; }
  const api = `https://api.github.com/repos/${encodeURIComponent(v('Owner'))}/${encodeURIComponent(v('Repo'))}/contents/${v('Path').split('/').map(encodeURIComponent).join('/')}`;
  const H = { Authorization: 'Bearer ' + v('Token'), Accept: 'application/vnd.github+json' };
  out.textContent = 'กำลังบันทึก…';
  try {
    let sha; const g = await fetch(api + '?ref=' + encodeURIComponent(v('Branch')), { headers: H });
    if (g.ok) sha = (await g.json()).sha; else if (g.status !== 404) throw new Error('อ่านไฟล์เดิมไม่ได้ (' + g.status + ')');
    const r = await fetch(api, { method: 'PUT', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: v('Msg') || 'อัปเดตข้อมูลอุปกรณ์', content: b64(jsonText()), branch: v('Branch'), sha }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error((j.message || 'HTTP ' + r.status)); }
    out.textContent = 'บันทึกขึ้น GitHub แล้ว เว็บจริงจะอัปเดตภายใน 1–2 นาที';
    try { localStorage.removeItem('pn-preview'); } catch (_) {}
    status('เผยแพร่ขึ้น GitHub แล้ว');
  } catch (err) { out.textContent = 'บันทึกไม่สำเร็จ: ' + err.message + ' (ตรวจชื่อ repo, branch และสิทธิ์ของ token)'; }
});

drawList(); drawEditor();
})();
