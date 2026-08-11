/**
 * Generate Sable's app icon (build/icon.ico) from the Sable mark — a crimson
 * diamond with layered upward chevrons — with zero dependencies. Rasterizes the
 * geometry directly (4x4 supersampled) and packs PNG entries into a multi-size
 * .ico. Re-run with: node build/make-icon.mjs
 */
import zlib from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const SIZES = [16, 24, 32, 48, 64, 128, 256];

// Colors of the mark's vertical gradient (#FF6A5F → #C61E14).
const TOP = [0xff, 0x6a, 0x5f];
const BOT = [0xc6, 0x1e, 0x14];
const lerp = (a, b, t) => Math.round(a + (b - a) * t);

// Geometry in a 0..100 space (matches the SVG SableMark).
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
// Diamond ring: 43 ≤ |dx|+|dy| ≤ 47 (a 4-unit stroke on the outer diamond).
const inRing = (x, y) => {
  const d = Math.abs(x - 50) + Math.abs(y - 50);
  return d <= 47 && d >= 43;
};

/** Coverage + color of one shape sample at (x,y) in 0..100 space → {a, rgb} or null. */
function sample(x, y) {
  if (inRing(x, y) || inPoly(x, y, chevron1)) return 1;
  if (inPoly(x, y, chevron2)) return 0.5;
  return 0;
}

function rasterize(size) {
  const buf = Buffer.alloc(size * size * 4); // RGBA
  const SS = 4; // supersample grid
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let cov = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((px + (sx + 0.5) / SS) / size) * 100;
          const y = ((py + (sy + 0.5) / SS) / size) * 100;
          cov += sample(x, y);
        }
      }
      cov /= SS * SS; // 0..1 coverage (0.5 samples count as half — soft inner chevron)
      const o = (py * size + px) * 4;
      const t = py / size;
      buf[o] = lerp(TOP[0], BOT[0], t);
      buf[o + 1] = lerp(TOP[1], BOT[1], t);
      buf[o + 2] = lerp(TOP[2], BOT[2], t);
      buf[o + 3] = Math.round(Math.min(1, cov) * 255);
    }
  }
  return buf;
}

// --- minimal PNG encoder ---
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

// --- ICO (PNG entries) ---
const pngs = SIZES.map((s) => ({ size: s, data: toPng(s, rasterize(s)) }));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(pngs.length, 4);
const entries = [];
let offset = 6 + pngs.length * 16;
for (const p of pngs) {
  const e = Buffer.alloc(16);
  e[0] = p.size >= 256 ? 0 : p.size; // width (0 = 256)
  e[1] = p.size >= 256 ? 0 : p.size; // height
  e.writeUInt16LE(1, 4); // color planes
  e.writeUInt16LE(32, 6); // bpp
  e.writeUInt32LE(p.data.length, 8);
  e.writeUInt32LE(offset, 12);
  offset += p.data.length;
  entries.push(e);
}
const ico = Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
fs.writeFileSync(path.join(dir, "icon.ico"), ico);
// Also drop a 512 PNG for non-Windows / stores.
fs.writeFileSync(path.join(dir, "icon.png"), toPng(256, rasterize(256)));
console.log(`Wrote build/icon.ico (${SIZES.join(", ")}) and build/icon.png — ${ico.length} bytes`);
