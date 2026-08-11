/**
 * Generate a Discord app icon (avatar) from the Sable mark — 1024x1024, the crimson
 * diamond + chevrons composited over a premium dark backdrop with a faint crimson
 * glow, so it reads well as a Discord avatar (transparent icons look flat on
 * Discord's varying backgrounds). Zero dependencies. Run: node build/make-discord-icon.mjs
 */
import zlib from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const SIZE = 1024;
const MARK_SCALE = 0.72; // mark occupies ~72% of the canvas; the rest is margin

// Mark gradient (#FF6A5F → #C61E14) and the dark backdrop.
const TOP = [0xff, 0x6a, 0x5f];
const BOT = [0xc6, 0x1e, 0x14];
const BG = [0x0b, 0x0b, 0x0d];
const GLOW = [0x3a, 0x12, 0x12]; // subtle crimson bloom behind the mark
const lerp = (a, b, t) => Math.round(a + (b - a) * t);

// Geometry in 0..100 space (matches SableMark / make-icon.mjs).
const chevron1 = [[50, 24], [76, 60], [64, 60], [50, 40], [36, 60], [24, 60]];
const chevron2 = [[50, 47], [69, 74], [31, 74]];
function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inRing = (x, y) => {
  const d = Math.abs(x - 50) + Math.abs(y - 50);
  return d <= 47 && d >= 43;
};
function markCoverage(x, y) {
  if (inRing(x, y) || inPoly(x, y, chevron1)) return 1;
  if (inPoly(x, y, chevron2)) return 0.5;
  return 0;
}

function rasterize(size) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 4;
  const cx = size / 2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      // Backdrop: dark base + radial crimson glow toward center.
      const dcx = (px - cx) / cx;
      const dcy = (py - cx) / cx;
      const dist = Math.min(1, Math.sqrt(dcx * dcx + dcy * dcy));
      const g = Math.pow(1 - dist, 2.2); // 1 at center → 0 at edges
      const bg = [lerp(BG[0], GLOW[0], g), lerp(BG[1], GLOW[1], g), lerp(BG[2], GLOW[2], g)];

      // Supersampled mark coverage, mapped through MARK_SCALE for margin.
      let cov = 0;
      let ty = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const fx = (px + (sx + 0.5) / SS) / size;
          const fy = (py + (sy + 0.5) / SS) / size;
          const x = 50 + (fx - 0.5) * (100 / MARK_SCALE);
          const y = 50 + (fy - 0.5) * (100 / MARK_SCALE);
          const c = markCoverage(x, y);
          cov += c;
          if (c > 0) ty = Math.max(0, Math.min(1, (y - 0) / 100));
        }
      }
      cov = Math.min(1, cov / (SS * SS));
      const mark = [lerp(TOP[0], BOT[0], ty), lerp(TOP[1], BOT[1], ty), lerp(TOP[2], BOT[2], ty)];

      const o = (py * size + px) * 4;
      buf[o] = lerp(bg[0], mark[0], cov);
      buf[o + 1] = lerp(bg[1], mark[1], cov);
      buf[o + 2] = lerp(bg[2], mark[2], cov);
      buf[o + 3] = 255; // opaque avatar
    }
  }
  return buf;
}

// --- minimal PNG encoder (same as make-icon.mjs) ---
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return (b) => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(CRC(td));
  return Buffer.concat([len, td, crc]);
}
function toPng(size, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

const png = toPng(SIZE, rasterize(SIZE));
const out = path.join(dir, "discord-icon.png");
fs.writeFileSync(out, png);
console.log(`Wrote ${out} — ${SIZE}x${SIZE}, ${png.length} bytes`);
