import fs from 'node:fs';
import { loadRelease } from '../release.js';
const b = fs.readFileSync(process.argv[2]);
const r = await loadRelease(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
console.log(r.version, 'firmware', r.firmware && r.firmware.length, 'data', r.data.map((d) => `${d.label}@${d.addr.toString(16)}:${d.data.length}`));
