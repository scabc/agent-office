import type { AgentPublic, Department, Room } from '@shared/types';
import { tileKey, type TileCoord } from './pathfinding';
import { resolveDepartmentAccent } from './sprites';

export const TILE_W = 32;
export const TILE_H = 16;
export const HALF_W = TILE_W / 2;
export const HALF_H = TILE_H / 2;

export interface IsoPoint {
  x: number;
  y: number;
}

export type DeptKind = 'design' | 'engineering' | 'operations' | 'other';

export function getDeptKind(dept: Pick<Department, 'id' | 'name'>): DeptKind {
  if (dept.id === 'dept-design' || dept.name.includes('设计')) return 'design';
  if (dept.id === 'dept-eng' || dept.name.includes('工程')) return 'engineering';
  if (dept.id === 'dept-ops' || dept.name.includes('运营')) return 'operations';
  return 'other';
}

export function gridToIso(u: number, v: number, originX: number, originY: number): IsoPoint {
  return {
    x: Math.round(originX + (u - v) * HALF_W),
    y: Math.round(originY + (u + v) * HALF_H),
  };
}

export interface ZoneLayout {
  dept: Department;
  kind: DeptKind;
  accent: string;
  u: number;
  v: number;
  w: number;
  d: number;
  agentCount: number;
  labelAnchor: IsoPoint;
}

export interface DeskLayout {
  agent: AgentPublic;
  deptKind: DeptKind;
  deptAccent: string;
  u: number;
  v: number;
  standTile: TileCoord;
  handoffTile: TileCoord;
  depth: number;
  deskPos: IsoPoint;
  chairPos: IsoPoint;
  emptyChairPos: IsoPoint;
  agentPos: IsoPoint;
  iconPos: IsoPoint;
  monitorAnchor: IsoPoint;
  quotaBarAnchor: IsoPoint;
  nameplateAnchor: IsoPoint;
  hitBox: { x: number; y: number; w: number; h: number };
}

export interface PropLayout {
  kind: 'plant_small' | 'plant_tall' | 'bookshelf' | 'floor_lamp' | 'coffee_counter' | 'server_rack';
  u: number;
  v: number;
  depth: number;
  pos: IsoPoint;
  shadowCenter: IsoPoint;
  shadowRx: number;
  shadowRy: number;
}

export interface WallDecorLayout {
  kind: 'window' | 'whiteboard' | 'clock' | 'poster_a' | 'poster_b' | 'calendar';
  pos: IsoPoint;
}

export interface DoorLayout {
  u: number;
  v: number;
  entryTile: TileCoord;
  pos: IsoPoint;
}

export interface MeetingSeat {
  tile: TileCoord;
  chairPos: IsoPoint;
  agentPos: IsoPoint;
  iconPos: IsoPoint;
  depth: number;
}

export interface MeetingRoomLayout {
  room: Room | undefined;
  inUse: boolean;
  u: number;
  v: number;
  w: number;
  d: number;
  doorGapV: number;
  entryTile: TileCoord;
  rugMinU: number;
  rugMaxU: number;
  rugMinV: number;
  rugMaxV: number;
  tablePos: IsoPoint;
  tableShadowCenter: IsoPoint;
  seats: MeetingSeat[];
  labelAnchor: IsoPoint;
  hitBox: { x: number; y: number; w: number; h: number };
}

export interface AreaSlot {
  tile: TileCoord;
  agentPos: IsoPoint;
  iconPos: IsoPoint;
  nameplateAnchor: IsoPoint;
  depth: number;
}

export interface LoungeLayout {
  u: number;
  v: number;
  w: number;
  d: number;
  labelAnchor: IsoPoint;
  sofaPos: IsoPoint;
  sofaShadowCenter: IsoPoint;
  tablePos: IsoPoint;
  tableShadowCenter: IsoPoint;
  slots: AreaSlot[];
}

export interface ApprovalCornerLayout {
  u: number;
  v: number;
  w: number;
  d: number;
  labelAnchor: IsoPoint;
  podiumPos: IsoPoint;
  podiumShadowCenter: IsoPoint;
  slots: AreaSlot[];
}

export interface OfficeLayout {
  gridW: number;
  gridD: number;
  originX: number;
  originY: number;
  logicalWidth: number;
  logicalHeight: number;
  zones: ZoneLayout[];
  desks: DeskLayout[];
  props: PropLayout[];
  wallDecors: WallDecorLayout[];
  daylightTiles: Set<string>;
  lampGlowTiles: Set<string>;
  door: DoorLayout;
  meetingRoom: MeetingRoomLayout;
  lounge: LoungeLayout;
  approvalCorner: ApprovalCornerLayout;
  obstacles: Set<string>;
}

export function computeOfficeLayout(
  departments: Department[],
  agents: AgentPublic[],
  meetingRoom?: Room,
): OfficeLayout {
  const zonesRaw: Array<{
    dept: Department;
    kind: DeptKind;
    accent: string;
    u: number;
    v: number;
    w: number;
    d: number;
    deptAgents: AgentPublic[];
  }> = [];

  // Two columns of department zones separated by walkable central corridor (u=8)
  // Top aisle at v=1 keeps entrance door (u=8,v=0) and wall props completely accessible.
  const zoneW = 7;
  let cursorV = 2;

  departments.forEach((dept, idx) => {
    const deptAgents = agents.filter((a) => a.department_id === dept.id);
    const rows = Math.max(1, Math.ceil(deptAgents.length / 2));
    const zoneD = 1 + rows * 3;
    const col = idx % 2;
    const u = col === 0 ? 1 : 9;
    const v = col === 0 ? cursorV : zonesRaw[idx - 1].v;

    zonesRaw.push({
      dept,
      kind: getDeptKind(dept),
      accent: resolveDepartmentAccent(dept),
      u,
      v,
      w: zoneW,
      d: zoneD,
      deptAgents,
    });

    if (col === 1 || idx === departments.length - 1) {
      const prevD = col === 1 ? zonesRaw[idx - 1].d : zoneD;
      cursorV = v + Math.max(prevD, zoneD) + 1;
    }
  });

  // Glass meeting room in right wing (u=17..21, v=2..6)
  const mrU = 17;
  const mrV = 2;
  const mrW = 5;
  const mrD = 5;
  const mrDoorGapV = mrV + 2; // doorway at u=17, v=4

  // State-as-location Areas (Star-Office-UI / pixel-agents):
  // Lounge fits in right-col below dept 1 when odd dept count (u=9..15, v=7..10), keeping 23x13 grid crisp!
  const oddDeptCount = zonesRaw.length % 2 === 1 && zonesRaw.length > 0;
  const loungeU = 9;
  const loungeV = oddDeptCount ? zonesRaw[zonesRaw.length - 1].v : cursorV;
  const loungeW = 7;
  const loungeD = 4;

  // Approval Corner sits in right wing below Glass Meeting Room (u=17..21, v=8..11)
  const acU = 17;
  const acV = 8;
  const acW = 5;
  const acD = 4;

  const gridW = 23;
  const gridD = Math.max(13, oddDeptCount ? cursorV + 1 : loungeV + loungeD + 1, acV + acD + 1);

  const padX = 12;
  const padTop = 44;
  const padBottom = 28;
  const originX = gridD * HALF_W + padX;
  const originY = padTop;
  const logicalWidth = (gridW + gridD) * HALF_W + padX * 2;
  const logicalHeight = padTop + (gridW + gridD) * HALF_H + padBottom;

  const obstacles = new Set<string>();
  const zones: ZoneLayout[] = [];
  const desks: DeskLayout[] = [];
  const props: PropLayout[] = [];
  const wallDecors: WallDecorLayout[] = [];

  for (const z of zonesRaw) {
    const labelPt = gridToIso(z.u + 1.15, z.v, originX, originY);
    zones.push({
      dept: z.dept,
      kind: z.kind,
      accent: z.accent,
      u: z.u,
      v: z.v,
      w: z.w,
      d: z.d,
      agentCount: z.deptAgents.length,
      labelAnchor: { x: labelPt.x, y: labelPt.y - 16 },
    });

    // Department-specific zone props & corner plant
    if (z.kind === 'engineering') {
      const srU = z.u + z.w - 1;
      const srV = z.v;
      const srIso = gridToIso(srU, srV, originX, originY);
      obstacles.add(tileKey(srU, srV));
      props.push({
        kind: 'server_rack',
        u: srU,
        v: srV,
        depth: srU + srV + 0.5,
        pos: { x: srIso.x - 12, y: srIso.y - 16 },
        shadowCenter: { x: srIso.x, y: srIso.y + 8 },
        shadowRx: 10,
        shadowRy: 4,
      });
    } else {
      const pU = z.u + z.w - 1;
      const pV = z.v;
      const pIso = gridToIso(pU, pV, originX, originY);
      obstacles.add(tileKey(pU, pV));
      props.push({
        kind: 'plant_small',
        u: pU,
        v: pV,
        depth: pU + pV + 0.4,
        pos: { x: pIso.x - 9, y: pIso.y - 8 },
        shadowCenter: { x: pIso.x, y: pIso.y + 8 },
        shadowRx: 7,
        shadowRy: 3,
      });
    }

    if (z.kind === 'operations') {
      const calIso = gridToIso(z.u + 1, 0, originX, originY);
      wallDecors.push({
        kind: 'calendar',
        pos: { x: calIso.x + 2, y: calIso.y - 22 },
      });
    }

    z.deptAgents.forEach((ag, aIdx) => {
      const dCol = aIdx % 2;
      const dRow = Math.floor(aIdx / 2);
      const du = z.u + 1 + dCol * 3;
      const dv = z.v + 1 + dRow * 3;
      const base = gridToIso(du, dv, originX, originY);

      // Desk footprint blocks (du, dv) and (du+1, dv); standTile (du, dv+1) stays walkable
      obstacles.add(tileKey(du, dv));
      obstacles.add(tileKey(du + 1, dv));

      const standTile: TileCoord = { u: du, v: dv + 1 };
      const handoffTile: TileCoord = { u: du + 1, v: dv + 1 };

      desks.push({
        agent: ag,
        deptKind: z.kind,
        deptAccent: z.accent,
        u: du,
        v: dv,
        standTile,
        handoffTile,
        depth: du + dv + 1.4,
        deskPos: { x: base.x - 24, y: base.y - 10 },
        chairPos: { x: base.x - 20, y: base.y - 4 },
        emptyChairPos: { x: base.x - 17, y: base.y - 5 },
        agentPos: { x: base.x - 21, y: base.y - 16 },
        iconPos: { x: base.x - 18, y: base.y - 31 },
        monitorAnchor: { x: base.x + 5, y: base.y - 7 },
        quotaBarAnchor: { x: base.x - 2, y: base.y - 36 },
        nameplateAnchor: { x: base.x + 4, y: base.y + 30 },
        hitBox: { x: base.x - 24, y: base.y - 18, w: 62, h: 52 },
      });
    });
  }

  // Ensure every desk standTile & handoffTile remains unblocked
  for (const d of desks) {
    obstacles.delete(tileKey(d.standTile.u, d.standTile.v));
    obstacles.delete(tileKey(d.handoffTile.u, d.handoffTile.v));
  }

  // Entrance door on back wall at (u=8, v=0) leading straight into central corridor u=8
  const doorPosIso = gridToIso(8, 0, originX, originY);
  const door: DoorLayout = {
    u: 8,
    v: 0,
    entryTile: { u: 8, v: 1 },
    pos: { x: doorPosIso.x + 2, y: doorPosIso.y - 26 },
  };
  obstacles.delete(tileKey(door.entryTile.u, door.entryTile.v));

  // Shared props along outer walls (never blocking aisles or door)
  const bookshelfIso = gridToIso(0, 1, originX, originY);
  obstacles.add(tileKey(0, 1));
  props.push({
    kind: 'bookshelf',
    u: 0,
    v: 1,
    depth: 1.4,
    pos: { x: bookshelfIso.x - 16, y: bookshelfIso.y - 18 },
    shadowCenter: { x: bookshelfIso.x, y: bookshelfIso.y + 8 },
    shadowRx: 12,
    shadowRy: 5,
  });

  const coffeeIso = gridToIso(18, 0, originX, originY);
  obstacles.add(tileKey(18, 0));
  obstacles.add(tileKey(19, 0));
  props.push({
    kind: 'coffee_counter',
    u: 18,
    v: 0,
    depth: 18.4,
    pos: { x: coffeeIso.x - 14, y: coffeeIso.y - 8 },
    shadowCenter: { x: coffeeIso.x + 4, y: coffeeIso.y + 10 },
    shadowRx: 15,
    shadowRy: 6,
  });

  const lampV = gridD - 2;
  const lampIso = gridToIso(0, lampV, originX, originY);
  obstacles.add(tileKey(0, lampV));
  props.push({
    kind: 'floor_lamp',
    u: 0,
    v: lampV,
    depth: lampV + 0.5,
    pos: { x: lampIso.x - 8, y: lampIso.y - 22 },
    shadowCenter: { x: lampIso.x, y: lampIso.y + 8 },
    shadowRx: 7,
    shadowRy: 3,
  });

  const lampGlowTiles = new Set<string>([
    tileKey(0, lampV),
    tileKey(1, lampV),
    tileKey(0, lampV + 1),
    tileKey(1, lampV + 1),
  ]);

  // Perimeter tall/small plants
  const cornerPlants: Array<{ u: number; v: number; kind: 'plant_small' | 'plant_tall' }> = [
    { u: 0, v: 0, kind: 'plant_tall' },
    { u: 16, v: 0, kind: 'plant_tall' },
    { u: 0, v: gridD - 1, kind: 'plant_tall' },
    { u: gridW - 1, v: gridD - 1, kind: 'plant_small' },
  ];
  for (const cp of cornerPlants) {
    const pIso = gridToIso(cp.u, cp.v, originX, originY);
    obstacles.add(tileKey(cp.u, cp.v));
    props.push({
      kind: cp.kind,
      u: cp.u,
      v: cp.v,
      depth: cp.u + cp.v + 0.5,
      pos: {
        x: pIso.x - (cp.kind === 'plant_tall' ? 12 : 9),
        y: pIso.y - (cp.kind === 'plant_tall' ? 22 : 8),
      },
      shadowCenter: { x: pIso.x, y: pIso.y + 8 },
      shadowRx: cp.kind === 'plant_tall' ? 9 : 7,
      shadowRy: cp.kind === 'plant_tall' ? 4 : 3,
    });
  }

  // Wall decor (windows, whiteboard, wall clock, 2 framed posters)
  const win1 = gridToIso(3, 0, originX, originY);
  const win2 = gridToIso(12, 0, originX, originY);
  const clockIso = gridToIso(6, 0, originX, originY);
  const posterAIso = gridToIso(15, 0, originX, originY);
  const wbIso = gridToIso(0, 4, originX, originY);
  const posterBIso = gridToIso(0, 7, originX, originY);

  wallDecors.push(
    { kind: 'window', pos: { x: win1.x, y: win1.y - 24 } },
    { kind: 'window', pos: { x: win2.x, y: win2.y - 24 } },
    { kind: 'clock', pos: { x: clockIso.x + 2, y: clockIso.y - 24 } },
    { kind: 'poster_a', pos: { x: posterAIso.x, y: posterAIso.y - 22 } },
    { kind: 'whiteboard', pos: { x: wbIso.x - 16, y: wbIso.y - 24 } },
    { kind: 'poster_b', pos: { x: posterBIso.x - 16, y: posterBIso.y - 22 } },
  );

  const daylightTiles = new Set<string>([
    tileKey(3, 1),
    tileKey(4, 1),
    tileKey(3, 2),
    tileKey(4, 2),
    tileKey(12, 1),
    tileKey(13, 1),
    tileKey(12, 2),
    tileKey(13, 2),
  ]);

  // Glass meeting room walls as obstacles EXCEPT the doorway gap at (mrU, mrDoorGapV)
  for (let i = 0; i < mrW; i++) {
    // Back wall (v = mrV) is inside the room boundary, walkable tiles are inside; block outer top wall line at v=mrV-1?
    // Actually keep meeting room interior open except the table tiles!
  }
  // Meeting table occupies (mrU+2, mrV+2) center; block table tiles so walkers route around it
  obstacles.add(tileKey(mrU + 2, mrV + 2));
  obstacles.add(tileKey(mrU + 2, mrV + 1));

  const mrTop = gridToIso(mrU, mrV, originX, originY);
  const mrTableIso = gridToIso(mrU + 2, mrV + 1.5, originX, originY);
  const seatCoords: TileCoord[] = [
    { u: mrU + 1, v: mrV + 2 },
    { u: mrU + 2, v: mrV + 3 },
    { u: mrU + 3, v: mrV + 1 },
    { u: mrU + 3, v: mrV + 2 },
  ];
  const seats: MeetingSeat[] = seatCoords.map((tile) => {
    obstacles.delete(tileKey(tile.u, tile.v));
    const pt = gridToIso(tile.u, tile.v, originX, originY);
    return {
      tile,
      chairPos: { x: pt.x - 8, y: pt.y - 5 },
      agentPos: { x: pt.x - 12, y: pt.y - 18 },
      iconPos: { x: pt.x - 9, y: pt.y - 32 },
      depth: tile.u + tile.v + 0.9,
    };
  });

  const mrEntryTile: TileCoord = { u: mrU - 1, v: mrDoorGapV };
  obstacles.delete(tileKey(mrEntryTile.u, mrEntryTile.v));
  obstacles.delete(tileKey(mrU, mrDoorGapV));

  const mrLabel = gridToIso(mrU + mrW / 2, mrV + mrD / 2, originX, originY);
  const meetingRoomLayout: MeetingRoomLayout = {
    room: meetingRoom,
    inUse: meetingRoom?.status === 'active',
    u: mrU,
    v: mrV,
    w: mrW,
    d: mrD,
    doorGapV: mrDoorGapV,
    entryTile: mrEntryTile,
    rugMinU: mrU + 1,
    rugMaxU: mrU + mrW - 2,
    rugMinV: mrV + 1,
    rugMaxV: mrV + mrD - 2,
    tablePos: { x: mrTableIso.x - 28, y: mrTableIso.y - 6 },
    tableShadowCenter: { x: mrTableIso.x, y: mrTableIso.y + 12 },
    seats,
    labelAnchor: { x: mrLabel.x, y: mrLabel.y - 52 },
    hitBox: {
      x: mrTop.x - mrD * HALF_W,
      y: mrTop.y - 32,
      w: (mrW + mrD) * HALF_W,
      h: (mrW + mrD) * HALF_H + 34,
    },
  };

  // Lounge Area Layout (idle / sleeping rest zone)
  const sofaIso = gridToIso(loungeU + 3, loungeV + 0.5, originX, originY);
  const loungeTableIso = gridToIso(loungeU + 3, loungeV + 2.2, originX, originY);
  const loungeLabelIso = gridToIso(loungeU + 0.3, loungeV + 3.4, originX, originY);
  const loungeSlotCoords: TileCoord[] = [
    { u: loungeU + 2, v: loungeV + 2 },
    { u: loungeU + 4, v: loungeV + 2 },
    { u: loungeU + 2, v: loungeV + 3 },
    { u: loungeU + 4, v: loungeV + 3 },
    { u: loungeU + 1, v: loungeV + 1 },
    { u: loungeU + 5, v: loungeV + 2 },
  ];
  const loungeSlots: AreaSlot[] = loungeSlotCoords.map((tile) => {
    obstacles.delete(tileKey(tile.u, tile.v));
    const pt = gridToIso(tile.u, tile.v, originX, originY);
    return {
      tile,
      agentPos: { x: pt.x - 12, y: pt.y - 21 },
      iconPos: { x: pt.x - 9, y: pt.y - 35 },
      nameplateAnchor: { x: pt.x, y: pt.y + 18 },
      depth: tile.u + tile.v + 0.9,
    };
  });

  const lounge: LoungeLayout = {
    u: loungeU,
    v: loungeV,
    w: loungeW,
    d: loungeD,
    labelAnchor: { x: loungeLabelIso.x, y: loungeLabelIso.y },
    sofaPos: { x: sofaIso.x - 18, y: sofaIso.y - 12 },
    sofaShadowCenter: { x: sofaIso.x, y: sofaIso.y + 4 },
    tablePos: { x: loungeTableIso.x - 12, y: loungeTableIso.y - 6 },
    tableShadowCenter: { x: loungeTableIso.x, y: loungeTableIso.y + 5 },
    slots: loungeSlots,
  };

  // Approval Corner Layout (awaiting_approval zone)
  const podiumIso = gridToIso(acU + 3, acV + 0.7, originX, originY);
  const acLabelIso = gridToIso(acU + 0.4, acV + 0.2, originX, originY);
  const acSlotCoords: TileCoord[] = [
    { u: acU + 2, v: acV + 2 },
    { u: acU + 1, v: acV + 2 },
    { u: acU + 2, v: acV + 3 },
    { u: acU + 3, v: acV + 2 },
  ];
  const acSlots: AreaSlot[] = acSlotCoords.map((tile) => {
    obstacles.delete(tileKey(tile.u, tile.v));
    const pt = gridToIso(tile.u, tile.v, originX, originY);
    return {
      tile,
      agentPos: { x: pt.x - 12, y: pt.y - 21 },
      iconPos: { x: pt.x - 9, y: pt.y - 35 },
      nameplateAnchor: { x: pt.x, y: pt.y + 18 },
      depth: tile.u + tile.v + 0.9,
    };
  });

  const approvalCorner: ApprovalCornerLayout = {
    u: acU,
    v: acV,
    w: acW,
    d: acD,
    labelAnchor: { x: acLabelIso.x, y: acLabelIso.y - 38 },
    podiumPos: { x: podiumIso.x - 11, y: podiumIso.y - 14 },
    podiumShadowCenter: { x: podiumIso.x, y: podiumIso.y + 4 },
    slots: acSlots,
  };

  return {
    gridW,
    gridD,
    originX,
    originY,
    logicalWidth,
    logicalHeight,
    zones,
    desks,
    props,
    wallDecors,
    daylightTiles,
    lampGlowTiles,
    door,
    meetingRoom: meetingRoomLayout,
    lounge,
    approvalCorner,
    obstacles,
  };
}
