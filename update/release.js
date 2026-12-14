import { sha256Bytes } from "./sha256.js";
// リリースの zip (manifest.json + firmware.bin + データ) を読む。形式は ankifan_tool/release.py。
// 解凍はブラウザ標準の DecompressionStream を使う (外部ライブラリなし)。

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZip(buf) {
  const u8 = new Uint8Array(buf), v = new DataView(buf);
  let e = u8.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054B50) e--;
  if (e < 0) throw new Error('zip ではありません');
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const files = new Map();
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014B50) throw new Error('zip の目次が壊れています');
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), cmtLen = v.getUint16(p + 32, true);
    const off = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    files.set(name, { method, csize, usize, off });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return {
    names: [...files.keys()],
    async read(name) {
      const f = files.get(name);
      if (!f) throw new Error(`${name} がありません`);
      const nl = v.getUint16(f.off + 26, true), el = v.getUint16(f.off + 28, true);
      const raw = u8.subarray(f.off + 30 + nl + el, f.off + 30 + nl + el + f.csize);
      if (f.method === 0) return raw;
      if (f.method === 8) return inflateRaw(raw);
      throw new Error(`未対応の圧縮方式です (${f.method})`);
    },
  };
}

async function sha256Hex(bytes) {
  if (globalThis.crypto && crypto.subtle) {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return sha256Bytes(bytes);
}

// → {version, date, notes, firmware: Uint8Array|null, data: [{label, addr, data}]}
export async function loadRelease(buf) {
  const z = await readZip(buf);
  const m = JSON.parse(new TextDecoder().decode(await z.read('manifest.json')).replace(/^\uFEFF/, ''));
  if (m.product !== 'ANKI_FAN') throw new Error('ANKI_FAN のリリースではありません');
  if (m.format > 1) throw new Error('このリリースには新しい版のページが必要です');
  const member = async (e) => {
    const b = await z.read(e.file);
    if (b.length !== e.size) throw new Error(`${e.file}: サイズが合いません`);
    if ((await sha256Hex(b)) !== e.sha256) throw new Error(`${e.file}: 中身が壊れています`);
    return b;
  };
  const r = { version: String(m.version), date: m.date || '', notes: m.notes || '', firmware: null, data: [],
    dataGen: Number.isInteger(m.data_gen) ? m.data_gen : null };
  if (m.firmware) r.firmware = await member(m.firmware);
  for (const e of m.data || []) r.data.push({ label: e.label, addr: parseInt(e.addr, 16), data: await member(e) });
  if (r.dataGen === null) r.dataGen = r.data.length ? 1 : 0;   // manifest の data_gen: データの並びを変えた版で前回より大きくする
  if (!r.firmware && !r.data.length) throw new Error('書き込むものがありません');
  return r;
}
