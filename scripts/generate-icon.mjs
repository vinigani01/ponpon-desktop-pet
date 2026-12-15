import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;
const rgba = Buffer.alloc(SIZE * SIZE * 4);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  const idx = (y * SIZE + x) * 4;
  const alpha = a / 255;
  const inv = 1 - alpha;
  rgba[idx] = Math.round(r * alpha + rgba[idx] * inv);
  rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv);
  rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv);
  rgba[idx + 3] = Math.min(255, Math.round(a + rgba[idx + 3] * inv));
}

function drawEllipse(cx, cy, rx, ry, r, g, b) {
  const x0 = Math.floor(cx - rx - 2);
  const x1 = Math.ceil(cx + rx + 2);
  const y0 = Math.floor(cy - ry - 2);
  const y1 = Math.ceil(cy + ry + 2);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      const d = Math.sqrt(nx * nx + ny * ny);
      if (d <= 1.0) {
        const edge = Math.min(1, (1.0 - d) * Math.min(rx, ry) * 0.75);
        setPixel(x, y, r, g, b, Math.round(edge * 255));
      }
    }
  }
}

// Ears
drawEllipse(70, 74, 30, 32, 74, 42, 26);
drawEllipse(72, 78, 17, 19, 212, 140, 132);
drawEllipse(186, 74, 30, 32, 74, 42, 26);
drawEllipse(184, 78, 17, 19, 212, 140, 132);

// Golden head & cheeks
drawEllipse(128, 140, 88, 78, 222, 132, 58);
drawEllipse(76, 154, 44, 38, 232, 152, 82);
drawEllipse(180, 154, 44, 38, 232, 152, 82);

// Forehead chestnut tuft
drawEllipse(128, 86, 26, 20, 174, 90, 34);

// Cream lower cheeks & muzzle
drawEllipse(128, 172, 72, 48, 245, 236, 226);
drawEllipse(112, 156, 20, 15, 248, 241, 234);
drawEllipse(144, 156, 20, 15, 248, 241, 234);

// Glossy dark eyes + white catchlights
drawEllipse(88, 128, 13, 14, 22, 16, 14);
drawEllipse(84, 122, 4.5, 4.5, 255, 255, 255);
drawEllipse(168, 128, 13, 14, 22, 16, 14);
drawEllipse(164, 122, 4.5, 4.5, 255, 255, 255);

// Pink nose
drawEllipse(128, 146, 11, 8, 235, 148, 150);

// Encode PNG cleanly using built-in zlib
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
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

function encodePngFromRgba(srcRgba, width, height) {
  const rawScanlines = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    rawScanlines[rowStart] = 0; // filter type 0
    srcRgba.copy(rawScanlines, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(rawScanlines, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function downsampleRgba(srcRgba, srcSize, targetSize) {
  if (targetSize === srcSize) return srcRgba;
  const out = Buffer.alloc(targetSize * targetSize * 4);
  const scale = srcSize / targetSize;
  for (let ty = 0; ty < targetSize; ty++) {
    const sy0 = Math.floor(ty * scale);
    const sy1 = Math.min(srcSize, Math.ceil((ty + 1) * scale));
    for (let tx = 0; tx < targetSize; tx++) {
      const sx0 = Math.floor(tx * scale);
      const sx1 = Math.min(srcSize, Math.ceil((tx + 1) * scale));
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const sIdx = (sy * srcSize + sx) * 4;
          const a = srcRgba[sIdx + 3] / 255;
          rSum += srcRgba[sIdx] * a;
          gSum += srcRgba[sIdx + 1] * a;
          bSum += srcRgba[sIdx + 2] * a;
          aSum += a;
          count++;
        }
      }
      const dIdx = (ty * targetSize + tx) * 4;
      const avgA = count > 0 ? aSum / count : 0;
      if (avgA > 0.001) {
        out[dIdx] = Math.min(255, Math.round(rSum / aSum));
        out[dIdx + 1] = Math.min(255, Math.round(gSum / aSum));
        out[dIdx + 2] = Math.min(255, Math.round(bSum / aSum));
        out[dIdx + 3] = Math.min(255, Math.round(avgA * 255));
      }
    }
  }
  return out;
}

function encodeIcoBmpEntry(srcRgba, size) {
  const andRowBytes = Math.ceil(size / 32) * 4;
  const xorBytes = size * size * 4;
  const andBytes = andRowBytes * size;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(xorBytes + andBytes, 20); // biSizeImage

  const xor = Buffer.alloc(xorBytes);
  const andMask = Buffer.alloc(andBytes);

  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y; // ICO DIB is bottom-up
    for (let x = 0; x < size; x++) {
      const sIdx = (srcY * size + x) * 4;
      const dIdx = (y * size + x) * 4;
      const a = srcRgba[sIdx + 3];
      xor[dIdx] = srcRgba[sIdx + 2]; // B
      xor[dIdx + 1] = srcRgba[sIdx + 1]; // G
      xor[dIdx + 2] = srcRgba[sIdx]; // R
      xor[dIdx + 3] = a; // A
      if (a === 0) {
        const byteIdx = y * andRowBytes + (x >> 3);
        andMask[byteIdx] |= 1 << (7 - (x & 7));
      }
    }
  }

  return Buffer.concat([header, xor, andMask]);
}

function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type: ICO
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const entry of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.size >= 256 ? 0 : entry.size;
    dir[1] = entry.size >= 256 ? 0 : entry.size;
    dir[2] = 0; // ColorCount
    dir[3] = 0; // Reserved
    dir.writeUInt16LE(1, 4); // Planes
    dir.writeUInt16LE(32, 6); // BitCount
    dir.writeUInt32LE(entry.data.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += entry.data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.data)]);
}

const png = encodePngFromRgba(rgba, SIZE, SIZE);
const pngOutPath = path.resolve('assets/icon.png');
fs.mkdirSync(path.dirname(pngOutPath), { recursive: true });
fs.writeFileSync(pngOutPath, png);
console.log(`Generated ${pngOutPath} (${png.length} bytes)`);

const icoSizes = [16, 32, 48, 64, 128];
const icoEntries = icoSizes.map((size) => ({
  size,
  data: encodeIcoBmpEntry(downsampleRgba(rgba, SIZE, size), size),
}));
icoEntries.push({ size: 256, data: png });

const ico = buildIco(icoEntries);
const icoOutPath = path.resolve('assets/icon.ico');
fs.writeFileSync(icoOutPath, ico);
console.log(`Generated ${icoOutPath} (${ico.length} bytes, sizes: ${[...icoSizes, 256].join(', ')})`);
