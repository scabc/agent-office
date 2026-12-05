import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'build-assets');

// CRC32 lookup table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const crcVal = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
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
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function parseHex(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    clean.length === 8 ? parseInt(clean.slice(6, 8), 16) : 255,
  ];
}

function setPx(buf, width, height, x, y, rgba) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const idx = (y * width + x) * 4;
  buf[idx] = rgba[0];
  buf[idx + 1] = rgba[1];
  buf[idx + 2] = rgba[2];
  buf[idx + 3] = rgba[3];
}

function fillRect(buf, width, height, x, y, w, h, rgba) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      setPx(buf, width, height, px, py, rgba);
    }
  }
}

function renderAppIconLogical() {
  const gridSize = 64;
  const logical = Buffer.alloc(gridSize * gridSize * 4);

  const cBg = parseHex('#2E3440');
  const cBgLight = parseHex('#3A4152');
  const cWall = parseHex('#F2EFE9');
  const cWallEdge = parseHex('#CFC9BC');
  const cFloorLight = parseHex('#E8E4DA');
  const cFloorShade = parseHex('#D8D2C4');
  const cDeskWood = parseHex('#B08968');
  const cDeskEdge = parseHex('#8A6A4F');
  const cMonitor = parseHex('#2E3440');
  const cGlow = parseHex('#9BE7C4');
  const cGlowDim = parseHex('#5CC89C');
  const cDesign = parseHex('#E07856');
  const cEng = parseHex('#5B8DEF');
  const cOps = parseHex('#43B581');
  const cSkin = parseHex('#F2C9A0');
  const cGlass = parseHex('#A8D8EA');
  const cGlassEdge = parseHex('#6FB3D1');
  const cShadow = parseHex('#1E2A3A');

  // Rounded macOS icon squircle inside 64x64 logical grid (safe padding 4px each side -> 56x56)
  const pad = 4;
  const inner = gridSize - pad * 2;
  const radius = 12;
  for (let y = pad; y < gridSize - pad; y++) {
    for (let x = pad; x < gridSize - pad; x++) {
      const lx = x - pad;
      const ly = y - pad;
      const dx = lx < radius ? radius - lx : lx >= inner - radius ? lx - (inner - radius - 1) : 0;
      const dy = ly < radius ? radius - ly : ly >= inner - radius ? ly - (inner - radius - 1) : 0;
      if (dx * dx + dy * dy <= radius * radius) {
        const isBorder = lx === 0 || ly === 0 || lx === inner - 1 || ly === inner - 1 || dx * dx + dy * dy >= (radius - 1) * (radius - 1);
        setPx(logical, gridSize, gridSize, x, y, isBorder ? cBgLight : cBg);
      }
    }
  }

  // Isometric pixel office floor diamond centered in lower half
  const cx = 32;
  const cy = 40;
  for (let dy = -12; dy <= 12; dy++) {
    const halfW = Math.floor((12 - Math.abs(dy)) * 1.9);
    for (let dx = -halfW; dx <= halfW; dx++) {
      const px = cx + dx;
      const py = cy + dy;
      const checker = ((Math.floor((px + py) / 2) + Math.floor(py / 2)) & 1) === 0;
      let col = checker ? cFloorLight : cFloorShade;
      if (dy === 12 || Math.abs(dx) >= halfW - 1) col = cWallEdge;
      setPx(logical, gridSize, gridSize, px, py, col);
    }
  }

  // Back walls (left & right corners)
  fillRect(logical, gridSize, gridSize, 16, 17, 16, 11, cWall);
  fillRect(logical, gridSize, gridSize, 32, 17, 16, 11, cWallEdge);
  fillRect(logical, gridSize, gridSize, 15, 16, 34, 1, cWallEdge);

  // Glass meeting window pane (checker dithered)
  for (let y = 19; y <= 24; y++) {
    for (let x = 35; x <= 44; x++) {
      const edge = x === 35 || x === 44 || y === 19 || y === 24;
      const dither = (x + y) % 2 === 0;
      setPx(logical, gridSize, gridSize, x, y, edge ? cGlassEdge : dither ? cGlass : cWall);
    }
  }

  // Grounding desk shadow
  fillRect(logical, gridSize, gridSize, 20, 39, 24, 3, cShadow);

  // Pixel desk
  fillRect(logical, gridSize, gridSize, 20, 33, 24, 5, cDeskWood);
  fillRect(logical, gridSize, gridSize, 20, 38, 24, 2, cDeskEdge);

  // Center monitor with bright mint glow
  fillRect(logical, gridSize, gridSize, 24, 21, 16, 12, cMonitor);
  fillRect(logical, gridSize, gridSize, 26, 23, 12, 8, cGlow);
  fillRect(logical, gridSize, gridSize, 27, 25, 7, 1, cGlowDim);
  fillRect(logical, gridSize, gridSize, 27, 27, 10, 1, cGlowDim);
  fillRect(logical, gridSize, gridSize, 30, 33, 4, 2, cMonitor);

  // Three department pixel avatars sitting side-by-side (Design, Engineering, Operations)
  const agents = [
    { x: 18, y: 27, shirt: cDesign },
    { x: 30, y: 29, shirt: cEng },
    { x: 42, y: 27, shirt: cOps },
  ];
  for (const ag of agents) {
    // Head
    fillRect(logical, gridSize, gridSize, ag.x + 1, ag.y, 4, 4, cSkin);
    fillRect(logical, gridSize, gridSize, ag.x + 1, ag.y - 1, 4, 1, cMonitor);
    // Shirt
    fillRect(logical, gridSize, gridSize, ag.x, ag.y + 4, 6, 4, ag.shirt);
  }

  return { gridSize, logical };
}

function renderAppIconPng(size) {
  const { gridSize, logical } = renderAppIconLogical();
  const scale = Math.max(1, Math.floor(size / gridSize));
  const outSize = gridSize * scale;
  const out = Buffer.alloc(outSize * outSize * 4);
  for (let ly = 0; ly < gridSize; ly++) {
    for (let lx = 0; lx < gridSize; lx++) {
      const sIdx = (ly * gridSize + lx) * 4;
      const r = logical[sIdx];
      const g = logical[sIdx + 1];
      const b = logical[sIdx + 2];
      const a = logical[sIdx + 3];
      for (let sy = 0; sy < scale; sy++) {
        const y = ly * scale + sy;
        for (let sx = 0; sx < scale; sx++) {
          const x = lx * scale + sx;
          const dIdx = (y * outSize + x) * 4;
          out[dIdx] = r;
          out[dIdx + 1] = g;
          out[dIdx + 2] = b;
          out[dIdx + 3] = a;
        }
      }
    }
  }
  return encodeRgbaPng(outSize, outSize, out);
}

function renderAppIcon1024() {
  return renderAppIconPng(1024);
}

function downscaleLogicalPng(size) {
  const { gridSize, logical } = renderAppIconLogical();
  if (size >= gridSize) return renderAppIconPng(size);
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    const sy = Math.min(gridSize - 1, Math.floor((y * gridSize) / size));
    for (let x = 0; x < size; x++) {
      const sx = Math.min(gridSize - 1, Math.floor((x * gridSize) / size));
      const sIdx = (sy * gridSize + sx) * 4;
      const dIdx = (y * size + x) * 4;
      out[dIdx] = logical[sIdx];
      out[dIdx + 1] = logical[sIdx + 1];
      out[dIdx + 2] = logical[sIdx + 2];
      out[dIdx + 3] = logical[sIdx + 3];
    }
  }
  return encodeRgbaPng(size, size, out);
}

function buildWindowsIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // image type: ICO
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;
  for (const entry of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.size >= 256 ? 0 : entry.size;
    dir[1] = entry.size >= 256 ? 0 : entry.size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4); // color planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(entry.data.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += entry.data.length;
  }
  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.data)]);
}

function renderTrayIcon(size) {
  // 16x16 logical pixel-art monitor + 3 agent dots in solid black for macOS Template adaptation
  const logical = Buffer.alloc(16 * 16 * 4);
  const black = [0, 0, 0, 255];

  // Outer monitor bezel
  fillRect(logical, 16, 16, 2, 2, 12, 1, black);
  fillRect(logical, 16, 16, 2, 10, 12, 1, black);
  fillRect(logical, 16, 16, 2, 2, 1, 9, black);
  fillRect(logical, 16, 16, 13, 2, 1, 9, black);
  // Three little agent heads inside the monitor screen
  fillRect(logical, 16, 16, 4, 5, 2, 3, black);
  fillRect(logical, 16, 16, 7, 4, 2, 4, black);
  fillRect(logical, 16, 16, 10, 5, 2, 3, black);
  // Stand + base
  fillRect(logical, 16, 16, 7, 11, 2, 2, black);
  fillRect(logical, 16, 16, 5, 13, 6, 1, black);

  if (size === 16) return encodeRgbaPng(16, 16, logical);

  const scale = Math.max(1, Math.floor(size / 16));
  const out = Buffer.alloc(size * size * 4);
  for (let ly = 0; ly < 16; ly++) {
    for (let lx = 0; lx < 16; lx++) {
      const sIdx = (ly * 16 + lx) * 4;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const dIdx = ((ly * scale + sy) * size + (lx * scale + sx)) * 4;
          out[dIdx] = logical[sIdx];
          out[dIdx + 1] = logical[sIdx + 1];
          out[dIdx + 2] = logical[sIdx + 2];
          out[dIdx + 3] = logical[sIdx + 3];
        }
      }
    }
  }
  return encodeRgbaPng(size, size, out);
}

function buildMacIcns(iconPngPath, icnsOutPath) {
  const iconsetDir = path.join(OUT_DIR, 'icon.iconset');
  fs.rmSync(iconsetDir, { recursive: true, force: true });
  fs.mkdirSync(iconsetDir, { recursive: true });

  const sizes = [
    [16, 'icon_16x16.png'],
    [32, 'icon_16x16@2x.png'],
    [32, 'icon_32x32.png'],
    [64, 'icon_32x32@2x.png'],
    [128, 'icon_128x128.png'],
    [256, 'icon_128x128@2x.png'],
    [256, 'icon_256x256.png'],
    [512, 'icon_256x256@2x.png'],
    [512, 'icon_512x512.png'],
    [1024, 'icon_512x512@2x.png'],
  ];

  for (const [px, name] of sizes) {
    execFileSync('sips', ['-z', String(px), String(px), iconPngPath, '--out', path.join(iconsetDir, name)], {
      stdio: 'ignore',
    });
  }
  execFileSync('iconutil', ['-c', 'icns', iconsetDir, '-o', icnsOutPath], { stdio: 'ignore' });
  fs.rmSync(iconsetDir, { recursive: true, force: true });
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const iconPngPath = path.join(OUT_DIR, 'icon.png');
fs.writeFileSync(iconPngPath, renderAppIcon1024());
fs.writeFileSync(
  path.join(OUT_DIR, 'icon.ico'),
  buildWindowsIco([
    { size: 16, data: downscaleLogicalPng(16) },
    { size: 32, data: downscaleLogicalPng(32) },
    { size: 64, data: downscaleLogicalPng(64) },
    { size: 256, data: downscaleLogicalPng(256) },
  ]),
);
fs.writeFileSync(path.join(OUT_DIR, 'trayTemplate.png'), renderTrayIcon(16));
fs.writeFileSync(path.join(OUT_DIR, 'trayTemplate@2x.png'), renderTrayIcon(32));

if (process.platform === 'darwin') {
  const icnsPath = path.join(OUT_DIR, 'icon.icns');
  buildMacIcns(iconPngPath, icnsPath);
}

console.log('[desktop:icons] Generated procedural icons in', OUT_DIR);
