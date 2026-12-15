import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function renderIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const s = size / 256;

  function setPixel(x, y, r, g, b, a = 255) {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const idx = (y * size + x) * 4;
    const alpha = a / 255;
    const inv = 1 - alpha;
    rgba[idx] = Math.round(r * alpha + rgba[idx] * inv);
    rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv);
    rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv);
    rgba[idx + 3] = Math.min(255, Math.round(a + rgba[idx + 3] * inv));
  }

  function drawEllipse(cx, cy, rx, ry, r, g, b) {
    const x0 = Math.floor((cx - rx) * s - 2);
    const x1 = Math.ceil((cx + rx) * s + 2);
    const y0 = Math.floor((cy - ry) * s - 2);
    const y1 = Math.ceil((cy + ry) * s + 2);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const nx = (x / s - cx) / rx;
        const ny = (y / s - cy) / ry;
        const d = Math.sqrt(nx * nx + ny * ny);
        if (d <= 1.0) {
          const edge = Math.min(1, (1.0 - d) * Math.min(rx, ry) * s * 0.85);
          setPixel(x, y, r, g, b, Math.round(edge * 255));
        }
      }
    }
  }

  drawEllipse(70, 74, 30, 32, 74, 42, 26);
  drawEllipse(72, 78, 17, 19, 212, 140, 132);
  drawEllipse(186, 74, 30, 32, 74, 42, 26);
  drawEllipse(184, 78, 17, 19, 212, 140, 132);
  drawEllipse(128, 140, 88, 78, 222, 132, 58);
  drawEllipse(76, 154, 44, 38, 232, 152, 82);
  drawEllipse(180, 154, 44, 38, 232, 152, 82);
  drawEllipse(128, 86, 26, 20, 174, 90, 34);
  drawEllipse(128, 172, 72, 48, 245, 236, 226);
  drawEllipse(88, 128, 13, 14, 22, 16, 14);
  drawEllipse(168, 128, 13, 14, 22, 16, 14);
  drawEllipse(128, 146, 11, 8, 235, 148, 150);

  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function pngChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const rawScanlines = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    rawScanlines[rowStart] = 0;
    rgba.copy(rawScanlines, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(rawScanlines, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [16, 48, 128]) {
  const outPath = path.resolve(`browser-extension/icons/icon${size}.png`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, renderIconPng(size));
}
console.log('Generated browser-extension PNG icons (16, 48, 128).');
