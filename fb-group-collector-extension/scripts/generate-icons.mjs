/**
 * Pure-Node PNG icon generator (zero native deps) producing crisp Akari Labs
 * forest-emerald + mint + gold icons at 16, 32, 48, and 128px.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, "..", "public", "icons");
fs.mkdirSync(outDir, { recursive: true });

// Precompute CRC32 table
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function drawIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;
  const cx = size / 2;
  const cy = size / 2;

  function insideRoundedRect(x, y) {
    const dx = Math.max(0, Math.abs(x - cx) - (size / 2 - radius));
    const dy = Math.max(0, Math.abs(y - cy) - (size / 2 - radius));
    return dx * dx + dy * dy <= radius * radius;
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const px = x + 0.5;
      const py = y + 0.5;

      if (!insideRoundedRect(px, py)) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
        continue;
      }

      // Forest-night gradient background
      const t = py / size;
      let r = Math.round(9 + 14 * (1 - t));
      let g = Math.round(24 + 26 * (1 - t));
      let b = Math.round(18 + 18 * (1 - t));
      let a = 255;

      // Subtle inner border ring
      const edgeDist = Math.min(px, py, size - px, size - py);
      if (edgeDist < Math.max(1.2, size * 0.045)) {
        r = 75;
        g = 230;
        b = 180;
        a = 210;
      }

      // Normalized coordinates -1..1
      const nx = (px - cx) / (size * 0.36);
      const ny = (py - cy) / (size * 0.36);

      // Stylized "A" (Akari) chevron + gold crossbar representing collected data rows
      const leftLeg = Math.abs(nx + 0.45 * (ny + 0.85)) < 0.22 && ny > -0.85 && ny < 0.82;
      const rightLeg = Math.abs(nx - 0.45 * (ny + 0.85)) < 0.22 && ny > -0.85 && ny < 0.82;
      const crossbar = Math.abs(ny - 0.22) < 0.16 && Math.abs(nx) < 0.52;
      const apex = nx * nx + (ny + 0.78) * (ny + 0.78) < 0.09;

      if (leftLeg || rightLeg || apex) {
        r = 75;
        g = 230;
        b = 180;
        a = 255;
      }
      if (crossbar) {
        r = 235;
        g = 199;
        b = 127;
        a = 255;
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
    }
  }
  return encodePng(size, size, buf);
}

for (const size of [16, 32, 48, 128]) {
  const png = drawIcon(size);
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png);
}
console.log("Generated extension icons in", outDir);
