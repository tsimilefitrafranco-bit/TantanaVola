import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter none
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const bg = [15, 118, 110, 255]; // #0F766E
  const innerBg = [17, 94, 89, 255]; // #115E59
  const white = [248, 250, 252, 255]; // #F8FAFC
  const mint = [94, 234, 212, 255]; // #5EEAD4

  const pad = maskable ? 0.16 : 0.08;
  const cornerRadius = maskable ? 0 : size * 0.22;

  function inRoundedRect(x, y, rx, ry, rw, rh, r) {
    if (x < rx || x >= rx + rw || y < ry || y >= ry + rh) return false;
    if (r <= 0) return true;
    const cx = x < rx + r ? rx + r : x > rx + rw - r ? rx + rw - r : x;
    const cy = y < ry + r ? ry + r : y > ry + rh - r ? ry + rh - r : y;
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= r * r;
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const inOuter = inRoundedRect(x, y, 0, 0, size, size, cornerRadius);
      if (!inOuter) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
        continue;
      }

      let color = bg;
      const m = size * pad;
      if (inRoundedRect(x, y, m, m, size - 2 * m, size - 2 * m, size * 0.14)) {
        color = innerBg;
      }

      // Normalized coordinates inside safe area [0, 1]
      const nx = (x - m) / (size - 2 * m);
      const ny = (y - m) / (size - 2 * m);

      // Stylized "T" bar
      const inTTop = nx >= 0.18 && nx <= 0.82 && ny >= 0.22 && ny <= 0.34;
      const inTStem = nx >= 0.43 && nx <= 0.57 && ny >= 0.22 && ny <= 0.78;
      if (inTTop || inTStem) {
        color = white;
      }

      // Stylized rising "V" chevron accent for Vola
      if (ny >= 0.44 && ny <= 0.78 && nx >= 0.56 && nx <= 0.88) {
        const t = (ny - 0.44) / 0.34; // 0 to 1
        const leftArmCenter = 0.60 + t * 0.12;
        const rightArmCenter = 0.84 - t * 0.12;
        if (Math.abs(nx - leftArmCenter) <= 0.045 || Math.abs(nx - rightArmCenter) <= 0.045) {
          color = mint;
        }
      }

      rgba[idx] = color[0];
      rgba[idx + 1] = color[1];
      rgba[idx + 2] = color[2];
      rgba[idx + 3] = color[3];
    }
  }
  return encodePNG(size, size, rgba);
}

fs.writeFileSync(path.join(PUBLIC_DIR, 'pwa-192x192.png'), renderIcon(192, false));
fs.writeFileSync(path.join(PUBLIC_DIR, 'pwa-512x512.png'), renderIcon(512, false));
fs.writeFileSync(path.join(PUBLIC_DIR, 'pwa-maskable-512x512.png'), renderIcon(512, true));
fs.writeFileSync(path.join(PUBLIC_DIR, 'apple-touch-icon.png'), renderIcon(180, true));
console.log('Generated PWA PNG icons in public/');
