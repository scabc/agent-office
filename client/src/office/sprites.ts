import type { Department } from '@shared/types';

export const PALETTE = {
  floorLight: '#E8E4DA',
  floorShade: '#D8D2C4',
  wall: '#F2EFE9',
  wallEdge: '#CFC9BC',
  deskWood: '#B08968',
  deskEdge: '#8A6A4F',
  chair: '#5A6270',
  chairDim: '#464D59',
  monitorBody: '#2E3440',
  monitorGlow: '#9BE7C4',
  monitorGlowF1: '#B5F2D6',
  monitorError: '#E05D5D',
  monitorOff: '#1E232B',
  plantGreen: '#4E9A51',
  plantDark: '#35703A',
  pot: '#B5654A',
  glass: '#A8D8EA',
  glassEdge: '#6FB3D1',
  glassEdgeBright: '#9AE4FF',
  deptDesign: '#E07856',
  deptEng: '#5B8DEF',
  deptOps: '#43B581',
  agentBodyBase: '#3A4152',
  skinTones: ['#F2C9A0', '#C98D64', '#8A5A3B'] as const,
  // Reserved palette slot for future night/dim mode (not rendered in v1)
  nightOverlay: '#1E2A3A',
} as const;

export type PixelMap = readonly string[];

export interface ColorRamp {
  light: string;
  base: string;
  shadow: string;
  outline: string;
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

const MAX_COLOR_CACHE = 512;
const mixHexCache = new Map<string, string>();
const shadeHexCache = new Map<string, string>();
const rampCache = new Map<string, ColorRamp>();
const appearanceCache = new Map<
  string,
  {
    skin: string;
    skinShadow: string;
    skinOutline: string;
    hairVariant: 0 | 1 | 2;
    hairColor: string;
  }
>();

function setBoundedMap<V>(map: Map<string, V>, key: string, value: V, limit = MAX_COLOR_CACHE): V {
  if (map.size >= limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
  return value;
}

export function mixHex(baseHex: string, tintHex: string, weight: number): string {
  const key = `${baseHex}|${tintHex}|${weight}`;
  const cached = mixHexCache.get(key);
  if (cached !== undefined) return cached;
  const [r1, g1, b1] = parseHex(baseHex);
  const [r2, g2, b2] = parseHex(tintHex);
  return setBoundedMap(
    mixHexCache,
    key,
    toHex(
      r1 * (1 - weight) + r2 * weight,
      g1 * (1 - weight) + g2 * weight,
      b1 * (1 - weight) + b2 * weight,
    ),
  );
}

export function shadeHex(hex: string, factor: number): string {
  const key = `${hex}|${factor}`;
  const cached = shadeHexCache.get(key);
  if (cached !== undefined) return cached;
  const [r, g, b] = parseHex(hex);
  return setBoundedMap(shadeHexCache, key, toHex(r * factor, g * factor, b * factor));
}

export function makeRamp(baseHex: string): ColorRamp {
  const cached = rampCache.get(baseHex);
  if (cached) return cached;
  const outline = shadeHex(baseHex, 0.54);
  const ramp: ColorRamp = {
    light: mixHex(baseHex, '#FFFFFF', 0.22),
    base: toHex(...parseHex(baseHex)),
    shadow: shadeHex(baseHex, 0.78),
    // Never pure black: always a dark shade of its own base color
    outline: outline === '#000000' ? '#161920' : outline,
  };
  return setBoundedMap(rampCache, baseHex, ramp);
}

export function tileToneVariant(u: number, v: number, baseHex: string): string {
  const hash = ((u * 73856093) ^ (v * 19349663)) >>> 0;
  const mod = hash % 5;
  if (mod === 0) return mixHex(baseHex, '#FFFFFF', 0.035);
  if (mod === 1) return shadeHex(baseHex, 0.965);
  return baseHex;
}

export function resolveDepartmentAccent(dept: Pick<Department, 'id' | 'name' | 'color'>): string {
  if (dept.id === 'dept-design' || dept.name.includes('设计')) return PALETTE.deptDesign;
  if (dept.id === 'dept-eng' || dept.name.includes('工程')) return PALETTE.deptEng;
  if (dept.id === 'dept-ops' || dept.name.includes('运营')) return PALETTE.deptOps;
  return dept.color || PALETTE.deptEng;
}

const HAIR_COLORS = ['#3B2E2A', '#563D2D', '#76533B', '#2C3344', '#8E5E3B'] as const;

export function hashAgentId(agentId: string): number {
  let h = 2166136261;
  for (let i = 0; i < agentId.length; i++) {
    h ^= agentId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getAgentAppearance(agentId: string): {
  skin: string;
  skinShadow: string;
  skinOutline: string;
  hairVariant: 0 | 1 | 2;
  hairColor: string;
} {
  const cached = appearanceCache.get(agentId);
  if (cached) return cached;
  const h = hashAgentId(agentId);
  const skin = PALETTE.skinTones[h % PALETTE.skinTones.length];
  const hairVariant = ((h >>> 3) % 3) as 0 | 1 | 2;
  const hairColor = HAIR_COLORS[(h >>> 6) % HAIR_COLORS.length];
  return setBoundedMap(appearanceCache, agentId, {
    skin,
    skinShadow: shadeHex(skin, 0.84),
    skinOutline: shadeHex(skin, 0.56),
    hairVariant,
    hairColor,
  });
}

// Helper to normalize/assert exact width for hand-authored rows if needed
function padRows(rows: readonly string[], width: number): PixelMap {
  return rows.map((r) => (r.length === width ? r : r.slice(0, width).padEnd(width, '.')));
}

// ---------------------------------------------------------------------------
// 1. Floor tiles (exact 32x16 seamless 2:1 isometric diamond)
// ---------------------------------------------------------------------------
export const SPRITE_FLOOR_TILE: PixelMap = [
  '...............ne...............',
  '.............nnffee.............',
  '...........nnfffffffe...........',
  '.........nnffffffffffee.........',
  '.......nnffffffgfffffffee.......',
  '.....nnffffffffffffffffffee.....',
  '...nnffffgfffffffffffgfffffee...',
  '.nnfffffffffffffffffffffffffffe.',
  '.wwffffffffffffgffffffffffffffs.',
  '...wwfffffffffffffffffffffffss..',
  '.....wwfffffgfffffffffffffss....',
  '.......wwfffffffffffffffss......',
  '.........wwfffffffffffss........',
  '...........wwfffffffss..........',
  '.............wwfffss............',
  '...............ws...............',
];

function buildDitherDiamond(tokenA: string, tokenB: string): PixelMap {
  return SPRITE_FLOOR_TILE.map((row, r) =>
    row
      .split('')
      .map((ch, c) => {
        if (ch === '.') return '.';
        if ((r + c) % 2 === 0) return tokenA;
        return tokenB;
      })
      .join(''),
  );
}

export const SPRITE_DAYLIGHT_TILE: PixelMap = buildDitherDiamond('L', '.');
export const SPRITE_LAMP_GLOW_TILE: PixelMap = buildDitherDiamond('Y', '.');
export const SPRITE_MEETING_RUG_TILE: PixelMap = SPRITE_FLOOR_TILE.map((row, r) =>
  row
    .split('')
    .map((ch, c) => {
      if (ch === '.') return '.';
      if (ch === 'n' || ch === 'e' || ch === 'w' || ch === 's') return 'R';
      return (r + c) % 2 === 0 ? 'r' : 'f';
    })
    .join(''),
);

// ---------------------------------------------------------------------------
// Walls (16x38) with 3-shade plaster + baseboard trim + cap outline
// ---------------------------------------------------------------------------
function buildWallSlice(direction: 'right' | 'left'): PixelMap {
  const rows: string[] = [];
  const width = 16;
  const wallHeight = 30;
  const totalRows = wallHeight + 8;
  for (let y = 0; y < totalRows; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const topY = direction === 'right' ? Math.floor(x / 2) : Math.floor((width - 1 - x) / 2);
      const botY = topY + wallHeight;
      if (y < topY || y >= botY) {
        row += '.';
      } else if (y === topY) {
        row += 'O';
      } else if (y === topY + 1) {
        row += 'L';
      } else if (y >= botY - 3) {
        row += y === botY - 3 ? 'O' : 'B'; // Baseboard trim
      } else if (x === 0 || x === width - 1) {
        row += 'E';
      } else {
        row += 'W';
      }
    }
    rows.push(row);
  }
  return rows;
}

export const SPRITE_WALL_RIGHT: PixelMap = buildWallSlice('right');
export const SPRITE_WALL_LEFT: PixelMap = buildWallSlice('left');

function buildSlabEdge(direction: 'right' | 'left'): PixelMap {
  const rows: string[] = [];
  const width = 16;
  const skirtH = 6;
  for (let y = 0; y < skirtH + 8; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const topY = direction === 'right' ? Math.floor(x / 2) : Math.floor((width - 1 - x) / 2);
      const botY = topY + skirtH;
      if (y < topY || y >= botY) {
        row += '.';
      } else if (y === botY - 1 || x === 0) {
        row += 'O';
      } else if (y === topY) {
        row += 'L';
      } else {
        row += 'S';
      }
    }
    rows.push(row);
  }
  return rows;
}

export const SPRITE_SLAB_LEFT: PixelMap = buildSlabEdge('right');
export const SPRITE_SLAB_RIGHT: PixelMap = buildSlabEdge('left');

// ---------------------------------------------------------------------------
// Wall Decor & Entrance Door
// ---------------------------------------------------------------------------
// Daylight window sloping along +u wall (32x30)
export const SPRITE_WINDOW_RIGHT: PixelMap = (() => {
  const rows: string[] = [];
  const w = 32;
  const h = 18;
  for (let y = 0; y < h + 16; y++) {
    let row = '';
    for (let x = 0; x < w; x++) {
      const topY = Math.floor(x / 2);
      const botY = topY + h;
      if (y < topY || y >= botY) {
        row += '.';
      } else if (y === topY || y === botY - 1 || x === 0 || x === w - 1) {
        row += 'O';
      } else if (y === topY + 1 || x === 1) {
        row += 'E';
      } else if (x === 15 || x === 16 || y === topY + 9) {
        row += 'E';
      } else {
        row += (x + y) % 3 === 0 ? 'g' : 'G';
      }
    }
    rows.push(row);
  }
  return rows;
})();

// Entrance door along +u wall (24x40)
function buildDoor(open: boolean): PixelMap {
  const rows: string[] = [];
  const w = 24;
  const h = 28;
  for (let y = 0; y < h + 12; y++) {
    let row = '';
    for (let x = 0; x < w; x++) {
      const topY = Math.floor(x / 2);
      const botY = topY + h;
      if (y < topY || y >= botY) {
        row += '.';
      } else if (y === topY || x === 0 || x === w - 1 || y === botY - 1) {
        row += 'O';
      } else if (x <= 2 || x >= w - 3 || y <= topY + 2) {
        row += 'E';
      } else if (open && x >= 4 && x <= w - 5) {
        // Open doorway shows hallway depth + ajar door slab on right
        row += x >= w - 7 ? 'W' : 'I';
      } else if (y >= topY + 6 && y <= topY + 12 && x >= 6 && x <= w - 7) {
        row += (x + y) % 2 === 0 ? 'G' : 'W';
      } else if (y >= topY + 15 && y <= topY + 17 && x >= w - 6 && x <= w - 5) {
        row += 'H'; // Door handle
      } else {
        row += x % 4 === 0 ? 'S' : 'W';
      }
    }
    rows.push(row);
  }
  return rows;
}

export const SPRITE_DOOR_CLOSED: PixelMap = buildDoor(false);
export const SPRITE_DOOR_OPEN: PixelMap = buildDoor(true);

// Whiteboard on +v wall (32x26)
export const SPRITE_WHITEBOARD: PixelMap = (() => {
  const rows: string[] = [];
  const w = 32;
  const h = 16;
  for (let y = 0; y < h + 16; y++) {
    let row = '';
    for (let x = 0; x < w; x++) {
      const topY = Math.floor((w - 1 - x) / 2);
      const botY = topY + h;
      if (y < topY || y >= botY) {
        row += '.';
      } else if (y === topY || y === botY - 1 || x === 0 || x === w - 1) {
        row += 'O';
      } else if (y === topY + 1 || y === botY - 2 || x === 1 || x === w - 2) {
        row += 'E';
      } else if (y === topY + 5 && x >= 6 && x <= 14) {
        row += 'B';
      } else if (y === topY + 8 && x >= 8 && x <= 20) {
        row += 'R';
      } else if (y === topY + 11 && x >= 10 && x <= 24) {
        row += 'G';
      } else {
        row += 'W';
      }
    }
    rows.push(row);
  }
  return rows;
})();

// Wall clock (14x18)
export const SPRITE_WALL_CLOCK: PixelMap = padRows(
  [
    '....OOOOOO....',
    '..OOBBBBBBOO..',
    '.OBWWWWWWWWBO.',
    '.OBWWWWWOWWBO.',
    'OBWWWWWWOWWWBO',
    'OBWWWWWWOWWWBO',
    'OBWWWWWOOOWWBO',
    'OBWWWWWWWWWWBO',
    '.OBWWWWWWWWBO.',
    '.OBWWWWWWWWBO.',
    '..OOBBBBBBOO..',
    '....OOOOOO....',
  ],
  14,
);

// Framed posters (18x24)
export const SPRITE_POSTER_A: PixelMap = (() => {
  const rows: string[] = [];
  const w = 18;
  const h = 15;
  for (let y = 0; y < h + 9; y++) {
    let row = '';
    for (let x = 0; x < w; x++) {
      const topY = Math.floor(x / 2);
      const botY = topY + h;
      if (y < topY || y >= botY) row += '.';
      else if (y === topY || y === botY - 1 || x === 0 || x === w - 1) row += 'O';
      else if (y === topY + 1 || x === 1 || x === w - 2) row += 'F';
      else if (x >= 5 && x <= 11 && y >= topY + 4 && y <= topY + 8) row += 'A';
      else if (x >= 8 && x <= 14 && y >= topY + 7 && y <= topY + 11) row += 'B';
      else row += 'W';
    }
    rows.push(row);
  }
  return rows;
})();

export const SPRITE_POSTER_B: PixelMap = (() => {
  const rows: string[] = [];
  const w = 18;
  const h = 15;
  for (let y = 0; y < h + 9; y++) {
    let row = '';
    for (let x = 0; x < w; x++) {
      const topY = Math.floor((w - 1 - x) / 2);
      const botY = topY + h;
      if (y < topY || y >= botY) row += '.';
      else if (y === topY || y === botY - 1 || x === 0 || x === w - 1) row += 'O';
      else if (y === topY + 1 || x === 1 || x === w - 2) row += 'F';
      else if (x >= 4 && x <= 10 && y >= topY + 4 && y <= topY + 10) row += 'C';
      else if (x >= 9 && x <= 13 && y >= topY + 5 && y <= topY + 9) row += 'A';
      else row += 'W';
    }
    rows.push(row);
  }
  return rows;
})();

// Operations Wall Calendar Board (28x24)
export const SPRITE_CALENDAR_BOARD: PixelMap = (() => {
  const rows: string[] = [];
  const w = 28;
  const h = 16;
  for (let y = 0; y < h + 14; y++) {
    let row = '';
    for (let x = 0; x < w; x++) {
      const topY = Math.floor(x / 2);
      const botY = topY + h;
      if (y < topY || y >= botY) row += '.';
      else if (y === topY || y === botY - 1 || x === 0 || x === w - 1) row += 'O';
      else if (y <= topY + 3) row += 'A'; // Accent header bar
      else if ((x % 4 === 0 || (y - topY) % 3 === 0) && x > 2 && x < w - 3) row += 'L';
      else if (x >= 9 && x <= 11 && y >= topY + 6 && y <= topY + 8) row += 'G';
      else if (x >= 17 && x <= 19 && y >= topY + 9 && y <= topY + 11) row += 'A';
      else row += 'W';
    }
    rows.push(row);
  }
  return rows;
})();

// ---------------------------------------------------------------------------
// 2. Proportional Desk (64x40 px) with 3-shade wood ramp + 1px dark outline + monitor
// Tokens:
//   O = wood outline (#5C4430), L = wood light, W = wood base (#B08968), S = wood shadow (#8A6A4F)
//   o = chair/metal outline, C = chair (#5A6270), c = chair shadow
//   m = monitor outline, M = monitorBody (#2E3440), n = monitor highlight
//   G = monitor screen color, K = keyboard
// ---------------------------------------------------------------------------
export const SPRITE_DESK: PixelMap = padRows(
  [
    '...........................mmmmmmmmmmm..........................',
    '..........................mmnnnnnnnnnmm.........................',
    '..........................mMGGGGGGGGGMm.........................',
    '..........................mMGGGGGGGGGMm.........................',
    '..........................mMGGGGGGGGGMm.........................',
    '..........................mMGGGGGGGGGMm.........................',
    '..........................mMGGGGGGGGGMm.........................',
    '..........................mMMMMMMMMMMMm.........................',
    '...........................mmmmMMmmmm...........................',
    '......................OOOOOOO..MM..OOOOOOO......................',
    '....................OOLLLLLLLOOMMOOLLLLLLLOO....................',
    '..................OOLLLLLLLLLLLLLLLLLLLLLLLLOO..................',
    '................OOLLWWWWWWWWWWWWWWWWWWWWWWWWLLOO................',
    '..............OOLLWWWWWWWWWWWWWWWWWWWWWWWWWWWWLLOO..............',
    '............OOLLWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWLLOO............',
    '..........OOLLWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWLLOO..........',
    '........OOLLWWWWWWWWWWWWKKKKKKKWWWWWWWWWWWWWWWWWWWWLLOO.........',
    '......OOLLWWWWWWWWWWWWWWKKKKKKKWWWWWWWWWWWWWWWWWWWWWWLLOO.......',
    '....OOLLWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWLLOO....',
    '..OOLLWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWLLOO..',
    '.OLWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWLO.',
    '.OSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWSSSSO.',
    '..OSSSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWSSSSSSO..',
    '....OSSSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWSSSSSSO....',
    '......OSSSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWSSSSSSO......',
    '........OSSSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWSSSSSSO........',
    '...oCo....OSSSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWWWWWSSSSSSO....oCo...',
    '...oCo......OSSSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWSSSSSSO......oCo...',
    '...oCo........OSSSSSSSSSSWWWWWWWWWWWWWWWWWWSSSSSSO........oCo...',
    '...oCo..........OSSSSSSSSSSWWWWWWWWWWWWWWSSSSSSO..........oCo...',
    '...oCo............OSSSSSSSSSSWWWWWWWWWWSSSSSSO............oCo...',
    '...ooo..............OSSSSSSSSSSWWWWWWSSSSSSO..............ooo...',
    '......................OSSSSSSSSSSSSSSSSSSO......................',
    '........................OSSSSSSSSSSSSSSO........................',
    '..........................OSSSSSSSSSSO..........................',
    '............................OOSSSoOO............................',
    '..............................oCo...............................',
    '..............................oCo...............................',
    '..............................ooo...............................',
  ],
  64,
);

// Department Desk Props (overlaid cleanly on desk surface)
// Design: Drawing tablet + stylus + color swatches (22x14)
export const SPRITE_PROP_DESIGN_TABLET: PixelMap = padRows(
  [
    '.......oooooooo.......',
    '......oMMMMMMMMo......',
    '.....oMGGGGGGGGMo.....',
    '....oMGGGGGGGGGGMo....',
    '....oMMMMMMMMMMMMo....',
    '.....oooooooooooo.....',
    '..oRo..oBo..oGo.......',
    '..oRo..oBo..oGo.......',
    '..ooo..ooo..ooo.......',
  ],
  22,
);

// Engineering: Dual Monitors upgrade (30x20)
export const SPRITE_PROP_ENG_DUAL_MONITOR: PixelMap = padRows(
  [
    '..mmmmmmmmmm....mmmmmmmmmm....',
    '.mnnnnnnnnnnm..mnnnnnnnnnnm...',
    '.mMGGGGGGGGMm..mMGGGGGGGGMm...',
    '.mMGGGGGGGGMm..mMGGGGGGGGMm...',
    '.mMGGGGGGGGMm..mMGGGGGGGGMm...',
    '.mMGGGGGGGGMm..mMGGGGGGGGMm...',
    '.mMMMMMMMMMMm..mMMMMMMMMMMm...',
    '..mmmmMMmmmm....mmmmMMmmmm....',
    '......MM............MM........',
    '......mmmmmmmmmmmmmmmm........',
  ],
  30,
);

// Operations: Desk Phone (14x12)
export const SPRITE_PROP_OPS_PHONE: PixelMap = padRows(
  [
    '..ooooooooo...',
    '.oCCCCCCCCCoo.',
    '.oCMMMMMMMCCo.',
    'oCCWWWWWWWCCo.',
    'oCCBBBBBBBCCo.',
    '.oooooooooooo.',
  ],
  14,
);

// Engineering Zone: Server Rack (24x40)
function buildServerRack(frame: 0 | 1): PixelMap {
  const b1 = frame === 0 ? 'G' : 'D';
  const b2 = frame === 0 ? 'D' : 'G';
  const a1 = frame === 0 ? 'A' : 'D';
  return padRows(
    [
      '......oooooooooooo......',
      '....ooNNNNNNNNNNNNoo....',
      '...oNNNNNNNNNNNNNNNNo...',
      '...oMMMMMMMMMMMMMMMMo...',
      '...oMMCCCCCCCCCCCCMMo...',
      '...oMMCC' + b1 + 'C' + b2 + 'CCCCCCMMo...',
      '...oMMMMMMMMMMMMMMMMo...',
      '...oMMCCCCCCCCCCCCMMo...',
      '...oMMCC' + b2 + 'CC' + a1 + 'CCCCCMMo...',
      '...oMMMMMMMMMMMMMMMMo...',
      '...oMMCCCCCCCCCCCCMMo...',
      '...oMMCC' + b1 + 'C' + b1 + 'CCCCCCMMo...',
      '...oMMMMMMMMMMMMMMMMo...',
      '...oMMCCCCCCCCCCCCMMo...',
      '...oMMCC' + a1 + 'C' + b2 + 'CCCCCCMMo...',
      '...oMMMMMMMMMMMMMMMMo...',
      '...oMMDDDDDDDDDDDDMMo...',
      '...oMMDDDDDDDDDDDDMMo...',
      '...oMMMMMMMMMMMMMMMMo...',
      '...oMMDDDDDDDDDDDDMMo...',
      '...oMMDDDDDDDDDDDDMMo...',
      '...oMMMMMMMMMMMMMMMMo...',
      '....ooMMMMMMMMMMMMoo....',
      '......oooooooooooo......',
    ],
    24,
  );
}

export const SPRITE_SERVER_RACK_F0 = buildServerRack(0);
export const SPRITE_SERVER_RACK_F1 = buildServerRack(1);

// Shared Props: Bookshelf (30x42), Floor Lamp (16x42), Coffee Counter (38x34)
export const SPRITE_BOOKSHELF: PixelMap = padRows(
  [
    '.......oooooooooooooooo.......',
    '.....ooLLLLLLLLLLLLLLLLoo.....',
    '....oLLWWWWWWWWWWWWWWWWLLo....',
    '....oWOOOOOOOOOOOOOOOOOOWo....',
    '....oWO1122334411223344OWo....',
    '....oWO1122334411223344OWo....',
    '....oWO1122334411223344OWo....',
    '....oWSSSSSSSSSSSSSSSSSSWo....',
    '....oWOOOOOOOOOOOOOOOOOOWo....',
    '....oWO3344112233441122OWo....',
    '....oWO3344112233441122OWo....',
    '....oWO3344112233441122OWo....',
    '....oWSSSSSSSSSSSSSSSSSSWo....',
    '....oWOOOOOOOOOOOOOOOOOOWo....',
    '....oWO2211443322114433OWo....',
    '....oWO2211443322114433OWo....',
    '....oWO2211443322114433OWo....',
    '....oWSSSSSSSSSSSSSSSSSSWo....',
    '....oSSSSSSSSSSSSSSSSSSSSo....',
    '.....ooSSSSSSSSSSSSSSSSoo.....',
    '.......oooooooooooooooo.......',
  ],
  30,
);

export const SPRITE_FLOOR_LAMP: PixelMap = padRows(
  [
    '....oooooooo....',
    '...oYYYYYYYYo...',
    '..oYYYYYYYYYYo..',
    '..oYYWWWWWWYYo..',
    '...oooooooooo...',
    '.......oo.......',
    '.......oCo......',
    '.......oCo......',
    '.......oCo......',
    '.......oCo......',
    '.......oCo......',
    '.......oCo......',
    '.......oCo......',
    '.......oCo......',
    '.......oCo......',
    '.......oCo......',
    '.....ooCCoo.....',
    '....oCCCCCCo....',
    '.....oooooo.....',
  ],
  16,
);

function buildCoffeeCounter(frame: 0 | 1): PixelMap {
  const steam = frame === 0 ? '....ss..................' : '.....ss.................';
  return padRows(
    [
      steam,
      frame === 0 ? '.....s..................' : '....s...................',
      '....oooooo..ooooooooo.................',
      '...oMMMMMMooKKKKKKKKKo................',
      '...oMGGGGMoKWBBBBBBWKo................',
      '...oMMMMMMoKWWWWWWWWKo................',
      '....oWWWWooKKKKKKKKKo.................',
      '..OOLLLLLLLLLLLLLLLLLLLLLLLLLLOO......',
      '.OLWWWWWWWWWWWWWWWWWWWWWWWWWWWWLO.....',
      '.OWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWO.....',
      '.OSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSO.....',
      '.OSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSO.....',
      '.OSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSO.....',
      '..OOOOOOOOOOOOOOOOOOOOOOOOOOOOOO......',
    ],
    38,
  );
}

export const SPRITE_COFFEE_COUNTER_F0 = buildCoffeeCounter(0);
export const SPRITE_COFFEE_COUNTER_F1 = buildCoffeeCounter(1);

// ---------------------------------------------------------------------------
// 3. Office Chairs (22x28 px) with 3-shade ramp + 1px outline
// ---------------------------------------------------------------------------
export const SPRITE_CHAIR_OCCUPIED: PixelMap = padRows(
  [
    '......oooooooooo......',
    '.....oLLLLLLLLLLo.....',
    '....oLCCCCCCCCCCLo....',
    '....oLCCCCCCCCCCLo....',
    '....oCCCCCCCCCCCCo....',
    '....oCCCCCCCCCCCCo....',
    '....oCSSSSSSSSSSCo....',
    '.....oSSSSSSSSSSo.....',
    '......ooooCCoooo......',
    '..........CC..........',
    '....ooLLLLLLLLLLoo....',
    '...oLCCCCCCCCCCCCLo...',
    '...oCCCCCCCCCCCCCCo...',
    '...oBBBBBBBBBBBBBBo...',
    '....oBBBBBBBBBBBBo....',
    '..........BB..........',
    '..........BB..........',
    '......ooooBBoooo......',
    '.....oBBBBBBBBBBoo....',
    '....oBB...BB...BBo....',
    '....oo....oo....oo....',
  ],
  22,
);

export const SPRITE_CHAIR_EMPTY: PixelMap = padRows(
  [
    '......................',
    '......oooooooooo......',
    '.....oDDDDDDDDDDo.....',
    '....oDDDDDDDDDDDDo....',
    '....oDDDDDDDDDDDDo....',
    '....oDDDDDDDDDDDDo....',
    '.....oDDDDDDDDDDo.....',
    '......ooooDDoOoo......',
    '..........DD..........',
    '.....ooDDDDDDDDoo.....',
    '....oDDDDDDDDDDDDo....',
    '....oBBBBBBBBBBBBo....',
    '.....oBBBBBBBBBBo.....',
    '..........BB..........',
    '......ooooBBoooo......',
    '.....oBBBBBBBBBBoo....',
    '.....oo...oo...oo.....',
  ],
  22,
);

// ---------------------------------------------------------------------------
// 4. Glass Meeting Room (dithered glass walls + conference table + chairs)
// ---------------------------------------------------------------------------
function buildGlassWallSlice(direction: 'right' | 'left'): PixelMap {
  const rows: string[] = [];
  const width = 16;
  const wallHeight = 30;
  const totalRows = wallHeight + 8;
  for (let y = 0; y < totalRows; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const topY = direction === 'right' ? Math.floor(x / 2) : Math.floor((width - 1 - x) / 2);
      const botY = topY + wallHeight;
      if (y < topY || y >= botY) {
        row += '.';
      } else if (y === topY || y === botY - 1 || x === 0 || x === width - 1) {
        row += 'e';
      } else if (y === topY + 1 || y === botY - 2) {
        row += 'E';
      } else {
        row += (x + y) % 2 === 0 ? 'g' : '.';
      }
    }
    rows.push(row);
  }
  return rows;
}

export const SPRITE_GLASS_WALL_RIGHT: PixelMap = buildGlassWallSlice('right');
export const SPRITE_GLASS_WALL_LEFT: PixelMap = buildGlassWallSlice('left');

export const SPRITE_MEETING_TABLE: PixelMap = padRows(
  [
    '......................OOOOOOOOOOOO......................',
    '..................OOOOLLLLLLLLLLLLOOOO..................',
    '..............OOOOLLLLLLLLLLLLLLLLLLLLOOOO..............',
    '..........OOOOLLLLWWWWWWWWWWWWWWWWWWWWLLLLOOOO..........',
    '......OOOOLLLLWWWWWWWWWWWWWWWWWWWWWWWWWWWWLLLLOOOO......',
    '..OOOOLLLLWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWLLLLOOOO..',
    '.OLWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWLO.',
    '.OWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWO.',
    '.OSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWSSSSO.',
    '..OSSSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWSSSSSSO..',
    '....OSSSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWSSSSSSO....',
    '......OSSSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWWWWWSSSSSSO......',
    '........OSSSSSSSSSSWWWWWWWWWWWWWWWWWWWWWWSSSSSSO........',
    '..........OSSSSSSSSSSWWWWWWWWWWWWWWWWWWSSSSSSO..........',
    '............OSSSSSSSSSSWWWWWWWWWWWWWWSSSSSSO............',
    '......ooo.....OSSSSSSSSSSWWWWWWWWWWSSSSSSO.....ooo......',
    '......oCo.......OSSSSSSSSSSWWWWWWSSSSSSO.......oCo......',
    '......oCo.........OSSSSSSSSSSSSSSSSSSO.........oCo......',
    '......oCo...........OSSSSSSSSSSSSSSO...........oCo......',
    '......oCo.............OSSSSSSSSSSO.............oCo......',
    '......ooo...............OOOOooOOOO.............ooo......',
    '............................CC..........................',
    '............................CC..........................',
    '............................oo..........................',
  ],
  56,
);

export const SPRITE_MEETING_CHAIR: PixelMap = padRows(
  [
    '....oooooooo....',
    '...oLCCCCCCLo...',
    '...oCCCCCCCCo...',
    '...oCSSSSSSCo...',
    '.....ooCCoo.....',
    '..ooLCCCCCCLoo..',
    '.oCCCCCCCCCCCCo.',
    '.oBBBBBBBBBBBBo.',
    '.......BB.......',
    '....oooBBooo....',
    '...oBB.BB.BBo...',
    '...oo..oo..oo...',
  ],
  16,
);

// ---------------------------------------------------------------------------
// 5. Plants (Small 18x24 & Tall 24x38) with 3-shade foliage + terracotta pot + 1px outline
// ---------------------------------------------------------------------------
export const SPRITE_PLANT_SMALL: PixelMap = padRows(
  [
    '......oo..oo......',
    '.....oLLooLLo.....',
    '....oLGGooGGLo....',
    '...oLGGGGGGGGLo...',
    '..oGGGGDDGGGGGGoo.',
    '..oGGDDDDDDGGGGGo.',
    '...oDDDDDDDDDDDo..',
    '....ooDDDDDDDoo...',
    '......ooooooo.....',
    '.....oPPPPPPPo....',
    '....oPLLLLLLPPo...',
    '....oPPPPPPPPPo...',
    '....oPpppppppPo...',
    '.....oPPPPPPPo....',
    '.....opppppppo....',
    '......opppppo.....',
    '.......ooooo......',
  ],
  18,
);

export const SPRITE_PLANT_TALL: PixelMap = padRows(
  [
    '........oooooooo........',
    '......ooLLLLLLLLoo......',
    '.....oLLGGGGGGGGLLo.....',
    '....oLGGGGDDDDGGGGLo....',
    '...oLGGGDDDDDDDDGGGLo...',
    '....oGGGDDDDDDDDGGGo....',
    '.....ooGGDDDDDDGGoo.....',
    '....ooLLLLGGGGLLLLoo....',
    '...oLLGGGGDDDDGGGGLLo...',
    '..oGGGGDDDDDDDDDDGGGGo..',
    '..oGGGDDDDDDDDDDDDGGGo..',
    '...ooDDDDDDDDDDDDDDoo...',
    '.....oooDDDDDDDDooo.....',
    '........oooDDooo........',
    '..........oDDo..........',
    '..........oDDo..........',
    '..........oDDo..........',
    '.......oooooooooo.......',
    '......oPLLLLLLLLPo......',
    '.....oPPPPPPPPPPPPo.....',
    '.....oPPppppppppPPo.....',
    '.....oPPPPPPPPPPPPo.....',
    '......oppppppppppo......',
    '......oppppppppppo......',
    '.......oppppppppo.......',
    '........oooooooo........',
  ],
  24,
);

// ---------------------------------------------------------------------------
// 6. High-Resolution 24x36 Character Sprites (all exact 24x36!)
// Tokens:
//   O = skin/head outline, S = skin, s = skin shadow, k = eye/pupil
//   o = shirt outline, L = shirt light, A = shirt base, d = shirt shadow
//   q = pants outline, B = agentBodyBase (#3A4152), b = pants shadow
// ---------------------------------------------------------------------------
export const SPRITE_CHAR_IDLE: PixelMap = padRows(
  [
    '........................',
    '........OOOOOOOO........',
    '.......OSSSSSSSSO.......',
    '......OSSSSSSSSSSO......',
    '......OSSkSSSSkSSO......',
    '......OSSSSSSSSSSO......',
    '......OssssssssssO......',
    '.......OssssssssO.......',
    '........OOssssOO........',
    '.........OssssO.........',
    '......oooLLLLLLooo......',
    '.....oLLLLLLLLLLLLo.....',
    '....oLAAAAAAAAAAAAAo....',
    '....oLAAdAAAAAAdAAAo....',
    '...oLAA.AAAAAAAA.AAdo...',
    '...oAAd.AAAAAAAA.ddAo...',
    '...oSSo.AAAAAAAA.oSSo...',
    '...oSSo.dddddddd.oSSo...',
    '....oo..qBBBBBBq..oo....',
    '.......qBBBBBBBBq.......',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qBBBqqqqBBBqq.....',
    '......qbbbq..qbbbq......',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);

// Task assigned: head tilted slightly up looking at incoming card
export const SPRITE_CHAR_LOOK_UP: PixelMap = padRows(
  [
    '........OOOOOOOO........',
    '.......OSSSSSSSSO.......',
    '......OSSSSSSSSSSO......',
    '......OSSkSSSSkSSO......',
    '......OSSSSSSSSSSO......',
    '......OSSSSSSSSSSO......',
    '.......OssssssssO.......',
    '........OOssssOO........',
    '.........OssssO.........',
    '......oooLLLLLLooo......',
    '.....oLLLLLLLLLLLLo.....',
    '....oLAAAAAAAAAAAAAo....',
    '....oLAAdAAAAAAdAAAo....',
    '...oLAA.AAAAAAAA.AAdo...',
    '...oAAd.AAAAAAAA.ddAo...',
    '...oSSo.AAAAAAAA.oSSo...',
    '...oSSo.dddddddd.oSSo...',
    '....oo..qBBBBBBq..oo....',
    '.......qBBBBBBBBq.......',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qBBBqqqqBBBqq.....',
    '......qbbbq..qbbbq......',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);

// Thinking: 2-frame slight head-tilt loop
export const SPRITE_CHAR_THINK_0: PixelMap = SPRITE_CHAR_IDLE;
export const SPRITE_CHAR_THINK_1: PixelMap = padRows(
  [
    '........................',
    '.........OOOOOOOO.......',
    '........OSSSSSSSSO......',
    '.......OSSSSSSSSSSO.....',
    '.......OSSkSSSSkSSO.....',
    '.......OSSSSSSSSSSO.....',
    '.......OssssssssssO.....',
    '........OssssssssO......',
    '........OOssssOO........',
    '.........OssssO.........',
    '......oooLLLLLLooo......',
    '.....oLLLLLLLLLLLLo.....',
    '....oLAAAAAAAAAAAAAo....',
    '....oLAAdAAAAAAdAAAo....',
    '...oLAA.AAAAAAAA.AAdo...',
    '...oAAd.AAAAAAAA.ddAo...',
    '...oSSo.AAAAoSSo.oSSo...',
    '...oSSo.ddddoSSo.oSSo...',
    '....oo..qBBBBBBq..oo....',
    '.......qBBBBBBBBq.......',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qBBBqqqqBBBqq.....',
    '......qbbbq..qbbbq......',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);
export const CHAR_THINK_FRAMES: readonly PixelMap[] = [SPRITE_CHAR_THINK_0, SPRITE_CHAR_THINK_1];

// Working: 2-frame typing arms + subtle head bob
export const SPRITE_CHAR_WORK_0: PixelMap = padRows(
  [
    '........................',
    '........OOOOOOOO........',
    '.......OSSSSSSSSO.......',
    '......OSSSSSSSSSSO......',
    '......OSSkSSSSkSSO......',
    '......OSSSSSSSSSSO......',
    '......OssssssssssO......',
    '.......OssssssssO.......',
    '........OOssssOO........',
    '.........OssssO.........',
    '......oooLLLLLLooo......',
    '.....oLLLLLLLLLLLLo.....',
    '....oLAAAAAAAAAAAAAo....',
    '...oLAAdAAAAAAAAdAAAo...',
    '..oLAA..AAAAAAAA..AAdo..',
    '..oSSo..AAAAAAAA..ooSSo.',
    '...oo...dddddddd....oo..',
    '........qBBBBBBq........',
    '.......qBBBBBBBBq.......',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qBBBqqqqBBBqq.....',
    '......qbbbq..qbbbq......',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);

export const SPRITE_CHAR_WORK_1: PixelMap = padRows(
  [
    '........OOOOOOOO........',
    '.......OSSSSSSSSO.......',
    '......OSSSSSSSSSSO......',
    '......OSSkSSSSkSSO......',
    '......OSSSSSSSSSSO......',
    '......OssssssssssO......',
    '.......OssssssssO.......',
    '........OOssssOO........',
    '.........OssssO.........',
    '......oooLLLLLLooo......',
    '.....oLLLLLLLLLLLLo.....',
    '....oLAAAAAAAAAAAAAo....',
    '...oLAAdAAAAAAAAdAAAo...',
    '..oSSo..AAAAAAAA..AAdo..',
    '...oo...AAAAAAAA..oSSo..',
    '........dddddddd...oo...',
    '........qBBBBBBq........',
    '.......qBBBBBBBBq.......',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qBBBqqqqBBBqq.....',
    '......qbbbq..qbbbq......',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);
export const CHAR_WORK_FRAMES: readonly PixelMap[] = [SPRITE_CHAR_WORK_0, SPRITE_CHAR_WORK_1];

// Awaiting approval: standing, one hand raised
export const SPRITE_CHAR_RAISE_HAND: PixelMap = padRows(
  [
    '..OO....................',
    '.OSSO................... ',
    '.OSSo................... ',
    '.oAAo...OOOOOOOO........',
    '.oAAo..OSSSSSSSSO.......',
    '..oAo.OSSSSSSSSSSO......',
    '..oAo.OSSkSSSSkSSO......',
    '..oAo.OSSSSSSSSSSO......',
    '...oAoOssssssssssO......',
    '...oAAdOssssssssO.......',
    '....oAAdOOssssOO........',
    '.....oLLLLLLLLLooo......',
    '.....oLAAAAAAAAAAALo....',
    '......oAAAAAAAAAAAdAo...',
    '......oAAAAAAAAAAA.AAo..',
    '......oAAAAAAAAAAd.SSo..',
    '......oAdddddddddA..oo..',
    '.......qBBBBBBBBq.......',
    '.......qBBBBBBBBq.......',
    '.......qBBBBBBBBq.......',
    '.......qBBBqqBBBq.......',
    '.......qBBBq.qBBq.......',
    '.......qBBBq.qBBq.......',
    '.......qBBBq.qBBq.......',
    '.......qbbbq.qbbq.......',
    '.......qqqqq.qqqq.......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ].map((r) => r.trimEnd()),
  24,
);

// Task completed: 2-frame stretch (arms raised)
export const SPRITE_CHAR_STRETCH_0: PixelMap = padRows(
  [
    '..OO................OO..',
    '.OSSO..............OSSO.',
    '.oAAo...OOOOOOOO...oAAo.',
    '..oAo..OSSSSSSSSO..oAo..',
    '..oAAoOSSSSSSSSSSOoAAo..',
    '...oAAOSSkSSSSkSSOAAo...',
    '...oAAOSSSSSSSSSSOAAo...',
    '....oAOssssssssssOAo....',
    '.....oLLssssssssLLo.....',
    '......oLLLLLLLLLLo......',
    '......oAAAAAAAAAAo......',
    '......oAddddddddAo......',
    '.......qBBBBBBBBq.......',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qBBBqqqqBBBqq.....',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);

export const SPRITE_CHAR_STRETCH_1: PixelMap = padRows(
  [
    '...OO..............OO...',
    '..OSSO............OSSO..',
    '..oAAo..OOOOOOOO..oAAo..',
    '...oAo.OSSSSSSSSO.oAo...',
    '...oAAoOSSSSSSSSOoAAo...',
    '....oAOSSkSSSSkSSOAo....',
    '....oAOSSSSSSSSSSOAo....',
    '.....oOssssssssssOo.....',
    '......oLLLLLLLLLLo......',
    '......oAAAAAAAAAAo......',
    '......oAddddddddAo......',
    '.......qBBBBBBBBq.......',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qBBBqqqqBBBqq.....',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);
export const CHAR_STRETCH_FRAMES: readonly PixelMap[] = [
  SPRITE_CHAR_STRETCH_0,
  SPRITE_CHAR_STRETCH_1,
];

// Approval rejected: droop head down
export const SPRITE_CHAR_DROOP: PixelMap = padRows(
  [
    '........................',
    '........................',
    '........................',
    '........OOOOOOOO........',
    '.......OssssssssO.......',
    '......OssssssssssO......',
    '......OssssssssssO......',
    '......OsskksskkssO......',
    '.......OssssssssO.......',
    '......oooLLLLLLooo......',
    '.....oLLLLLLLLLLLLo.....',
    '....oLAAAAAAAAAAAAAo....',
    '....oLAAdAAAAAAdAAAo....',
    '...oLAA.AAAAAAAA.AAdo...',
    '...oSSo.dddddddd.oSSo...',
    '....oo..qBBBBBBq..oo....',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);

// Error: 2-frame scratch-head loop
export const SPRITE_CHAR_SCRATCH_0: PixelMap = padRows(
  [
    '........................',
    '........OOOOOOOO..OO....',
    '.......OSSSSSSSSOOSSO...',
    '......OSSSSSSSSSSOAAo...',
    '......OSSkSSSSkSSOAo....',
    '......OSSSSSSSSSSOAo....',
    '......OssssssssssOAo....',
    '.......OssssssssOAo.....',
    '........OOssssOOAAo.....',
    '......oooLLLLLLAAo......',
    '.....oLLLLLLLLLLLo......',
    '....oLAAAAAAAAAAAo......',
    '...oLAAdAAAAAAAAAo......',
    '...oSSo.ddddddddo.......',
    '....oo..qBBBBBBq........',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);

export const SPRITE_CHAR_SCRATCH_1: PixelMap = padRows(
  [
    '.................OO.....',
    '........OOOOOOOOOSSO....',
    '.......OSSSSSSSSOAAo....',
    '......OSSSSSSSSSSOAo....',
    '......OSSkSSSSkSSOAo....',
    '......OSSSSSSSSSSOAo....',
    '......OssssssssssOAo....',
    '.......OssssssssOAAo....',
    '........OOssssOOAAo.....',
    '......oooLLLLLLAAo......',
    '.....oLLLLLLLLLLLo......',
    '....oLAAAAAAAAAAAo......',
    '...oLAAdAAAAAAAAAo......',
    '...oSSo.ddddddddo.......',
    '....oo..qBBBBBBq........',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);
export const CHAR_SCRATCH_FRAMES: readonly PixelMap[] = [
  SPRITE_CHAR_SCRATCH_0,
  SPRITE_CHAR_SCRATCH_1,
];

// Idle >60s: head-on-desk sleep pose
export const SPRITE_CHAR_SLEEP: PixelMap = padRows(
  [
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '......oooLLLLLLooo......',
    '.....oLLLLAAAAAAAAo.....',
    '....oLAAOOOOOOOOAAdo....',
    '...oLAAOSSSSSSSSOAAdo...',
    '...oAAOSSSSSSSSSSOAAo...',
    '...oAAOssssssssssOAAo...',
    '....ooOsskksskkssOoo....',
    '.......OssssssssO.......',
    '........OOOOOOOO........',
    '.......qBBBBBBBBq.......',
    '......qBBBBqqBBBBq......',
    '......qbbbq..qbbbq......',
    '......qqqqq..qqqqq......',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  24,
);

// 4-frame Front Walk Cycle (24x36)
function buildWalkFrame(view: 'front' | 'back', phase: 0 | 1 | 2 | 3): PixelMap {
  const bob = phase === 1 || phase === 3 ? 0 : 1;
  const eyeRow = view === 'front' ? '......OSSkSSSSkSSO......' : '......OssssssssssO......';
  const armRows =
    phase === 0
      ? ['..oLAA..AAAAAAAA..AAdo..', '..oSSo..AAAAAAAA..oSSo..']
      : phase === 2
        ? ['..oAAd..AAAAAAAA..AAdo..', '..oSSo..AAAAAAAA..oSSo..']
        : ['...oLA..AAAAAAAA..AAo...', '...oSSo.AAAAAAAA.oSSo...'];
  const legRows =
    phase === 0
      ? [
          '......qBBBBqqBBBBq......',
          '.....qBBBq....qBBBq.....',
          '....qbbbq......qbbbq....',
          '....qqqqq......qqqqq....',
        ]
      : phase === 2
        ? [
            '......qBBBBqqBBBBq......',
            '......qBBBq..qBBBq......',
            '.......qbbbqqbbbq.......',
            '......qbbbq..qbbbq......',
          ]
        : [
            '.......qBBBBBBBBq.......',
            '.......qBBBqqBBBq.......',
            '.......qbbbqqbbbq.......',
            '.......qqqq..qqqq.......',
          ];

  const rows: string[] = [];
  if (bob === 1) rows.push('........................');
  rows.push(
    '........OOOOOOOO........',
    '.......OSSSSSSSSO.......',
    '......OSSSSSSSSSSO......',
    eyeRow,
    '......OSSSSSSSSSSO......',
    '......OssssssssssO......',
    '.......OssssssssO.......',
    '........OOssssOO........',
    '.........OssssO.........',
    '......oooLLLLLLooo......',
    '.....oLLLLLLLLLLLLo.....',
    '....oLAAAAAAAAAAAAAo....',
    ...armRows,
    '........dddddddd........',
    '.......qBBBBBBBBq.......',
    '.......qBBBBBBBBq.......',
    ...legRows,
  );
  while (rows.length < 36) rows.push('........................');
  return padRows(rows, 24);
}

export const CHAR_WALK_FRONT_FRAMES: readonly PixelMap[] = [
  buildWalkFrame('front', 0),
  buildWalkFrame('front', 1),
  buildWalkFrame('front', 2),
  buildWalkFrame('front', 3),
];

export const CHAR_WALK_BACK_FRAMES: readonly PixelMap[] = [
  buildWalkFrame('back', 0),
  buildWalkFrame('back', 1),
  buildWalkFrame('back', 2),
  buildWalkFrame('back', 3),
];

// Hair Overlays (24x16) with 3-shade ramp: o = outline, L = light, H = base, h = shadow
export const SPRITE_HAIR_FRONT_0: PixelMap = padRows(
  [
    '.......oooooooooo.......',
    '......oLLLLHHHHHHo......',
    '.....oLLHHHHHHHHHHo.....',
    '.....oHHo......oHHo.....',
    '.....oHo........oHo.....',
    '........................',
  ],
  24,
);

export const SPRITE_HAIR_FRONT_1: PixelMap = padRows(
  [
    '......oooooooooooo......',
    '.....oLLLLHHHHHHHHo.....',
    '....oLLHHHHHHHHHHHHo....',
    '....oHHHo......oHHHo....',
    '....oHHo........oHHo....',
    '....oHo..........oHo....',
  ],
  24,
);

export const SPRITE_HAIR_FRONT_2: PixelMap = padRows(
  [
    '........oooooooo........',
    '......ooLLLHHHHHoo......',
    '.....oLLHHHHHHHHHHo.....',
    '.....oHHHo....oHHHo.....',
    '......oHo......oHo......',
    '........................',
  ],
  24,
);

export const SPRITE_HAIR_BACK_0: PixelMap = padRows(
  [
    '.......oooooooooo.......',
    '......oLLLLHHHHHHo......',
    '.....oLLHHHHHHHHHHo.....',
    '.....oHHHHHHHHHHHHo.....',
    '.....oHHHHHHHHHHHHo.....',
    '.....ohhhhhhhhhhhho.....',
    '......oooooooooooo......',
  ],
  24,
);

export const SPRITE_HAIR_BACK_1: PixelMap = padRows(
  [
    '......oooooooooooo......',
    '.....oLLLLHHHHHHHHo.....',
    '....oLLHHHHHHHHHHHHo....',
    '....oHHHHHHHHHHHHHHo....',
    '....oHHHHHHHHHHHHHHo....',
    '....ohhhhhhhhhhhhhho....',
    '.....oooooooooooooo.....',
  ],
  24,
);

export const SPRITE_HAIR_BACK_2: PixelMap = padRows(
  [
    '........oooooooo........',
    '......ooLLLHHHHHoo......',
    '.....oLLHHHHHHHHHHo.....',
    '.....oHHHHHHHHHHHHo.....',
    '.....ohhhhhhhhhhhho.....',
    '......oooooooooooo......',
  ],
  24,
);

export const HAIR_FRONT_VARIANTS = [
  SPRITE_HAIR_FRONT_0,
  SPRITE_HAIR_FRONT_1,
  SPRITE_HAIR_FRONT_2,
] as const;

export const HAIR_BACK_VARIANTS = [
  SPRITE_HAIR_BACK_0,
  SPRITE_HAIR_BACK_1,
  SPRITE_HAIR_BACK_2,
] as const;

// ---------------------------------------------------------------------------
// 7. Event & Status Pixel Icons / Effects (all pixel maps!)
// ---------------------------------------------------------------------------
export const SPRITE_ENVELOPE: PixelMap = padRows(
  [
    'oooooooooooooo',
    'oWWWWWWWWWWWWo',
    'oWoWWWWWWWWoWo',
    'oWWooWWWWooWWo',
    'oWWWWooooWWWWo',
    'oWWoWWWWWWoWWo',
    'oWoWWWWWWWWoWo',
    'oWWWWWWWWWWWWo',
    'oooooooooooooo',
  ],
  14,
);

export const SPRITE_DOCUMENT: PixelMap = padRows(
  [
    '.ooooooooo..',
    '.oWWWWWWWoo.',
    '.oWBBBBBWOWo',
    '.oWWWWWWoooo',
    '.oWBBBBBBWWo',
    '.oWWWWWWWWWo',
    '.oWBBBBBBWWo',
    '.oWWWWWWWWWo',
    '.oWCCCCWWWWo',
    '.oWWWWWWWWWo',
    '.ooooooooooo',
  ],
  12,
);

export const SPRITE_POP_BANG: PixelMap = padRows(
  [
    '..ooooooo..',
    '.oYYYYYYYo.',
    'oYYYBBBYYYo',
    'oYYYBBBYYYo',
    'oYYYBBBYYYo',
    'oYYYYBYYYYo',
    'oYYYYYYYYYo',
    'oYYYBBBYYYo',
    'oYYYYYYYYYo',
    '.oYYYYYYYo.',
    '..oooYooo..',
    '....oYo....',
    '.....o.....',
  ],
  11,
);

function buildThinkBubble(dots: 1 | 2 | 3): PixelMap {
  const dotRow =
    dots === 1
      ? 'oWWWBBWWWWWWWWWWWo'
      : dots === 2
        ? 'oWWWBBWWWBBWWWWWWo'
        : 'oWWWBBWWWBBWWWBBWo';
  return padRows(
    [
      '..oooooooooooooo..',
      '.oWWWWWWWWWWWWWWo.',
      'oWWWWWWWWWWWWWWWWo',
      dotRow,
      dotRow,
      'oWWWWWWWWWWWWWWWWo',
      '.oWWWWWWWWWWWWWWo.',
      '..oooooooooooooo..',
      '.....oWWo.........',
      '......oo..........',
      '...oWo............',
      '....o.............',
    ],
    18,
  );
}

export const ICON_THINK_FRAMES: readonly PixelMap[] = [
  buildThinkBubble(1),
  buildThinkBubble(2),
  buildThinkBubble(3),
];

export const ICON_APPROVAL_CARD: PixelMap = padRows(
  [
    '..ooooooooooo..',
    '.oAAAAAAAAAAAo.',
    'oAAAYYYYYYYAAAo',
    'oAAAYWWWWWYYAAo',
    'oAAAYWBBBWYYAAo',
    'oAAAYWBBBWYYAAo',
    'oAAAYWBBBWYYAAo',
    'oAAAYYYYYYYYAAo',
    'oAAAYWWBWWYYAAo',
    'oAAAYYYYYYYYAAo',
    '.oAAAAAAAAAAAo.',
    '..ooooAAAoooo..',
    '.....oAAAo.....',
    '......ooo......',
  ],
  15,
);

function buildSpeechBubble(frame: 0 | 1): PixelMap {
  const line1 = frame === 0 ? 'oWWCCCCCCCCCCWWo' : 'oWWCCCCCCCCWWWWo';
  const line2 = frame === 0 ? 'oWWCCCCCCWWWWWWo' : 'oWWCCCCCCCCCCWWo';
  return padRows(
    [
      '..oooooooooooo..',
      '.oWWWWWWWWWWWWo.',
      'oWWWWWWWWWWWWWWo',
      line1,
      'oWWWWWWWWWWWWWWo',
      line2,
      '.oWWWWWWWWWWWWo.',
      '..ooooWWWWoooo..',
      '.....oWWo.......',
      '......oo........',
    ],
    16,
  );
}

export const ICON_SPEECH_BUBBLE_FRAMES: readonly PixelMap[] = [
  buildSpeechBubble(0),
  buildSpeechBubble(1),
];

export const ICON_CHECK_BURST_0: PixelMap = padRows(
  [
    '..Y............Y..',
    '........oo........',
    '.......oGGo.......',
    '..oo..oGGGo.......',
    '.oGGo.oGGo...Y....',
    '..oGGoGGGo........',
    '...oGGGGGo........',
    '....oGGGo...Y.....',
    '.....ooo..........',
    '..Y...............',
  ],
  18,
);

export const ICON_CHECK_BURST_1: PixelMap = padRows(
  [
    'Y................Y',
    '..Y.....oo.....Y..',
    '.......oGGo.......',
    '..oo..oGGGo.......',
    '.oGGo.oGGo........',
    '..oGGoGGGo...Y....',
    '...oGGGGGo........',
    '....oGGGo.........',
    '..Y..ooo....Y.....',
    '..................',
  ],
  18,
);

export const ICON_CHECK_BURST_FRAMES: readonly PixelMap[] = [
  ICON_CHECK_BURST_0,
  ICON_CHECK_BURST_1,
];

export const ICON_REJECT_X: PixelMap = padRows(
  [
    '.ooo......ooo.',
    'oRRRo....oRRRo',
    '.oRRRo..oRRRo.',
    '..oRRRoRRRo...',
    '...oRRRRRo....',
    '...oRRRRRo....',
    '..oRRRoRRRo...',
    '.oRRRo..oRRRo.',
    'oRRRo....oRRRo',
    '.ooo......ooo.',
  ],
  14,
);

export const ICON_SMOKE_0: PixelMap = padRows(
  [
    '....oooo........',
    '...oGGGGoo......',
    '..oGGGGGGGo.....',
    '...ooGGGoo......',
    '......oooo......',
    '.....oGGGGo.....',
    '......oooo......',
    '................',
  ],
  16,
);

export const ICON_SMOKE_1: PixelMap = padRows(
  [
    '......oooo......',
    '.....oGGGGoo....',
    '....oGGGGGGGo...',
    '.....ooGGGoo....',
    '...oooo.........',
    '..oGGGGo........',
    '...oooo.........',
    '................',
  ],
  16,
);

export const ICON_SMOKE_FRAMES: readonly PixelMap[] = [ICON_SMOKE_0, ICON_SMOKE_1];

export const ICON_LOW_BATTERY: PixelMap = padRows(
  [
    '.ooooooooooo..',
    'oWWWWWWWWWWWoo',
    'oWCCWWWWWWWWWo',
    'oWCCWWWWWWWWWo',
    'oWCCWWWWWWWWWo',
    'oWWWWWWWWWWWoo',
    '.ooooooooooo..',
  ],
  14,
);

export const SPRITE_ICON_IDLE_ZZZ: PixelMap = padRows(
  [
    '........ZZZZZ..',
    '..........ZZ...',
    '.........ZZ....',
    '..ZZZZ..ZZZZZ..',
    '....ZZ.........',
    '...ZZ..........',
    '..ZZZZ..ZZZ....',
    '.........Z.....',
    '........ZZZ....',
  ],
  15,
);

export const MONITOR_CODE_FRAMES: readonly PixelMap[] = [
  padRows(
    [
      'CCCCC..CC',
      'CCC.CCCCC',
      'CCCCCCC..',
      'CC.CCCCCC',
    ],
    9,
  ),
  padRows(
    [
      'CCC.CCCCC',
      'CCCCCCC..',
      'CC.CCCCCC',
      'CCCCC..CC',
    ],
    9,
  ),
];

export const SPRITE_LOUNGE_SOFA = padRows(
  [
    '....oooooooooooooooooooooooooooo....',
    '..ooLLLLLLLLLLLLLLLLLLLLLLLLLLLLoo..',
    '.oLLCCCCCCCCCCCCCCCCCCCCCCCCCCCCLLo.',
    '.oLCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCLo.',
    'ooLCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCLoo',
    'oWCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCWo',
    'oWCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCWo',
    'oWLSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSLWo',
    'oWSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSWo',
    'ooWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWoo',
    '.oOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOo.',
    '.oOOo..........................oOOo.',
    '..oo............................oo..',
  ],
  36,
);

export const SPRITE_LOUNGE_TABLE = padRows(
  [
    '.......oooooooooo.......',
    '.....ooLLLLLLLLLLoo.....',
    '...ooLLLLWWWWWWLLLLoo...',
    '..oLLLWWWWMooMWWWWLLLo..',
    '..oSSSWWWWooooWWWWSSSo..',
    '...ooSSSSSSSSSSSSSSoo...',
    '.....ooOOOOOOOOOOoo.....',
    '......oOOo....oOOo......',
    '......oOOo....oOOo......',
    '.......oo......oo.......',
  ],
  24,
);

export const SPRITE_APPROVAL_PODIUM = padRows(
  [
    '.......oooooooo.......',
    '.....ooAAAAAAAAoo.....',
    '....oAAYYYYYYYYAAo....',
    '....oAYYYYYYYYYYAo....',
    '...ooSSSSSSSSSSSSoo...',
    '..oLLLLLLLLLLLLLLLLo..',
    '..oWWWWWWWWWWWWWWWWo..',
    '..oWWWWWWWWWWWWWWWWo..',
    '..oSSWWWWWWWWWWWWSSo..',
    '...oSSWWWWWWWWWWSSo...',
    '...oSSSWWWWWWWWSSSo...',
    '...oOOOOOOOOOOOOOOo...',
    '....oo..........oo....',
  ],
  22,
);

// ---------------------------------------------------------------------------
// Pixel Blitter & Grounding Shadows (strictly integer coordinates)
// ---------------------------------------------------------------------------
interface CompiledSpan {
  row: number;
  col: number;
  len: number;
  ch: string;
}

interface CompiledSpriteData {
  normal: CompiledSpan[];
  flipped: CompiledSpan[];
}

const compiledSpriteCache = new WeakMap<PixelMap, CompiledSpriteData>();

function compileSprite(map: PixelMap): CompiledSpriteData {
  const cached = compiledSpriteCache.get(map);
  if (cached) return cached;

  const normal: CompiledSpan[] = [];
  const flipped: CompiledSpan[] = [];
  for (let row = 0; row < map.length; row++) {
    const line = map[row];
    const width = line.length;
    let col = 0;
    while (col < width) {
      const ch = line[col];
      if (ch === '.' || ch === ' ') {
        col++;
        continue;
      }
      let run = 1;
      while (col + run < width && line[col + run] === ch) run++;
      normal.push({ row, col, len: run, ch });
      flipped.push({ row, col: width - col - run, len: run, ch });
      col += run;
    }
  }
  const compiled = { normal, flipped };
  compiledSpriteCache.set(map, compiled);
  return compiled;
}

export function drawSprite(
  ctx: CanvasRenderingContext2D,
  map: PixelMap,
  colorTable: Record<string, string>,
  x: number,
  y: number,
  opts?: { alpha?: number; flipX?: boolean },
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const alpha = opts?.alpha ?? 1;
  const flipX = opts?.flipX ?? false;

  const prevAlpha = ctx.globalAlpha;
  if (alpha !== 1) ctx.globalAlpha = prevAlpha * alpha;

  const compiled = compileSprite(map);
  const spans = flipX ? compiled.flipped : compiled.normal;
  let lastColor = '';

  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    const color = colorTable[s.ch];
    if (!color) continue;
    if (color !== lastColor) {
      ctx.fillStyle = color;
      lastColor = color;
    }
    ctx.fillRect(ix + s.col, iy + s.row, s.len, 1);
  }

  if (alpha !== 1) ctx.globalAlpha = prevAlpha;
}

export function drawPixelEllipseShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha = 0.16,
): void {
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = prevAlpha * alpha;
  ctx.fillStyle = PALETTE.monitorBody;

  for (let dy = -ry; dy <= ry; dy++) {
    const ny = dy / ry;
    const span = Math.floor(rx * Math.sqrt(Math.max(0, 1 - ny * ny)));
    if (span > 0) {
      ctx.fillRect(icx - span, icy + dy, span * 2, 1);
    }
  }

  ctx.globalAlpha = prevAlpha;
}
