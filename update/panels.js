// パネル画像の領域 (外部 Flash 0x00C00000〜) を作る。flash_panels.py の build() と同じ並び。
//   目次 4KB: "PNLS", 枚数(u16), スロットサイズ(u16), 予約 8 バイト、名前 32 バイト x 枚数 (16 バイト目から)
//   以降 画像 (15000 バイト、16KB 刻み)
export const PANEL_BASE_ADDR = 0x00C00000;
export const PANEL_TOC_SIZE = 0x1000;
export const PANEL_SLOT_SIZE = 0x4000;
export const PANEL_IMAGE_BYTES = 15000;
export const PANEL_NAME_BYTES = 32;
export const PANEL_MAX = 100;
const USER_AREA_LIMIT = 0x00F00000;

function utf8Name(name) {
  // 31 バイトまで。途中で切れた文字は落とす
  const enc = new TextEncoder();
  let out = '';
  for (const ch of name) {
    if (enc.encode(out + ch).length > PANEL_NAME_BYTES - 1) break;
    out += ch;
  }
  return enc.encode(out);
}

// items: [{name, data: Uint8Array(15000)}]
export function buildPanels(items) {
  if (!items.length) throw new Error('画像がありません');
  if (items.length > PANEL_MAX) throw new Error(`画像が ${items.length} 枚あります (最大 ${PANEL_MAX} 枚)`);
  const out = new Uint8Array(PANEL_TOC_SIZE + items.length * PANEL_SLOT_SIZE).fill(0xFF);
  const v = new DataView(out.buffer);
  out.set([0x50, 0x4E, 0x4C, 0x53], 0);          // "PNLS"
  v.setUint16(4, items.length, true);
  v.setUint16(6, PANEL_SLOT_SIZE, true);
  items.forEach((it, i) => {
    if (it.data.length !== PANEL_IMAGE_BYTES) throw new Error(`${it.name}: ${it.data.length} バイトです (${PANEL_IMAGE_BYTES} が必要)`);
    const nb = utf8Name(it.name);
    const off = 16 + i * PANEL_NAME_BYTES;
    out.fill(0, off, off + PANEL_NAME_BYTES);
    out.set(nb, off);
    out.set(it.data, PANEL_TOC_SIZE + i * PANEL_SLOT_SIZE);
  });
  if (PANEL_BASE_ADDR + out.length > USER_AREA_LIMIT) throw new Error('パネル領域が大きすぎます');
  return out;
}
