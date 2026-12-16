const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function setPixel(px, size, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  const i = (y * size + x) * 4;
  const srcA = a / 255;
  const dstA = px[i + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  px[i] = Math.round((r * srcA + px[i] * dstA * (1 - srcA)) / outA);
  px[i + 1] = Math.round((g * srcA + px[i + 1] * dstA * (1 - srcA)) / outA);
  px[i + 2] = Math.round((b * srcA + px[i + 2] * dstA * (1 - srcA)) / outA);
  px[i + 3] = Math.round(outA * 255);
}

function draw(size) {
  const px = new Uint8Array(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const corner = size * 0.22;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = Math.abs(x + 0.5 - size / 2) - (size / 2 - corner);
      const dy = Math.abs(y + 0.5 - size / 2) - (size / 2 - corner);
      const outside = Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - corner;
      if (outside > 0.6) continue;
      const alpha = outside > -0.6 ? Math.round(255 * Math.max(0, 0.6 - outside) / 1.2) : 255;
      setPixel(px, size, x, y, 29, 26, 22, alpha);
    }
  }

  const rx = size * 0.28;
  const ry = size * 0.16;
  const stroke = Math.max(1.15, size * 0.045);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
      const edge = Math.abs(d - 1) * Math.min(rx, ry);
      if (edge >= stroke) continue;
      const alpha = Math.round(255 * Math.max(0, 1 - edge / stroke));
      setPixel(px, size, x, y, 244, 240, 230, alpha);
    }
  }

  const dotR = Math.max(1.4, size * 0.075);
  const dotX = cx + rx * 0.78;
  const dotY = cy + ry * 0.95;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x - dotX, y - dotY);
      if (d > dotR) continue;
      const alpha = d > dotR - 0.8 ? Math.round(255 * Math.max(0, dotR - d)) : 255;
      setPixel(px, size, x, y, 15, 110, 69, alpha);
    }
  }

  return px;
}

function png(size) {
  const px = draw(size);
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (stride + 1);
    raw[row] = 0;
    raw.set(px.subarray(y * stride, (y + 1) * stride), row + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const root = path.resolve(__dirname, '..');
const iconDir = path.join(root, 'extension', 'icons');
fs.mkdirSync(iconDir, { recursive: true });
for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(iconDir, `icon${size}.png`), png(size));
}
fs.writeFileSync(path.join(root, 'favicon.png'), png(32));
console.log('icons written');
