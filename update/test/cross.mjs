// Python (ankifan_tool/updfile.py, flash_panels.py) の出力と同じバイト列になるかを確かめる。
// 使い方: node test/cross.mjs fixture.json   (fixture は test/make_fixture.py が作る)
import fs from 'node:fs';
import { buildUpd } from '../updfile.js';
import { buildPanels } from '../panels.js';

const fx = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const hex = (s) => Uint8Array.from(Buffer.from(s, 'hex'));
const fwb = hex(fx.firmware);
const payloads = fx.payloads.map((p) => ({ label: p.label, addr: p.addr, data: hex(p.data) }));
const items = fx.panels.map((p) => ({ name: p.name, data: hex(p.data) }));
const panels = buildPanels(items);
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
let ok = true;
if (!same(panels, hex(fx.panels_out))) { console.log('NG panels'); ok = false; }
const upd = buildUpd(fwb, payloads, fx.gen, fx.data_gen);
if (!same(upd, hex(fx.upd_out))) {
  console.log('NG upd', upd.length, hex(fx.upd_out).length);
  const e = hex(fx.upd_out);
  for (let i = 0; i < upd.length; i += 512) if (!same(upd.subarray(i, i + 512), e.subarray(i, i + 512))) { console.log('first diff block', i / 512); break; }
  ok = false;
}
console.log(ok ? 'OK 一致' : 'NG');
process.exit(ok ? 0 : 1);
