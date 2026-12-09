'use strict';
const TYPES = { '01': 'ใช้งานได้', '02': 'ตรวจสอบคุณภาพ', '07': 'ระงับ' };
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('tr.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tr.' + k, JSON.stringify(v)); } catch {} }
};
const DEMO = [
  ['TR00-000001', '1001', '01'], ['TR00-000002', '1001', '07'], ['TR00-000003', '2201', '02']
].map(([serial, place, type]) => ({ serial, place, type, desc: 'ข้อมูลตัวอย่าง', maker: 'DEMO', makerNo: '', equip: '', counted: false }));

let cfg = store.get('cfg', { url: '', key: '', by: '' });
let items = store.get('items', []);
let queue = store.get('queue', []);   // รายการที่ยังไม่ได้ส่งขึ้นชีต
let syncing = false, lastError = '', lastQuery = '', lastFlush = '';

let batch = store.get('batch', []);   // สแกนแล้ว รอครบชุดจึงลงสี
const batchSize = () => Math.min(100, Math.max(1, Math.floor(Number(store.get('size', 10))) || 10));
const inBatch = serial => batch.some(c => c.serial === serial);

// รับค่าตั้งค่าจากลิงก์ (ส่วนหลัง # ไม่ถูกส่งไปที่เซิร์ฟเวอร์)
function readSetupLink() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.get('url')) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (!isScriptUrl(p.get('url')) || !confirm('ใช้การตั้งค่าจากลิงก์นี้?')) return;
  saveConfig({ url: p.get('url'), key: p.get('key') || '', by: cfg.by });
}
const isScriptUrl = u => /^https:\/\/script\.google\.com\/.+\/exec$/.test(u);

function saveConfig(next) {
  if (next.url !== cfg.url) { items = []; queue = []; batch = []; store.set('items', items); store.set('queue', queue); store.set('batch', batch); }
  cfg = next; store.set('cfg', cfg); lastError = '';
}

const demo = () => !cfg.url;
const all = () => demo() ? DEMO : items;

async function sync() {
  if (demo() || syncing) return render();
  syncing = true; render();
  const sent = queue.slice();
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // เลี่ยง CORS preflight ของ Apps Script
      body: JSON.stringify({ key: cfg.key, changes: sent })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error);
    queue = queue.filter(c => !sent.some(s => s.id === c.id));
    items = data.items;
    queue.forEach(c => setLocal(c.serial, c.counted));
    const failed = data.results.filter(r => !r.ok);
    lastError = failed.length ? 'บันทึกไม่ได้: ' + failed.map(r => r.serial + ' ' + r.error).join(', ') : '';
    store.set('items', items); store.set('queue', queue);
  } catch (e) {
    lastError = e instanceof TypeError || e instanceof SyntaxError
      ? 'เชื่อมต่อชีตไม่ได้ (ตรวจสอบอินเทอร์เน็ตและ URL)' : e.message;
  }
  syncing = false; render();
  if (!lastError && queue.length) sync();
}

function setLocal(serial, counted) {
  all().filter(i => i.serial === serial).forEach(i => { i.counted = counted; });
}

function mark(item, counted) {
  const change = { id: Date.now() + '-' + Math.random(), serial: item.serial, counted,
    countedAt: $('place').value, by: cfg.by, at: new Date().toLocaleString('th-TH') };
  navigator.vibrate?.(counted ? 80 : 20);
  if (!counted) return send([change]);
  if (!inBatch(item.serial)) batch.push(change);
  store.set('batch', batch);
  if (batch.length >= batchSize()) flushBatch(); else render();
}

// ลงสีทุกเครื่องในชุดพร้อมกัน
function flushBatch() {
  if (!batch.length) return render();
  const changes = batch;
  batch = []; store.set('batch', batch);
  navigator.vibrate?.([80, 60, 80]);
  send(changes);
  if (changes.length > 1) lastFlush = `ครบชุด ลงสีแล้ว ${changes.length} เครื่อง`;
  render();
}

function send(changes) {
  lastFlush = '';
  changes.forEach(c => setLocal(c.serial, c.counted));
  if (!demo()) {
    queue.push(...changes);
    store.set('queue', queue); store.set('items', items);
  }
  sync();
}

function removeFromBatch(serial) {
  batch = batch.filter(c => c.serial !== serial);
  store.set('batch', batch); render();
}

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

function card(i) {
  const here = $('place').value;
  const pending = !i.counted && inBatch(i.serial);
  const btn = el('button', { type: 'button', className: i.counted || pending ? '' : 'primary',
    textContent: i.counted ? 'ยกเลิก' : pending ? 'เอาออก' : 'นับ ✓' });
  btn.onclick = () => {
    if (pending) return removeFromBatch(i.serial);
    if (i.counted && !confirm('ยกเลิกการนับ ' + i.serial + ' ?')) return;
    if (!i.counted && here && i.place !== here &&
        !confirm(`${i.serial} อยู่ที่เก็บ ${i.place} ไม่ใช่ ${here}\nยืนยันว่านับแล้ว?`)) return;
    mark(i, !i.counted);
  };
  return el('div', { className: `card t${i.type}${i.counted ? ' done' : pending ? ' pending' : ''}` },
    el('div', { className: 'info' },
      el('div', { className: 'sn', textContent: i.serial + (i.counted ? ' ✓' : pending ? ' (รอลงสี)' : '') }),
      el('div', {}, `ที่เก็บ ${i.place} · `, el('span', { className: 'tag t' + i.type, textContent: `${i.type} ${TYPES[i.type] || ''}` })),
      el('div', { className: 'meta', textContent: [i.desc, i.maker, i.makerNo && 'เลขผู้ผลิต ' + i.makerNo].filter(Boolean).join(' · ') })),
    btn);
}

const norm = s => String(s || '').toUpperCase().replace(/[\s-]/g, '');

function find(q) {
  const n = norm(q);
  const exact = all().filter(i => norm(i.serial) === n);
  if (exact.length) return { exact: true, found: exact };
  return { exact: false, found: all().filter(i => [i.serial, i.makerNo, i.equip].some(v => norm(v).includes(n))) };
}

function search() {
  const q = $('q').value.trim();
  if (norm(q).length < 3) { lastQuery = ''; $('results').replaceChildren(el('div', { className: 'notice', textContent: 'พิมพ์อย่างน้อย 3 ตัวอักษร' })); return; }
  lastQuery = q;
  const { exact, found } = find(q);
  const here = $('place').value;
  const one = exact && found.length === 1 ? found[0] : null;
  if (one && $('auto').checked && !one.counted && !inBatch(one.serial) && (!here || one.place === here)) {
    $('q').value = '';
    mark(one, true);
  } else {
    $('q').select();
    renderResults();
  }
}

function renderResults() {
  const box = $('results');
  if (!lastQuery) return box.replaceChildren();
  const { found } = find(lastQuery);
  const here = $('place').value;
  const out = [];
  if (found.length === 1 && !found[0].counted && inBatch(found[0].serial))
    out.push(el('div', { className: 'notice', textContent: 'เครื่องนี้สแกนแล้ว อยู่ในชุดรอลงสี' }));
  if (!found.length) out.push(el('div', { className: 'notice', textContent: `ไม่พบ "${lastQuery}" ในชีต` }));
  if (found.length === 1 && here && found[0].place !== here)
    out.push(el('div', { className: 'notice', textContent: `ผิดที่เก็บ: ในชีตอยู่ที่ ${found[0].place} แต่กำลังนับ ${here}` }));
  out.push(...found.slice(0, 30).map(card));
  if (found.length > 30) out.push(el('p', { className: 'hint', textContent: `พบ ${found.length} รายการ แสดง 30 รายการแรก พิมพ์เพิ่มเพื่อกรอง` }));
  box.replaceChildren(...out);
}

function render() {
  const data = all();
  const places = [...new Set(data.map(i => i.place))].sort();
  const sel = $('place');
  const here = sel.value || store.get('place', '');
  sel.replaceChildren(el('option', { value: '', textContent: 'ทุกที่เก็บ' }),
    ...places.map(p => el('option', { value: p, textContent: 'ที่เก็บ ' + p })));
  sel.value = places.includes(here) ? here : '';

  const st = $('status');
  st.className = lastError || queue.length || demo() ? 'warn' : '';
  st.textContent = demo() ? 'โหมดตัวอย่าง: กด "ตั้งค่า" เพื่อเชื่อมกับ Google Sheet'
    : [syncing ? 'กำลังซิงก์…' : lastError || `ทั้งหมด ${data.length} รายการ`,
       queue.length ? `รอส่งขึ้นชีต ${queue.length} รายการ` : ''].filter(Boolean).join(' · ');

  const cell = list => `${list.filter(i => i.counted).length}/${list.length}`;
  const row = (label, list, place) => {
    const tr = el('tr', { className: place === sel.value ? 'sel' : '' },
      el('td', { textContent: label }),
      ...['01', '02', '07'].map(t => el('td', { textContent: cell(list.filter(i => i.type === t)) })),
      el('td', { textContent: cell(list) }));
    tr.onclick = () => { sel.value = place; changePlace(); };
    return tr;
  };
  $('summary').replaceChildren(
    el('thead', {}, el('tr', {}, ...['ที่เก็บ', '01', '02', '07', 'รวม'].map(t => el('th', { textContent: t })))),
    el('tbody', {}, ...places.map(p => row(p, data.filter(i => i.place === p), p)), row('รวมทั้งหมด', data, '')));

  const list = data.filter(i => (!sel.value || i.place === sel.value) &&
    (!$('fType').value || i.type === $('fType').value) &&
    (!$('fState').value || i.counted === ($('fState').value === 'done')));
  $('listTitle').textContent = `รายการ (${list.length})`;
  $('list').replaceChildren(...list.map(card));
  renderResults();
  renderBatch();
}

function renderBatch() {
  const size = batchSize();
  $('batch').hidden = !batch.length && !lastFlush;
  $('batchTitle').textContent = batch.length ? `ชุดนี้ ${batch.length}/${size} เครื่อง` : lastFlush;
  $('flush').hidden = $('batchBar').hidden = !batch.length;
  $('batchBar').max = size;
  $('batchBar').value = batch.length;
  $('batchList').replaceChildren(...batch.map(c => {
    const b = el('button', { type: 'button', textContent: c.serial + ' ✕', title: 'เอาออกจากชุด' });
    b.onclick = () => removeFromBatch(c.serial);
    return b;
  }));
}

function changePlace() { store.set('place', $('place').value); render(); }

$('searchForm').onsubmit = e => { e.preventDefault(); search(); };
$('place').onchange = changePlace;
$('fType').onchange = $('fState').onchange = render;
$('auto').checked = store.get('auto', true);
$('auto').onchange = () => store.set('auto', $('auto').checked);
$('refresh').onclick = sync;
$('size').value = batchSize();
$('size').onchange = () => {
  store.set('size', Number($('size').value));
  $('size').value = batchSize();
  if (batch.length >= batchSize()) flushBatch(); else render();
};
$('flush').onclick = flushBatch;
$('openSettings').onclick = () => {
  $('url').value = cfg.url; $('key').value = cfg.key; $('by').value = cfg.by;
  $('settings').returnValue = '';
  $('settings').showModal();
};
$('settings').onclose = () => {
  if ($('settings').returnValue !== 'save') return;
  const url = $('url').value.trim();
  if (url && !isScriptUrl(url)) return alert('URL ต้องเป็นของ script.google.com และลงท้ายด้วย /exec');
  if (url !== cfg.url && queue.length + batch.length && !confirm(`มี ${queue.length + batch.length} รายการยังไม่ได้ส่ง หากเปลี่ยน URL จะหายไป ดำเนินการต่อ?`)) return;
  saveConfig({ url, key: $('key').value.trim(), by: $('by').value.trim() });
  sync();
};
$('share').onclick = async () => {
  const link = location.origin + location.pathname + '#' + new URLSearchParams({ url: $('url').value.trim(), key: $('key').value.trim() });
  try { await navigator.clipboard.writeText(link); alert('คัดลอกแล้ว'); } catch { prompt('คัดลอกลิงก์นี้', link); }
};

let installEvent;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; $('install').hidden = false; });
$('install').onclick = async () => { await installEvent.prompt(); $('install').hidden = true; };
addEventListener('online', sync);
addEventListener('hashchange', () => { readSetupLink(); sync(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

readSetupLink();
render();
sync();
