// 画像 → 400x300 の白黒 15000 バイト。ankifan_tool/imgconv.py と同じ計算を、配列だけで行う
// (ブラウザの画像の読み込み・拡縮は app.js 側)。並び: 1 行 50 バイト、左端が最上位ビット、1=白 0=黒。
export const W = 400, H = 300, IMAGE_BYTES = 15000;

export const ALGOS = [
  ['atkinson', 'Atkinson (軽め・白が残る)'],
  ['floyd', 'Floyd-Steinberg (滑らか)'],
  ['bayer', '規則的な網点 (Bayer)'],
  ['threshold', 'しきい値 (くっきり)'],
];

export const defaultParams = () => ({
  fit: 'cover', zoom: 1, panX: 0.5, panY: 0.5,
  brightness: 0, contrast: 1, gamma: 1, sharpen: 0, threshold: 128,
  autoLevels: false, invert: false, algo: 'atkinson',
});

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// 自動コントラスト (PIL の autocontrast(cutoff=1) 相当)。gray: Uint8Array(W*H)
function autoLevels(gray) {
  const hist = new Float64Array(256);
  for (const v of gray) hist[v]++;
  const cut = gray.length * 0.01;
  let lo = 0, acc = 0;
  for (; lo < 255; lo++) { acc += hist[lo]; if (acc > cut) break; }
  let hi = 255; acc = 0;
  for (; hi > 0; hi--) { acc += hist[hi]; if (acc > cut) break; }
  if (hi <= lo) return gray;
  const out = new Uint8Array(gray.length);
  const scale = 255 / (hi - lo);
  for (let i = 0; i < gray.length; i++) out[i] = clamp(Math.round((gray[i] - lo) * scale), 0, 255);
  return out;
}

// 簡易アンシャープ (3x3 ぼかしとの差を足す)。PIL の UnsharpMask と完全には一致しない
function sharpen(gray, amount) {
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && xx < W && yy >= 0 && yy < H) { s += gray[yy * W + xx]; n++; }
        }
      }
      const v = gray[y * W + x];
      out[y * W + x] = clamp(Math.round(v + (v - s / n) * amount), 0, 255);
    }
  }
  return out;
}

// 明るさ・コントラスト・ガンマ・シャープ → Float32Array (0..255)
export function adjust(gray, p) {
  let g = gray;
  if (p.autoLevels) g = autoLevels(g);
  if (p.sharpen > 0) g = sharpen(g, p.sharpen);
  const out = new Float32Array(g.length);
  const inv = 1 / Math.max(0.05, p.gamma);
  for (let i = 0; i < g.length; i++) {
    let a = Math.pow(g[i] / 255, inv);
    a = (a - 0.5) * p.contrast + 0.5 + p.brightness;
    out[i] = clamp(a, 0, 1) * 255;
  }
  return out;
}

const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];

function atkinson(a, thr) {
  const pw = W + 4, buf = new Float32Array(pw * (H + 2));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) buf[y * pw + 2 + x] = a[y * W + x];
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const base = y * pw + 2;
    for (let x = 0; x < W; x++) {
      const i = base + x, old = buf[i];
      let err;
      if (old >= thr) { out[y * W + x] = 1; err = (old - 255) * 0.125; } else err = old * 0.125;
      buf[i + 1] += err; buf[i + 2] += err;
      const j = i + pw;
      buf[j - 1] += err; buf[j] += err; buf[j + 1] += err;
      buf[j + pw] += err;
    }
  }
  return out;
}

function floyd(a, thr) {
  const pw = W + 2, buf = new Float32Array(pw * (H + 1));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) buf[y * pw + 1 + x] = a[y * W + x];
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const base = y * pw + 1;
    for (let x = 0; x < W; x++) {
      const i = base + x, old = buf[i];
      let err;
      if (old >= thr) { out[y * W + x] = 1; err = old - 255; } else err = old;
      buf[i + 1] += err * 0.4375;
      const j = i + pw;
      buf[j - 1] += err * 0.1875; buf[j] += err * 0.3125; buf[j + 1] += err * 0.0625;
    }
  }
  return out;
}

// → Uint8Array(W*H) (1 = 白)
export function binarize(a, algo, threshold) {
  if (algo === 'threshold') { const o = new Uint8Array(W * H); for (let i = 0; i < o.length; i++) o[i] = a[i] >= threshold ? 1 : 0; return o; }
  if (algo === 'bayer') {
    const o = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = (BAYER8[(y % 8) * 8 + (x % 8)] + 0.5) * (255 / 64) + (threshold - 128);
      o[y * W + x] = a[y * W + x] >= t ? 1 : 0;
    }
    return o;
  }
  return algo === 'floyd' ? floyd(a, threshold) : atkinson(a, threshold);
}

export function toBytes(white) {
  const out = new Uint8Array(IMAGE_BYTES);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (white[y * W + x]) out[y * 50 + (x >> 3)] |= 0x80 >> (x & 7);
  }
  return out;
}

// gray: Uint8Array(W*H) (拡縮と切り出しは済み) → {white, bytes}
export function convert(gray, p) {
  const a = adjust(gray, p);
  let white = binarize(a, p.algo, p.threshold);
  if (p.invert) white = white.map((v) => 1 - v);
  return { white, bytes: toBytes(white) };
}
