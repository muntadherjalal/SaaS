/**
 * Generates deterministic solid-brand PNG icons with a geometric clock emblem
 * using only Node built-in zlib (zero external dependencies).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve(import.meta.dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const cx = size / 2;
  const cy = size / 2;
  const outerR = size * 0.36;
  const innerR = size * 0.27;
  const handWidth = Math.max(2, size * 0.035);

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x += 1) {
      const px = rowStart + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      // Background: deep teal (#0f4c5c)
      let r = 15;
      let g = 76;
      let b = 92;

      // Subtle rounded-square border accent (#1b6b7f)
      const margin = size * 0.08;
      if (x < margin || x > size - margin || y < margin || y > size - margin) {
        r = 11;
        g = 57;
        b = 69;
      }

      // Clock ring (#f4f6f8)
      if (dist <= outerR && dist >= innerR) {
        r = 244;
        g = 246;
        b = 248;
      }

      // Vertical hour hand + horizontal minute hand (#e36414 amber accent)
      const isVerticalHand = Math.abs(dx) <= handWidth && dy <= 0 && dy >= -innerR * 0.72;
      const isHorizontalHand = Math.abs(dy) <= handWidth && dx >= 0 && dx <= innerR * 0.6;
      const isCenterDot = dist <= handWidth * 1.4;

      if (isVerticalHand || isHorizontalHand || isCenterDot) {
        r = 227;
        g = 100;
        b = 20;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [192, 512]) {
  const filePath = path.join(outDir, `icon-${size}.png`);
  fs.writeFileSync(filePath, createPng(size));
  console.log(`Generated ${filePath}`);
}
