import { buildUpd, UpdError } from './updfile.js';
import { buildPanels, PANEL_BASE_ADDR, PANEL_MAX } from './panels.js';
import { loadRelease } from './release.js';
import { ALGOS, W, H, defaultParams, convert } from './imgconv.js';

const $ = (id) => document.getElementById(id);
let release = null;          // 読み込んだリリース
let items = [];              // {name, blob, params, bitmap, white}
let sel = -1;

// ---- 保存 (IndexedDB) ----
const db = new Promise((res, rej) => {
  const r = indexedDB.open('ankifan_update', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function kvSet(k, v) { const d = await db; return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function kvGet(k) { const d = await db; return new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => kvSet('items', items.map((i) => ({ name: i.name, blob: i.blob, params: i.params }))).catch(() => {}), 300);
}

// ---- 画像 → グレー → 白黒 ----
const work = document.createElement('canvas');
work.width = W; work.height = H;
const wctx = work.getContext('2d', { willReadFrequently: true });

function toGray(bitmap, p) {
  wctx.fillStyle = '#fff';
  wctx.fillRect(0, 0, W, H);
  wctx.imageSmoothingQuality = 'high';
  const iw = bitmap.width, ih = bitmap.height;
  if (p.fit === 'contain') {
    const s = Math.min(W / iw, H / ih), nw = Math.max(1, Math.round(iw * s)), nh = Math.max(1, Math.round(ih * s));
    wctx.drawImage(bitmap, Math.floor((W - nw) / 2), Math.floor((H - nh) / 2), nw, nh);
  } else {
    const s = Math.max(W / iw, H / ih) * Math.max(1, p.zoom);
    const nw = Math.max(W, Math.round(iw * s)), nh = Math.max(H, Math.round(ih * s));
    wctx.drawImage(bitmap, -Math.round((nw - W) * p.panX), -Math.round((nh - H) * p.panY), nw, nh);
  }
  const d = wctx.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);
  for (let i = 0; i < g.length; i++) g[i] = Math.round((d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000);
  return g;
}

function render(it) {
  it.white = convert(toGray(it.bitmap, it.params), it.params);
  return it.white;
}

function drawWhite(canvas, res) {
  const c = canvas.getContext('2d'), img = c.createImageData(W, H);
  for (let i = 0; i < W * H; i++) { const v = res.white[i] ? 255 : 0; img.data.set([v, v, v, 255], i * 4); }
  c.putImageData(img, 0, 0);
}

// ---- 一覧と編集 ----
function refreshList() {
  const list = $('list');
  list.textContent = '';
  items.forEach((it, i) => {
    const card = document.createElement('div');
    card.className = 'card' + (i === sel ? ' sel' : '');
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    if (it.white) drawWhite(cv, it.white);
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = `${i + 1}. ${it.name}`;
    const btns = document.createElement('div'); btns.className = 'btns';
    for (const [label, fn] of [['↑', () => move(i, -1)], ['↓', () => move(i, 1)], ['削除', () => remove(i)]]) {
      const b = document.createElement('button'); b.textContent = label;
      b.onclick = (e) => { e.stopPropagation(); fn(); };
      btns.append(b);
    }
    card.append(cv, nm, btns);
    card.onclick = () => select(i);
    list.append(card);
  });
  $('build').disabled = !release;
}

function select(i) {
  sel = i;
  const it = items[i];
  $('editor').hidden = !it;
  if (it) {
    const p = it.params;
    $('ed-title').textContent = `${i + 1} 枚目`;
    $('p-name').value = it.name; $('p-algo').value = p.algo; $('p-fit').value = p.fit;
    $('p-zoom').value = p.zoom; $('p-panx').value = p.panX; $('p-pany').value = p.panY;
    $('p-bright').value = p.brightness; $('p-contrast').value = p.contrast; $('p-gamma').value = p.gamma;
    $('p-sharpen').value = p.sharpen; $('p-thr').value = p.threshold;
    $('p-auto').checked = p.autoLevels; $('p-invert').checked = p.invert;
    drawWhite($('preview'), it.white || render(it));
  }
  refreshList();
}

function move(i, d) {
  const j = i + d;
  if (j < 0 || j >= items.length) return;
  [items[i], items[j]] = [items[j], items[i]];
  if (sel === i) sel = j; else if (sel === j) sel = i;
  save(); refreshList();
}
function remove(i) {
  if (!confirm(`${i + 1} 枚目「${items[i].name}」を一覧から消しますか? 後ろの画像の番号が 1 つずつ前にずれます。`)) return;
  items.splice(i, 1);
  sel = Math.min(sel, items.length - 1);
  save(); select(sel);
}

function bindControls() {
  for (const [a] of ALGOS) { /* 下で option を作る */ }
  $('p-algo').append(...ALGOS.map(([v, t]) => new Option(t, v)));
  const upd = () => {
    const it = items[sel]; if (!it) return;
    const p = it.params;
    p.algo = $('p-algo').value; p.fit = $('p-fit').value;
    p.zoom = +$('p-zoom').value; p.panX = +$('p-panx').value; p.panY = +$('p-pany').value;
    p.brightness = +$('p-bright').value; p.contrast = +$('p-contrast').value; p.gamma = +$('p-gamma').value;
    p.sharpen = +$('p-sharpen').value; p.threshold = +$('p-thr').value;
    p.autoLevels = $('p-auto').checked; p.invert = $('p-invert').checked;
    drawWhite($('preview'), render(it));
    save();
  };
  for (const id of ['p-algo', 'p-fit', 'p-zoom', 'p-panx', 'p-pany', 'p-bright', 'p-contrast', 'p-gamma', 'p-sharpen', 'p-thr', 'p-auto', 'p-invert']) {
    $(id).addEventListener('input', upd);
  }
  $('p-name').addEventListener('input', () => { if (items[sel]) { items[sel].name = $('p-name').value; save(); refreshList(); } });
  $('img-add').addEventListener('change', async (e) => {
    for (const f of e.target.files) {
      if (items.length >= PANEL_MAX) { alert(`画像は ${PANEL_MAX} 枚までです。`); break; }
      try {
        const bitmap = await createImageBitmap(f);
        const it = { name: f.name.replace(/\.[^.]+$/, '').slice(0, 31), blob: f, params: defaultParams(), bitmap };
        render(it);
        items.push(it);
      } catch { alert(`${f.name} を読めませんでした。`); }
    }
    e.target.value = '';
    save(); select(items.length - 1);
  });
}

// ---- リリース ----
async function useRelease(buf) {
  release = await loadRelease(buf);
  const mb = (n) => (n / 1048576).toFixed(1);
  const dsz = release.data.reduce((s, d) => s + d.data.length, 0);
  $('rel-status').textContent = `版 ${release.version}${release.date ? ` (${release.date})` : ''}: ファーム ${release.firmware ? Math.round(release.firmware.length / 1024) + ' KB' : 'なし'}、データ ${release.data.length} 件 (${mb(dsz)} MB)`
    + (release.notes ? ` — ${release.notes}` : '');
  refreshList();
}

// release/index.json = {latest, releases:[{version, date, notes, file}]} があれば版を一覧から選ぶ。
// 無ければ release/latest.zip を読み、それも無ければ zip を手で選ぶ。
async function loadVersionList() {
  const r = await fetch('release/index.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error(String(r.status));
  const idx = await r.json();
  const list = idx.releases || [];
  if (!list.length) throw new Error('empty');
  const sel = $('ver-select');
  sel.textContent = '';
  for (const e of list) sel.append(new Option(e.version + (e.version === idx.latest ? ' (最新)' : ''), e.file));
  const latest = list.find((e) => e.version === idx.latest) || list[0];
  sel.value = latest.file;
  sel.hidden = false;
  const load = async () => {
    $('rel-status').textContent = '読み込み中…';
    try {
      const z = await fetch('release/' + sel.value, { cache: 'no-cache' });
      if (!z.ok) throw new Error(String(z.status));
      await useRelease(await z.arrayBuffer());
    } catch (e) { $('rel-status').textContent = `この版を読めませんでした: ${e.message}`; }
  };
  sel.addEventListener('change', load);
  await load();
}

async function loadDefaultRelease() {
  try { await loadVersionList(); return; } catch { /* 一覧が無ければ latest.zip へ */ }
  try {
    const r = await fetch('release/latest.zip', { cache: 'no-cache' });
    if (!r.ok) throw new Error(String(r.status));
    await useRelease(await r.arrayBuffer());
  } catch {
    $('rel-status').textContent = 'このページの最新リリースを読めませんでした。下で zip を選んでください。';
  }
}

// ---- 作成 ----
async function build() {
  const status = $('build-status');
  try {
    status.textContent = '作成中…';
    await new Promise((r) => setTimeout(r, 20));
    const payloads = release.data.map((d) => ({ label: d.label, addr: d.addr, data: d.data }));
    if (items.length) {
      const panelItems = items.map((it) => ({ name: it.name, data: (it.white || render(it)).bytes }));
      payloads.push({ label: `パネル画像 ${items.length} 枚`, addr: PANEL_BASE_ADDR, data: buildPanels(panelItems) });
    }
    const gen = Math.floor(Date.now() / 1000) >>> 0;
    const upd = buildUpd(release.firmware, payloads, gen, release.dataGen);
    const url = URL.createObjectURL(new Blob([upd], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'ANKIFAN.UPD';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status.textContent = `ANKIFAN.UPD を作りました (${(upd.length / 1048576).toFixed(1)} MB、画像 ${items.length} 枚)。下の手順で本体にコピーしてください。`;
  } catch (e) {
    status.textContent = `作れませんでした: ${e instanceof UpdError || e instanceof Error ? e.message : e}`;
  }
}

// ---- 起動 ----
bindControls();
$('build').addEventListener('click', build);
$('rel-file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { await useRelease(await f.arrayBuffer()); } catch (err) { $('rel-status').textContent = `読めません: ${err.message}`; }
});
loadDefaultRelease();
(async () => {
  try {
    const saved = (await kvGet('items')) || [];
    for (const s of saved) {
      const it = { name: s.name, blob: s.blob, params: { ...defaultParams(), ...s.params }, bitmap: await createImageBitmap(s.blob) };
      render(it);
      items.push(it);
    }
  } catch { /* 保存が読めなくても続ける */ }
  select(items.length ? 0 : -1);
  refreshList();

})();
