/*
 * Rasterize the RUNLOG bar-chart mark into PNG icons with no image
 * dependencies — just Node's built-in zlib. iOS ignores SVG for home-screen
 * icons, so we need real PNGs. Run: node scripts/gen-icons.mjs
 *
 * Outputs into public/:
 *   apple-touch-icon.png (180) — full-bleed; iOS applies its own rounding
 *   icon-192.png, icon-512.png — manifest "any"
 *   icon-maskable-512.png      — content inside the Android safe zone
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

const BG = [0x0c, 0x0f, 0x12];
// Bars in the 64×64 design space: [x, y, w, h, r, g, b]
const BARS = [
  [10, 34, 8, 16, 0x3a, 0x5f, 0x8a],
  [20, 22, 8, 28, 0x2e, 0x7f, 0x6f],
  [30, 12, 8, 38, 0x7f, 0xb0, 0x69],
  [40, 26, 8, 24, 0xe8, 0xc1, 0x5a],
  [50, 18, 4, 32, 0xd9, 0xa1, 0x3b],
];

function render(size, inset = 0) {
  const buf = Buffer.alloc(size * size * 3);
  for (let i = 0; i < size * size; i++) {
    buf[i * 3] = BG[0];
    buf[i * 3 + 1] = BG[1];
    buf[i * 3 + 2] = BG[2];
  }
  const scale = (size * (1 - inset * 2)) / 64;
  const off = size * inset;
  const px = (v) => Math.round(off + v * scale);
  for (const [x, y, w, h, r, g, b] of BARS) {
    const x0 = px(x), x1 = px(x + w), y0 = px(y), y1 = px(y + h);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        const o = (yy * size + xx) * 3;
        buf[o] = r;
        buf[o + 1] = g;
        buf[o + 2] = b;
      }
    }
  }
  return buf;
}

// --- minimal PNG encoder (color type 2, RGB, 8-bit) ----------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePNG(rgb, size) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  // scanlines with filter byte 0 per row
  const stride = size * 3;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0;
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const targets = [
  ['apple-touch-icon.png', 180, 0],
  ['icon-192.png', 192, 0],
  ['icon-512.png', 512, 0],
  ['icon-maskable-512.png', 512, 0.18],
];
for (const [name, size, inset] of targets) {
  writeFileSync(join(OUT, name), encodePNG(render(size, inset), size));
  console.log(`wrote ${name} (${size}×${size})`);
}
