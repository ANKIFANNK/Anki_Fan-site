// 更新ファイル (.UPD) の作成。ブラウザでも Node でも動く。
// 形式は ANKI_FAN の custombootloader/include/upd.h (UPD2) と ankifan_tool/updfile.py に合わせてある。
// 本体は単位 (外部 Flash = 64KB、ファーム = 2KB) ごとに、いまの中身の CRC と比べて、
// 同じなら書かない。ファイルに含めない部分は 0xFF の扱いになるので、領域を更新するときは丸ごと入れること。

const M0 = 0x494B4E41, M1 = 0x32445055, MEND = 0x3E4B4E41;
export const PAY = 448;
export const EXT_BLOCK = 0x10000;
export const INT_PAGE = 0x800;
export const PROTECT = [0x00F00000, 0x00F20000];   // 学習記録。書き込み禁止
export const EXT_END = 0x02000000;
export const APP_BASE = 0x0800A000, FLASH_END = 0x0801F800;
const T_MANIFEST = 0, T_FW = 1, T_DATA = 2;

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf, start = 0, end = buf.length) {
  let c = 0xFFFFFFFF;
  for (let i = start; i < end; i++) c = TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

export class UpdError extends Error {}

function block(no, total, typ, target, payload, gen, crcA = 0, crcB = 0) {
  const b = new Uint8Array(512);
  const v = new DataView(b.buffer);
  v.setUint32(0, M0, true); v.setUint32(4, M1, true);
  v.setUint16(8, typ, true); v.setUint16(10, 0, true);
  v.setUint32(12, target, true); v.setUint32(16, payload.length, true);
  v.setUint32(20, no, true); v.setUint32(24, total, true); v.setUint32(28, gen, true);
  b.fill(0xFF, 32, 32 + PAY);
  b.set(payload, 32);
  v.setUint32(480, crcA, true); v.setUint32(484, crcB, true);
  v.setUint32(488, crc32(b, 0, 488), true);
  v.setUint32(508, MEND, true);
  return b;
}

const unitSize = (typ) => (typ === T_FW ? INT_PAGE : EXT_BLOCK);

function* chunks(typ, target, data) {
  const pad = (8 - (data.length % 8)) % 8;
  const d = new Uint8Array(data.length + pad).fill(0xFF);
  d.set(data);
  for (let off = 0; off < d.length; off += PAY) yield [typ, target + off, d.subarray(off, off + PAY)];
}

function unitCrcs(items) {
  const units = new Map();
  for (const [typ, target, data] of items) {
    const size = unitSize(typ);
    let pos = 0;
    while (pos < data.length) {
      const a = target + pos, u = Math.floor(a / size);
      const n = Math.min(size - (a % size), data.length - pos);
      const key = (typ === T_FW ? 'f' : 'e') + u;
      let buf = units.get(key);
      if (!buf) { buf = new Uint8Array(size).fill(0xFF); units.set(key, buf); }
      buf.set(data.subarray(pos, pos + n), a % size);
      pos += n;
    }
  }
  const out = new Map();
  for (const [k, buf] of units) out.set(k, crc32(buf));
  return out;
}

function blockCrcs(crcs, typ, target, length) {
  const size = unitSize(typ), tag = typ === T_FW ? 'f' : 'e';
  const first = Math.floor(target / size), last = Math.floor((target + length - 1) / size);
  return [crcs.get(tag + first), last !== first ? crcs.get(tag + last) : 0];
}

// payloads: [{label, addr, data: Uint8Array}]
export function checkDataLayout(payloads) {
  const spans = [];
  for (const p of payloads) {
    const a = p.addr, b = a + p.data.length;
    const ua = Math.floor(a / EXT_BLOCK) * EXT_BLOCK, ub = Math.ceil(b / EXT_BLOCK) * EXT_BLOCK;
    if (ub > EXT_END) throw new UpdError(`${p.label}: 外部 Flash の容量を超えます`);
    if (ua < PROTECT[1] && ub > PROTECT[0]) throw new UpdError(`${p.label}: 学習記録の領域に重なります`);
    for (const [o, c, d] of spans) {
      if (a < d && b > c) throw new UpdError(`${p.label} と ${o} の置き場所が重なります`);
    }
    spans.push([p.label, a, b]);
  }
}

// firmware: アプリ単体 (無ければ null)。gen: この更新ファイル固有の 32bit 値。
// dataGen: データの並びを変えた時に前回より大きくする (進捗の初期化)。0 = 前回のまま。
export function buildUpd(firmware, payloads, gen, dataGen = 1) {
  if (firmware && APP_BASE + firmware.length > FLASH_END) throw new UpdError('ファームが大きすぎます');
  checkDataLayout(payloads);
  const items = [];
  if (firmware) items.push(...chunks(T_FW, APP_BASE, firmware));
  for (const p of payloads) items.push(...chunks(T_DATA, p.addr, p.data));
  if (!items.length) throw new UpdError('書き込むものがありません');
  const total = items.length + 1;
  gen >>>= 0;
  const crcs = unitCrcs(items);
  const out = new Uint8Array(total * 512);
  let crcSum = 0;
  items.forEach(([t, a, d], i) => {
    const b = block(i + 1, total, t, a, d, gen, ...blockCrcs(crcs, t, a, d.length));
    out.set(b, (i + 1) * 512);
    crcSum = (crcSum + new DataView(b.buffer).getUint32(488, true)) >>> 0;
  });
  const man = new Uint8Array(24);
  const mv = new DataView(man.buffer);
  [1, gen, total, crcSum, dataGen >>> 0, firmware ? firmware.length : 0].forEach((x, i) => mv.setUint32(i * 4, x, true));
  out.set(block(0, total, T_MANIFEST, 0, man, gen), 0);
  return out;
}
