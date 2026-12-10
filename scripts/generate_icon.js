/**
 * Pure Node.js icon generator (zero external native dependencies).
 * Generates assets/icon.png (256x256 RGBA PNG) and assets/icon.ico (PNG-in-ICO).
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 256;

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
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const crcVal = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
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

  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter type 0
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function roundedRectSdf(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - (halfW - r);
  const qy = Math.abs(py - cy) - (halfH - r);
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inDist = Math.min(Math.max(qx, qy), 0);
  return outDist + inDist - r;
}

function blendPixel(buf, idx, r, g, b, a) {
  const alpha = clamp(a, 0, 1);
  const inv = 1 - alpha;
  buf[idx] = Math.round(buf[idx] * inv + r * alpha);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * alpha);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * alpha);
  buf[idx + 3] = Math.round(clamp(buf[idx + 3] / 255 + alpha * (1 - buf[idx + 3] / 255), 0, 1) * 255);
}

function renderIconRgba() {
  const rgba = Buffer.alloc(SIZE * SIZE * 4);

  // Network/geometric "S" nodes & edges inside 256x256 badge
  const nodes = [
    { x: 172, y: 76, r: 14, color: [56, 189, 248] },   // top-right cyan
    { x: 96, y: 76, r: 14, color: [99, 102, 241] },    // top-left indigo
    { x: 84, y: 124, r: 14, color: [129, 140, 248] },  // mid-left
    { x: 172, y: 132, r: 14, color: [34, 211, 238] },  // mid-right
    { x: 160, y: 180, r: 14, color: [56, 189, 248] },  // bot-right
    { x: 84, y: 180, r: 14, color: [168, 85, 247] }    // bot-left violet
  ];
  const segments = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5]
  ];

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const idx = (y * SIZE + x) * 4;
      const sdf = roundedRectSdf(x + 0.5, y + 0.5, 128, 128, 114, 114, 48);
      if (sdf > 1.5) continue;

      const bgAlpha = clamp(1 - (sdf + 0.5), 0, 1);
      const t = (x + y) / (SIZE * 2);

      // Deep slate -> indigo gradient background
      let r = Math.round(15 + t * 24);
      let g = Math.round(23 + t * 22);
      let b = Math.round(48 + t * 62);

      // Soft ambient cyan glow top-right
      const glow1 = Math.exp(-((x - 190) ** 2 + (y - 62) ** 2) / 5500);
      r = Math.min(255, Math.round(r + glow1 * 30));
      g = Math.min(255, Math.round(g + glow1 * 95));
      b = Math.min(255, Math.round(b + glow1 * 130));

      // Subtle inner border ring
      if (sdf > -3.5 && sdf < -0.5) {
        r = Math.min(255, r + 45);
        g = Math.min(255, g + 60);
        b = Math.min(255, b + 95);
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = Math.round(bgAlpha * 255);

      // Draw connecting glowing bars
      for (const [aIdx, bIdx] of segments) {
        const n1 = nodes[aIdx];
        const n2 = nodes[bIdx];
        const d = distToSegment(x + 0.5, y + 0.5, n1.x, n1.y, n2.x, n2.y);
        if (d < 12) {
          const lineAlpha = clamp((10.5 - d) / 2, 0, 1) * bgAlpha;
          blendPixel(rgba, idx, 224, 242, 254, lineAlpha * 0.92);
        }
      }

      // Draw nodes on top
      for (const node of nodes) {
        const dn = Math.hypot(x + 0.5 - node.x, y + 0.5 - node.y);
        if (dn < node.r + 3) {
          const outerAlpha = clamp((node.r + 1.5 - dn) / 2, 0, 1) * bgAlpha;
          blendPixel(rgba, idx, node.color[0], node.color[1], node.color[2], outerAlpha);
          if (dn < node.r - 4) {
            const innerAlpha = clamp((node.r - 4.5 - dn) / 1.5, 0, 1) * bgAlpha;
            blendPixel(rgba, idx, 255, 255, 255, innerAlpha * 0.95);
          }
        }
      }
    }
  }

  return rgba;
}

function buildIcoFromPng(pngBuf) {
  // ICONDIR (6 bytes) + ICONDIRENTRY (16 bytes) + PNG payload
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(1, 4); // count = 1

  const entry = Buffer.alloc(16);
  entry[0] = 0; // width 0 => 256
  entry[1] = 0; // height 0 => 256
  entry[2] = 0; // color count
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4);  // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12); // offset = 6 + 16

  return Buffer.concat([header, entry, pngBuf]);
}

function main() {
  const assetsDir = path.join(__dirname, '..', 'assets');
  if (!fs.existsSync(assetsDir)) fs.mkdirSync(assetsDir, { recursive: true });

  const rgba = renderIconRgba();
  const pngBuf = encodePng(SIZE, SIZE, rgba);
  const icoBuf = buildIcoFromPng(pngBuf);

  const pngPath = path.join(assetsDir, 'icon.png');
  const icoPath = path.join(assetsDir, 'icon.ico');
  fs.writeFileSync(pngPath, pngBuf);
  fs.writeFileSync(icoPath, icoBuf);

  console.log(`Generated ${pngPath} (${pngBuf.length} bytes)`);
  console.log(`Generated ${icoPath} (${icoBuf.length} bytes)`);
}

main();
