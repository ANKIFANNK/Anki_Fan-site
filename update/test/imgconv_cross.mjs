// imgconv.js と ankifan_tool/imgconv.py の 2 値化が同じか (同じ float 配列を入れる)
import fs from 'node:fs';
import { binarize, toBytes, W, H } from '../imgconv.js';
const fx = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const a = Float32Array.from(Buffer.from(fx.gray, 'hex'));
let ok = true;
for (const algo of ['threshold', 'bayer', 'floyd', 'atkinson']) {
  const got = toBytes(binarize(a, algo, 128));
  const exp = Buffer.from(fx[algo], 'hex');
  let diff = 0;
  for (let i = 0; i < exp.length; i++) { let x = got[i] ^ exp[i]; while (x) { diff += x & 1; x >>= 1; } }
  console.log(algo, 'diff bits', diff);
  if (diff) ok = false;
}
console.log(ok ? 'OK 一致' : 'NG');
process.exit(ok ? 0 : 1);
