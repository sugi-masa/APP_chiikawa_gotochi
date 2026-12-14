/**
 * Generates the PWA PNG icons into public/icons/ using only the Node
 * standard library (zlib for DEFLATE). The design mirrors icon.svg:
 * an indigo tile with abstract archipelago squares and a map pin.
 * Generated PNGs are gitignored and rebuilt on predev/prebuild.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });

// --- minimal PNG encoder -------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- drawing -------------------------------------------------------------
const INDIGO = [79, 70, 229, 255];
const INDIGO_DARK = [55, 48, 163, 255];
const TILE = [165, 180, 252, 255];
const WHITE = [255, 255, 255, 255];
const PINK = [236, 72, 153, 255];
const CLEAR = [0, 0, 0, 0];

// Coordinates are in a 512x512 design space, matching icon.svg.
const TILES = [
  [330, 70, 72], [352, 158, 44], [330, 216, 44],
  [118, 352, 44], [176, 318, 44], [92, 410, 44],
];

function inRoundedRect(x, y, rx, ry, w, h, r) {
  if (x < rx || x > rx + w || y < ry || y > ry + h) return false;
  const cx = Math.min(Math.max(x, rx + r), rx + w - r);
  const cy = Math.min(Math.max(y, ry + r), ry + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function pixelAt(dx, dy, maskable) {
  // Maskable icons keep the artwork inside the central safe zone.
  const scale = maskable ? 0.8 : 1;
  const x = 256 + (dx - 256) / scale;
  const y = 256 + (dy - 256) / scale;

  if (!maskable && !inRoundedRect(dx, dy, 0, 0, 512, 512, 112)) return CLEAR;

  // Map pin: circle head + tapering body to the tip at (256, 404).
  const headDist = Math.hypot(x - 256, y - 220);
  const inPinBody =
    y >= 220 && y <= 404 && Math.abs(x - 256) <= 112 * (1 - (y - 220) / 184) ** 0.7;
  if (headDist <= 48) return PINK;
  if (headDist <= 112 || inPinBody) return WHITE;

  for (const [tx, ty, ts] of TILES) {
    if (inRoundedRect(x, y, tx, ty, ts, ts, ts * 0.27)) return TILE;
  }

  // Subtle vertical gradient background.
  const t = dy / 512;
  return [
    Math.round(INDIGO[0] + (INDIGO_DARK[0] - INDIGO[0]) * t),
    Math.round(INDIGO[1] + (INDIGO_DARK[1] - INDIGO[1]) * t),
    Math.round(INDIGO[2] + (INDIGO_DARK[2] - INDIGO[2]) * t),
    255,
  ];
}

function render(size, maskable) {
  const rgba = Buffer.alloc(size * size * 4);
  const SS = 2; // 2x2 supersampling for smooth edges
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const dx = ((px + (sx + 0.5) / SS) / size) * 512;
          const dy = ((py + (sy + 0.5) / SS) / size) * 512;
          const [pr, pg, pb, pa] = pixelAt(dx, dy, maskable);
          r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
        }
      }
      const i = (py * size + px) * 4;
      if (a > 0) {
        rgba[i] = Math.round(r / a);
        rgba[i + 1] = Math.round(g / a);
        rgba[i + 2] = Math.round(b / a);
      }
      rgba[i + 3] = Math.round(a / (SS * SS));
    }
  }
  return encodePng(size, rgba);
}

const targets = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, true],
];

for (const [name, size, maskable] of targets) {
  writeFileSync(join(outDir, name), render(size, maskable));
  console.log(`generated public/icons/${name} (${size}x${size})`);
}
