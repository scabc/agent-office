export interface TileCoord {
  u: number;
  v: number;
}

export function tileKey(u: number, v: number): string {
  return `${u},${v}`;
}

function manhattan(a: TileCoord, b: TileCoord): number {
  return Math.abs(a.u - b.u) + Math.abs(a.v - b.v);
}

function inBounds(u: number, v: number, gridW: number, gridD: number): boolean {
  return u >= 0 && u < gridW && v >= 0 && v < gridD;
}

const DIRS: readonly TileCoord[] = [
  { u: 1, v: 0 },
  { u: -1, v: 0 },
  { u: 0, v: 1 },
  { u: 0, v: -1 },
];

export function findTilePath(
  start: TileCoord,
  goal: TileCoord,
  gridW: number,
  gridD: number,
  obstacles: Set<string>,
): TileCoord[] {
  const s = { u: Math.round(start.u), v: Math.round(start.v) };
  let g = { u: Math.round(goal.u), v: Math.round(goal.v) };

  if (s.u === g.u && s.v === g.v) return [];

  // If requested goal tile is blocked, pick nearest walkable neighbor
  const goalKey = tileKey(g.u, g.v);
  if (obstacles.has(goalKey)) {
    let bestNeighbor: TileCoord | null = null;
    let bestDist = Infinity;
    for (const d of DIRS) {
      const nu = g.u + d.u;
      const nv = g.v + d.v;
      if (inBounds(nu, nv, gridW, gridD) && !obstacles.has(tileKey(nu, nv))) {
        const dist = manhattan(s, { u: nu, v: nv });
        if (dist < bestDist) {
          bestDist = dist;
          bestNeighbor = { u: nu, v: nv };
        }
      }
    }
    if (bestNeighbor) g = bestNeighbor;
  }

  const startKey = tileKey(s.u, s.v);
  const targetKey = tileKey(g.u, g.v);
  if (startKey === targetKey) return [];

  const open: Array<{ u: number; v: number; f: number; gScore: number }> = [
    { u: s.u, v: s.v, f: manhattan(s, g), gScore: 0 },
  ];
  const gScores = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, TileCoord>();
  const closed = new Set<string>();

  while (open.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const current = open.splice(bestIdx, 1)[0];
    const cKey = tileKey(current.u, current.v);

    if (cKey === targetKey) {
      const path: TileCoord[] = [];
      let curKey = targetKey;
      let curNode: TileCoord = g;
      while (curKey !== startKey) {
        path.unshift(curNode);
        const prev = cameFrom.get(curKey);
        if (!prev) break;
        curNode = prev;
        curKey = tileKey(prev.u, prev.v);
      }
      return path;
    }

    closed.add(cKey);

    for (const dir of DIRS) {
      const nu = current.u + dir.u;
      const nv = current.v + dir.v;
      if (!inBounds(nu, nv, gridW, gridD)) continue;
      const nKey = tileKey(nu, nv);
      if (closed.has(nKey)) continue;
      if (nKey !== targetKey && obstacles.has(nKey)) continue;

      const tentativeG = current.gScore + 1;
      const prevG = gScores.get(nKey);
      if (prevG === undefined || tentativeG < prevG) {
        cameFrom.set(nKey, { u: current.u, v: current.v });
        gScores.set(nKey, tentativeG);
        const f = tentativeG + manhattan({ u: nu, v: nv }, g);
        const existing = open.find((item) => item.u === nu && item.v === nv);
        if (existing) {
          existing.gScore = tentativeG;
          existing.f = f;
        } else {
          open.push({ u: nu, v: nv, f, gScore: tentativeG });
        }
      }
    }
  }

  // Fallback so agent never freezes if path is somehow enclosed
  return [g];
}

export function getWalkFacing(
  from: TileCoord,
  to: TileCoord,
): { facing: 'front' | 'back'; flipX: boolean } {
  const du = to.u - from.u;
  const dv = to.v - from.v;
  if (Math.abs(du) >= Math.abs(dv)) {
    if (du >= 0) return { facing: 'front', flipX: false };
    return { facing: 'back', flipX: true };
  }
  if (dv >= 0) return { facing: 'front', flipX: true };
  return { facing: 'back', flipX: false };
}
