import type { AgentRenderInfo, CharacterPose, OfficeAnimEngine } from './animStateMachine';
import {
  gridToIso,
  HALF_H,
  HALF_W,
  type DeskLayout,
  type OfficeLayout,
  type PropLayout,
  type ZoneLayout,
} from './layout';
import { tileKey } from './pathfinding';
import { hasSceneOverlayHooks, runSceneOverlayHooks } from './sceneExtensions';
import {
  CHAR_SCRATCH_FRAMES,
  CHAR_STRETCH_FRAMES,
  CHAR_THINK_FRAMES,
  CHAR_WALK_BACK_FRAMES,
  CHAR_WALK_FRONT_FRAMES,
  CHAR_WORK_FRAMES,
  drawPixelEllipseShadow,
  drawSprite,
  getAgentAppearance,
  HAIR_BACK_VARIANTS,
  HAIR_FRONT_VARIANTS,
  ICON_APPROVAL_CARD,
  ICON_CHECK_BURST_FRAMES,
  ICON_LOW_BATTERY,
  ICON_REJECT_X,
  ICON_SMOKE_FRAMES,
  ICON_SPEECH_BUBBLE_FRAMES,
  ICON_THINK_FRAMES,
  makeRamp,
  mixHex,
  MONITOR_CODE_FRAMES,
  PALETTE,
  shadeHex,
  SPRITE_APPROVAL_PODIUM,
  SPRITE_BOOKSHELF,
  SPRITE_CALENDAR_BOARD,
  SPRITE_CHAIR_EMPTY,
  SPRITE_CHAIR_OCCUPIED,
  SPRITE_CHAR_DROOP,
  SPRITE_CHAR_IDLE,
  SPRITE_CHAR_LOOK_UP,
  SPRITE_CHAR_RAISE_HAND,
  SPRITE_CHAR_SLEEP,
  SPRITE_COFFEE_COUNTER_F0,
  SPRITE_COFFEE_COUNTER_F1,
  SPRITE_DAYLIGHT_TILE,
  SPRITE_DESK,
  SPRITE_DOCUMENT,
  SPRITE_DOOR_CLOSED,
  SPRITE_DOOR_OPEN,
  SPRITE_ENVELOPE,
  SPRITE_FLOOR_LAMP,
  SPRITE_FLOOR_TILE,
  SPRITE_GLASS_WALL_LEFT,
  SPRITE_GLASS_WALL_RIGHT,
  SPRITE_ICON_IDLE_ZZZ,
  SPRITE_LAMP_GLOW_TILE,
  SPRITE_LOUNGE_SOFA,
  SPRITE_LOUNGE_TABLE,
  SPRITE_MEETING_CHAIR,
  SPRITE_MEETING_RUG_TILE,
  SPRITE_MEETING_TABLE,
  SPRITE_PLANT_SMALL,
  SPRITE_PLANT_TALL,
  SPRITE_POP_BANG,
  SPRITE_POSTER_A,
  SPRITE_POSTER_B,
  SPRITE_PROP_DESIGN_TABLET,
  SPRITE_PROP_ENG_DUAL_MONITOR,
  SPRITE_PROP_OPS_PHONE,
  SPRITE_SERVER_RACK_F0,
  SPRITE_SERVER_RACK_F1,
  SPRITE_SLAB_LEFT,
  SPRITE_SLAB_RIGHT,
  SPRITE_WALL_CLOCK,
  SPRITE_WALL_LEFT,
  SPRITE_WALL_RIGHT,
  SPRITE_WHITEBOARD,
  SPRITE_WINDOW_RIGHT,
  tileToneVariant,
} from './sprites';

export interface RenderSelectionState {
  selectedAgentId: string | null;
}

const WOOD_RAMP = makeRamp(PALETTE.deskWood);
const CHAIR_RAMP = makeRamp(PALETTE.chair);
const PLANT_RAMP = makeRamp(PALETTE.plantGreen);
const POT_RAMP = makeRamp(PALETTE.pot);
const WALL_RAMP = makeRamp(PALETTE.wall);

let staticBackdropCacheEnabled = true;
let cachedBackdropLayoutSig = '';
const backdropCanvasCache = new Map<string, HTMLCanvasElement>();

export function setRendererStaticCacheEnabled(enabled: boolean): void {
  staticBackdropCacheEnabled = enabled;
}

export function clearRendererCaches(): void {
  cachedBackdropLayoutSig = '';
  backdropCanvasCache.clear();
}

function buildLayoutSignature(layout: OfficeLayout): string {
  const zoneSig = layout.zones.map((z) => `${z.u},${z.v},${z.w},${z.d},${z.accent}`).join(';');
  const decorSig = layout.wallDecors.map((d) => `${d.kind}:${d.pos.x},${d.pos.y}`).join(';');
  const daylightSig = Array.from(layout.daylightTiles).sort().join(',');
  const lampSig = Array.from(layout.lampGlowTiles).sort().join(',');
  const mr = layout.meetingRoom;
  return [
    layout.logicalWidth,
    layout.logicalHeight,
    layout.originX,
    layout.originY,
    layout.gridW,
    layout.gridD,
    layout.door.pos.x,
    layout.door.pos.y,
    layout.lounge.u,
    layout.lounge.v,
    layout.approvalCorner.u,
    layout.approvalCorner.v,
    mr.u,
    mr.v,
    mr.w,
    mr.d,
    mr.doorGapV,
    decorSig,
    daylightSig,
    lampSig,
    zoneSig,
  ].join('|');
}

export function renderStaticBackdrop(
  ctx: CanvasRenderingContext2D,
  layout: OfficeLayout,
  mrActive: boolean,
  doorOpen: boolean,
): void {
  const { originX, originY, gridW, gridD, zones, wallDecors, meetingRoom } = layout;

  // 1. Back walls with baseboard trim
  for (let u = 0; u < gridW; u++) {
    const pt = gridToIso(u, 0, originX, originY);
    drawSprite(
      ctx,
      SPRITE_WALL_RIGHT,
      {
        W: WALL_RAMP.base,
        L: WALL_RAMP.light,
        E: PALETTE.wallEdge,
        B: shadeHex(PALETTE.wallEdge, 0.85),
        O: shadeHex(PALETTE.wallEdge, 0.65),
      },
      pt.x,
      pt.y - 30,
    );
  }
  for (let v = 0; v < gridD; v++) {
    const pt = gridToIso(0, v, originX, originY);
    drawSprite(
      ctx,
      SPRITE_WALL_LEFT,
      {
        W: shadeHex(PALETTE.wall, 0.96),
        L: WALL_RAMP.base,
        E: PALETTE.wallEdge,
        B: shadeHex(PALETTE.wallEdge, 0.82),
        O: shadeHex(PALETTE.wallEdge, 0.62),
      },
      pt.x - HALF_W,
      pt.y - 30,
    );
  }

  // 2. Wall decor + Entrance Door
  for (const dec of wallDecors) {
    if (dec.kind === 'window') {
      drawSprite(
        ctx,
        SPRITE_WINDOW_RIGHT,
        {
          O: WOOD_RAMP.outline,
          E: PALETTE.deskEdge,
          G: PALETTE.glass,
          g: '#DCF2FA',
        },
        dec.pos.x,
        dec.pos.y,
      );
    } else if (dec.kind === 'whiteboard') {
      drawSprite(
        ctx,
        SPRITE_WHITEBOARD,
        {
          O: CHAIR_RAMP.outline,
          E: PALETTE.chair,
          W: '#FFFFFF',
          B: PALETTE.deptEng,
          R: PALETTE.deptDesign,
          G: PALETTE.deptOps,
        },
        dec.pos.x,
        dec.pos.y,
      );
    } else if (dec.kind === 'clock') {
      drawSprite(
        ctx,
        SPRITE_WALL_CLOCK,
        { O: CHAIR_RAMP.outline, B: PALETTE.chair, W: '#FFFFFF' },
        dec.pos.x,
        dec.pos.y,
      );
    } else if (dec.kind === 'poster_a') {
      drawSprite(
        ctx,
        SPRITE_POSTER_A,
        {
          O: WOOD_RAMP.outline,
          F: PALETTE.deskWood,
          W: PALETTE.wall,
          A: PALETTE.deptDesign,
          B: PALETTE.deptEng,
        },
        dec.pos.x,
        dec.pos.y,
      );
    } else if (dec.kind === 'poster_b') {
      drawSprite(
        ctx,
        SPRITE_POSTER_B,
        {
          O: WOOD_RAMP.outline,
          F: PALETTE.deskWood,
          W: PALETTE.wall,
          A: PALETTE.deptOps,
          C: PALETTE.deptEng,
        },
        dec.pos.x,
        dec.pos.y,
      );
    } else if (dec.kind === 'calendar') {
      drawSprite(
        ctx,
        SPRITE_CALENDAR_BOARD,
        {
          O: CHAIR_RAMP.outline,
          W: '#FFFFFF',
          L: PALETTE.wallEdge,
          A: PALETTE.deptOps,
          G: PALETTE.deptDesign,
        },
        dec.pos.x,
        dec.pos.y,
      );
    }
  }

  drawSprite(
    ctx,
    doorOpen ? SPRITE_DOOR_OPEN : SPRITE_DOOR_CLOSED,
    {
      O: WOOD_RAMP.outline,
      E: PALETTE.deskEdge,
      W: PALETTE.deskWood,
      S: WOOD_RAMP.shadow,
      G: PALETTE.glass,
      H: '#FBBF24',
      I: '#2B303A',
    },
    layout.door.pos.x,
    layout.door.pos.y,
  );

  // 3. Isometric 32x16 floor tiles (deterministic tone variation, daylight, lamp glow, zone wash, meeting rug)
  const mrEdgeColor = mrActive ? PALETTE.glassEdgeBright : PALETTE.glassEdge;

  for (let u = 0; u < gridW; u++) {
    for (let v = 0; v < gridD; v++) {
      const pt = gridToIso(u, v, originX, originY);
      const checker = (u + v) % 2 === 0;
      const baseFloor = tileToneVariant(u, v, checker ? PALETTE.floorLight : PALETTE.floorShade);
      const grainFloor = tileToneVariant(u + 1, v, checker ? PALETTE.floorShade : PALETTE.floorLight);

      const zone = findZoneAt(u, v, zones);
      const inMr = isInMeetingRoom(u, v, layout);
      const inLounge = !zone && !inMr && isInLounge(u, v, layout);
      const inApproval = !zone && !inMr && !inLounge && isInApprovalCorner(u, v, layout);

      let fill: string = baseFloor;
      let grain: string = grainFloor;
      let rimN: string = baseFloor;
      let rimE: string = baseFloor;
      let rimW: string = baseFloor;
      let rimS: string = baseFloor;

      if (zone) {
        fill = mixHex(baseFloor, zone.accent, 0.16);
        grain = mixHex(grainFloor, zone.accent, 0.16);
        rimN = u === zone.u ? zone.accent : fill;
        rimE = v === zone.v ? zone.accent : fill;
        rimW = v === zone.v + zone.d - 1 ? zone.accent : fill;
        rimS = u === zone.u + zone.w - 1 ? zone.accent : fill;
      } else if (inMr) {
        fill = mixHex(baseFloor, PALETTE.glass, 0.24);
        grain = mixHex(grainFloor, PALETTE.glass, 0.24);
        rimN = u === meetingRoom.u && v !== meetingRoom.doorGapV ? mrEdgeColor : fill;
        rimE = v === meetingRoom.v ? mrEdgeColor : fill;
        rimW = v === meetingRoom.v + meetingRoom.d - 1 ? mrEdgeColor : fill;
        rimS = u === meetingRoom.u + meetingRoom.w - 1 ? mrEdgeColor : fill;
      } else if (inLounge) {
        const loungeAccent = '#65A38A';
        fill = mixHex(baseFloor, loungeAccent, 0.14);
        grain = mixHex(grainFloor, loungeAccent, 0.14);
        rimN = u === layout.lounge.u ? loungeAccent : fill;
        rimE = v === layout.lounge.v ? loungeAccent : fill;
        rimW = v === layout.lounge.v + layout.lounge.d - 1 ? loungeAccent : fill;
        rimS = u === layout.lounge.u + layout.lounge.w - 1 ? loungeAccent : fill;
      } else if (inApproval) {
        const approvalAccent = '#D97706';
        fill = mixHex(baseFloor, approvalAccent, 0.14);
        grain = mixHex(grainFloor, approvalAccent, 0.14);
        rimN = u === layout.approvalCorner.u ? approvalAccent : fill;
        rimE = v === layout.approvalCorner.v ? approvalAccent : fill;
        rimW = v === layout.approvalCorner.v + layout.approvalCorner.d - 1 ? approvalAccent : fill;
        rimS = u === layout.approvalCorner.u + layout.approvalCorner.w - 1 ? approvalAccent : fill;
      }

      drawSprite(
        ctx,
        SPRITE_FLOOR_TILE,
        { f: fill, g: grain, n: rimN, e: rimE, w: rimW, s: rimS },
        pt.x - HALF_W,
        pt.y,
      );

      const key = tileKey(u, v);
      if (layout.daylightTiles.has(key)) {
        drawSprite(ctx, SPRITE_DAYLIGHT_TILE, { L: '#FAF8F2' }, pt.x - HALF_W, pt.y, { alpha: 0.48 });
      }
      if (layout.lampGlowTiles.has(key)) {
        drawSprite(ctx, SPRITE_LAMP_GLOW_TILE, { Y: '#FDE68A' }, pt.x - HALF_W, pt.y, { alpha: 0.22 });
      }
      if (isOnMeetingRug(u, v, layout)) {
        drawSprite(
          ctx,
          SPRITE_MEETING_RUG_TILE,
          { R: PALETTE.glassEdge, r: '#C8E1EB', f: '#DDEAF0' },
          pt.x - HALF_W,
          pt.y,
          { alpha: 0.85 },
        );
      }
    }
  }

  // Front floor slab skirt edge
  for (let u = 0; u < gridW; u++) {
    const pt = gridToIso(u, gridD, originX, originY);
    drawSprite(
      ctx,
      SPRITE_SLAB_LEFT,
      { L: PALETTE.wall, S: PALETTE.wallEdge, O: shadeHex(PALETTE.wallEdge, 0.72) },
      pt.x,
      pt.y,
    );
  }
  for (let v = 0; v < gridD; v++) {
    const pt = gridToIso(gridW, v, originX, originY);
    drawSprite(
      ctx,
      SPRITE_SLAB_RIGHT,
      { L: PALETTE.wallEdge, S: shadeHex(PALETTE.wallEdge, 0.85), O: shadeHex(PALETTE.wallEdge, 0.62) },
      pt.x - HALF_W,
      pt.y,
    );
  }

  // 4. Meeting room back glass walls (leave doorway gap open on u=mr.u, v=doorGapV)
  const glassFrameShadow = shadeHex(mrEdgeColor, 0.78);
  for (let i = 0; i < meetingRoom.w; i++) {
    const pt = gridToIso(meetingRoom.u + i, meetingRoom.v, originX, originY);
    drawSprite(
      ctx,
      SPRITE_GLASS_WALL_RIGHT,
      { g: PALETTE.glass, e: mrEdgeColor, E: glassFrameShadow },
      pt.x,
      pt.y - 30,
    );
  }
  for (let j = 0; j < meetingRoom.d; j++) {
    if (meetingRoom.v + j === meetingRoom.doorGapV) continue;
    const pt = gridToIso(meetingRoom.u, meetingRoom.v + j, originX, originY);
    drawSprite(
      ctx,
      SPRITE_GLASS_WALL_LEFT,
      { g: PALETTE.glass, e: mrEdgeColor, E: glassFrameShadow },
      pt.x - HALF_W,
      pt.y - 30,
    );
  }
}

function findZoneAt(u: number, v: number, zones: ZoneLayout[]): ZoneLayout | undefined {
  return zones.find((z) => u >= z.u && u < z.u + z.w && v >= z.v && v < z.v + z.d);
}

function isInMeetingRoom(u: number, v: number, layout: OfficeLayout): boolean {
  const mr = layout.meetingRoom;
  return u >= mr.u && u < mr.u + mr.w && v >= mr.v && v < mr.v + mr.d;
}

function isInLounge(u: number, v: number, layout: OfficeLayout): boolean {
  const l = layout.lounge;
  return u >= l.u && u < l.u + l.w && v >= l.v && v < l.v + l.d;
}

function isInApprovalCorner(u: number, v: number, layout: OfficeLayout): boolean {
  const a = layout.approvalCorner;
  return u >= a.u && u < a.u + a.w && v >= a.v && v < a.v + a.d;
}

function isOnMeetingRug(u: number, v: number, layout: OfficeLayout): boolean {
  const mr = layout.meetingRoom;
  return u >= mr.rugMinU && u <= mr.rugMaxU && v >= mr.rugMinV && v <= mr.rugMaxV;
}

function getPoseSprite(pose: CharacterPose, animFrame: 0 | 1) {
  switch (pose) {
    case 'look_up':
      return SPRITE_CHAR_LOOK_UP;
    case 'think':
      return CHAR_THINK_FRAMES[animFrame];
    case 'work':
      return CHAR_WORK_FRAMES[animFrame];
    case 'raise_hand':
      return SPRITE_CHAR_RAISE_HAND;
    case 'stretch':
      return CHAR_STRETCH_FRAMES[animFrame];
    case 'droop':
      return SPRITE_CHAR_DROOP;
    case 'scratch':
      return CHAR_SCRATCH_FRAMES[animFrame];
    case 'sleep':
      return SPRITE_CHAR_SLEEP;
    case 'walk_front':
    case 'walk_back':
      return SPRITE_CHAR_IDLE;
    default:
      return SPRITE_CHAR_IDLE;
  }
}

function drawCharacterSprite(
  ctx: CanvasRenderingContext2D,
  agentId: string,
  shirtColor: string,
  pose: CharacterPose,
  walkFrame4: 0 | 1 | 2 | 3,
  animFrame2: 0 | 1,
  x: number,
  y: number,
  opts?: { flipX?: boolean; alpha?: number },
): void {
  const appearance = getAgentAppearance(agentId);
  const shirtRamp = makeRamp(shirtColor);
  const hairRamp = makeRamp(appearance.hairColor);
  const pantsRamp = makeRamp(PALETTE.agentBodyBase);

  const sprite =
    pose === 'walk_front'
      ? CHAR_WALK_FRONT_FRAMES[walkFrame4]
      : pose === 'walk_back'
        ? CHAR_WALK_BACK_FRAMES[walkFrame4]
        : getPoseSprite(pose, animFrame2);

  const isBack = pose === 'walk_back';
  const hairSprite = isBack
    ? HAIR_BACK_VARIANTS[appearance.hairVariant]
    : HAIR_FRONT_VARIANTS[appearance.hairVariant];

  // Hair vertical offset follows head bob per pose
  let hairY = 0;
  let hairX = 0;
  if (pose === 'idle') hairY = 0;
  else if (pose === 'look_up' || (pose === 'work' && animFrame2 === 1)) hairY = -1;
  else if (pose === 'think' && animFrame2 === 1) hairX = 1;
  else if (pose === 'raise_hand') {
    hairX = 1;
    hairY = 2;
  } else if (pose === 'stretch') {
    hairY = animFrame2 === 0 ? 1 : 2;
  } else if (pose === 'droop') {
    hairY = 3;
  } else if (pose === 'sleep') {
    hairY = 7;
    hairX = 1;
  } else if ((pose === 'walk_front' || pose === 'walk_back') && (walkFrame4 === 0 || walkFrame4 === 2)) {
    hairY = 1;
  }

  // Grounding shadow directly beneath character feet/chair
  drawPixelEllipseShadow(ctx, x + 12, y + 26, 7, 3, 0.16 * (opts?.alpha ?? 1));

  drawSprite(
    ctx,
    sprite,
    {
      O: appearance.skinOutline,
      S: appearance.skin,
      s: appearance.skinShadow,
      k: PALETTE.monitorBody,
      o: shirtRamp.outline,
      L: shirtRamp.light,
      A: shirtRamp.base,
      d: shirtRamp.shadow,
      q: pantsRamp.outline,
      B: pantsRamp.base,
      b: pantsRamp.shadow,
    },
    x,
    y,
    opts,
  );

  // Sleep pose rests head on arms, skip normal standing hair crown if deeply tucked, or offset cleanly
  if (pose !== 'sleep') {
    drawSprite(
      ctx,
      hairSprite,
      {
        o: hairRamp.outline,
        L: hairRamp.light,
        H: hairRamp.base,
        h: hairRamp.shadow,
      },
      x + (opts?.flipX ? -hairX : hairX),
      y + hairY,
      opts,
    );
  }
}

function drawProp(
  ctx: CanvasRenderingContext2D,
  prop: PropLayout,
  animFrame: 0 | 1,
): void {
  drawPixelEllipseShadow(ctx, prop.shadowCenter.x, prop.shadowCenter.y, prop.shadowRx, prop.shadowRy, 0.16);

  if (prop.kind === 'plant_small') {
    drawSprite(
      ctx,
      SPRITE_PLANT_SMALL,
      {
        o: PLANT_RAMP.outline,
        L: PLANT_RAMP.light,
        G: PLANT_RAMP.base,
        D: PALETTE.plantDark,
        P: POT_RAMP.base,
        p: POT_RAMP.shadow,
      },
      prop.pos.x,
      prop.pos.y,
    );
  } else if (prop.kind === 'plant_tall') {
    drawSprite(
      ctx,
      SPRITE_PLANT_TALL,
      {
        o: PLANT_RAMP.outline,
        L: PLANT_RAMP.light,
        G: PLANT_RAMP.base,
        D: PALETTE.plantDark,
        P: POT_RAMP.base,
        p: POT_RAMP.shadow,
      },
      prop.pos.x,
      prop.pos.y,
    );
  } else if (prop.kind === 'server_rack') {
    const rack = animFrame === 0 ? SPRITE_SERVER_RACK_F0 : SPRITE_SERVER_RACK_F1;
    drawSprite(
      ctx,
      rack,
      {
        o: '#1A1F28',
        N: '#434C5E',
        M: PALETTE.monitorBody,
        C: PALETTE.chair,
        D: '#3B4252',
        G: PALETTE.monitorGlow,
        A: PALETTE.deptDesign,
      },
      prop.pos.x,
      prop.pos.y,
    );
  } else if (prop.kind === 'bookshelf') {
    drawSprite(
      ctx,
      SPRITE_BOOKSHELF,
      {
        o: WOOD_RAMP.outline,
        O: shadeHex(PALETTE.deskEdge, 0.72),
        L: WOOD_RAMP.light,
        W: WOOD_RAMP.base,
        S: PALETTE.deskEdge,
        1: PALETTE.deptDesign,
        2: PALETTE.deptEng,
        3: PALETTE.deptOps,
        4: '#EAB308',
      },
      prop.pos.x,
      prop.pos.y,
    );
  } else if (prop.kind === 'floor_lamp') {
    drawSprite(
      ctx,
      SPRITE_FLOOR_LAMP,
      {
        o: WOOD_RAMP.outline,
        Y: '#FDE68A',
        W: '#FEF9C3',
        C: PALETTE.chair,
      },
      prop.pos.x,
      prop.pos.y,
    );
  } else if (prop.kind === 'coffee_counter') {
    const counter = animFrame === 0 ? SPRITE_COFFEE_COUNTER_F0 : SPRITE_COFFEE_COUNTER_F1;
    drawSprite(
      ctx,
      counter,
      {
        o: '#222732',
        O: WOOD_RAMP.outline,
        L: WOOD_RAMP.light,
        W: WOOD_RAMP.base,
        S: PALETTE.deskEdge,
        M: PALETTE.monitorBody,
        G: PALETTE.monitorGlow,
        K: PALETTE.wall,
        B: '#6F4E37',
        s: '#FFFFFF',
      },
      prop.pos.x,
      prop.pos.y,
    );
  }
}

function drawDeskStation(
  ctx: CanvasRenderingContext2D,
  desk: DeskLayout,
  info: AgentRenderInfo,
  selected: boolean,
  animFrame: 0 | 1,
): void {
  const isOffline = !info.visible && info.state === 'offline';

  // Soft grounding shadow under desk & chair
  drawPixelEllipseShadow(ctx, desk.deskPos.x + 32, desk.deskPos.y + 30, 24, 9, isOffline ? 0.1 : 0.16);
  drawPixelEllipseShadow(ctx, desk.chairPos.x + 11, desk.chairPos.y + 20, 9, 4, 0.14);

  // Selected / awaiting approval pixel corner brackets around desk
  if (selected || (info.isAtDesk && info.state === 'awaiting_approval')) {
    ctx.fillStyle = info.state === 'awaiting_approval' ? '#D97706' : desk.deptAccent;
    const hb = desk.hitBox;
    ctx.fillRect(hb.x, hb.y + 8, 5, 1);
    ctx.fillRect(hb.x, hb.y + 8, 1, 5);
    ctx.fillRect(hb.x + hb.w - 5, hb.y + 8, 5, 1);
    ctx.fillRect(hb.x + hb.w - 1, hb.y + 8, 1, 5);
    ctx.fillRect(hb.x, hb.y + hb.h - 2, 5, 1);
    ctx.fillRect(hb.x, hb.y + hb.h - 6, 1, 5);
    ctx.fillRect(hb.x + hb.w - 5, hb.y + hb.h - 2, 5, 1);
    ctx.fillRect(hb.x + hb.w - 1, hb.y + hb.h - 6, 1, 5);
  }

  // 1. Chair (empty tucked-in dimmer chair if offline or away from desk)
  if (isOffline || !info.isAtDesk) {
    drawSprite(
      ctx,
      SPRITE_CHAIR_EMPTY,
      {
        o: '#2D323D',
        D: PALETTE.chairDim,
        B: PALETTE.agentBodyBase,
      },
      desk.emptyChairPos.x,
      desk.emptyChairPos.y,
      { alpha: isOffline ? 0.85 : 0.95 },
    );
  } else {
    drawSprite(
      ctx,
      SPRITE_CHAIR_OCCUPIED,
      {
        o: CHAIR_RAMP.outline,
        L: CHAIR_RAMP.light,
        C: CHAIR_RAMP.base,
        S: CHAIR_RAMP.shadow,
        B: PALETTE.agentBodyBase,
      },
      desk.chairPos.x,
      desk.chairPos.y,
    );
  }

  // 2. Wooden Desk + Monitor
  const screenColor =
    info.monitorMode === 'off'
      ? PALETTE.monitorOff
      : info.monitorMode === 'error_flash'
        ? PALETTE.monitorError
        : info.monitorMode === 'working' && animFrame === 1
          ? PALETTE.monitorGlowF1
          : PALETTE.monitorGlow;

  drawSprite(
    ctx,
    SPRITE_DESK,
    {
      O: WOOD_RAMP.outline,
      L: WOOD_RAMP.light,
      W: WOOD_RAMP.base,
      S: WOOD_RAMP.shadow,
      o: CHAIR_RAMP.outline,
      C: CHAIR_RAMP.base,
      m: '#1B1F27',
      M: PALETTE.monitorBody,
      n: '#4C566A',
      G: screenColor,
      K: PALETTE.agentBodyBase,
    },
    desk.deskPos.x,
    desk.deskPos.y,
    { alpha: isOffline ? 0.88 : 1 },
  );

  // 3. Department-specific desk props
  if (desk.deptKind === 'design') {
    drawSprite(
      ctx,
      SPRITE_PROP_DESIGN_TABLET,
      {
        o: '#1F242D',
        M: PALETTE.monitorBody,
        G: isOffline ? PALETTE.monitorOff : PALETTE.glass,
        R: PALETTE.deptDesign,
        B: PALETTE.deptEng,
      },
      desk.deskPos.x + 8,
      desk.deskPos.y + 16,
    );
  } else if (desk.deptKind === 'engineering') {
    drawSprite(
      ctx,
      SPRITE_PROP_ENG_DUAL_MONITOR,
      {
        m: '#1B1F27',
        n: '#4C566A',
        M: PALETTE.monitorBody,
        G: screenColor,
      },
      desk.deskPos.x + 21,
      desk.deskPos.y - 1,
    );
  } else if (desk.deptKind === 'operations') {
    drawSprite(
      ctx,
      SPRITE_PROP_OPS_PHONE,
      {
        o: CHAIR_RAMP.outline,
        C: CHAIR_RAMP.base,
        M: PALETTE.monitorBody,
        W: PALETTE.wall,
        B: PALETTE.deptOps,
      },
      desk.deskPos.x + 41,
      desk.deskPos.y + 15,
    );
  }

  // Scrolling code lines inside working monitor screen
  if (info.monitorMode === 'working') {
    const codeX = desk.deptKind === 'engineering' ? desk.deskPos.x + 23 : desk.deskPos.x + 27;
    const codeY = desk.deptKind === 'engineering' ? desk.deskPos.y + 2 : desk.deskPos.y + 3;
    drawSprite(
      ctx,
      MONITOR_CODE_FRAMES[animFrame],
      { C: '#264653' },
      codeX,
      codeY,
    );
  }

  // 4. Seated / standing character at desk
  if (info.visible && info.isAtDesk) {
    drawCharacterSprite(
      ctx,
      desk.agent.id,
      desk.agent.color || desk.deptAccent,
      info.pose,
      0,
      animFrame,
      info.pos.x,
      info.pos.y,
      { alpha: info.alpha, flipX: info.flipX },
    );
  }
}

export function renderOfficeScene(
  ctx: CanvasRenderingContext2D,
  layout: OfficeLayout,
  engine: OfficeAnimEngine,
  selection: RenderSelectionState,
  nowMs: number,
): void {
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, layout.logicalWidth, layout.logicalHeight);

  const animFrame: 0 | 1 = (Math.floor(nowMs / 450) % 2) as 0 | 1;
  const thinkFrame: 0 | 1 | 2 = (Math.floor(nowMs / 360) % 3) as 0 | 1 | 2;
  const walkFrame4: 0 | 1 | 2 | 3 = (Math.floor(nowMs / 145) % 4) as 0 | 1 | 2 | 3;
  const approvalPhase = Math.floor(nowMs / 250) % 4;
  const approvalAlpha = approvalPhase === 2 ? 0.65 : 1;
  const approvalOffsetY = approvalPhase === 1 || approvalPhase === 2 ? -1 : 0;

  const { originX, originY, desks, props, meetingRoom } = layout;
  const mrActive = meetingRoom.inUse || engine.isMeetingActive();
  const mrEdgeColor = mrActive ? PALETTE.glassEdgeBright : PALETTE.glassEdge;
  const glassFrameShadow = shadeHex(mrEdgeColor, 0.78);
  const doorOpen = engine.isDoorOpen(layout);

  let usedOffscreenBackdrop = false;
  if (staticBackdropCacheEnabled && typeof document !== 'undefined') {
    const layoutSig = buildLayoutSignature(layout);
    if (layoutSig !== cachedBackdropLayoutSig) {
      cachedBackdropLayoutSig = layoutSig;
      backdropCanvasCache.clear();
    }
    const stateKey = `${mrActive ? 1 : 0}:${doorOpen ? 1 : 0}`;
    let staticCanvas = backdropCanvasCache.get(stateKey);
    if (!staticCanvas) {
      const created = document.createElement('canvas');
      created.width = layout.logicalWidth;
      created.height = layout.logicalHeight;
      const offCtx = created.getContext('2d');
      if (offCtx) {
        offCtx.imageSmoothingEnabled = false;
        renderStaticBackdrop(offCtx, layout, mrActive, doorOpen);
        if (backdropCanvasCache.size >= 4) {
          backdropCanvasCache.clear();
        }
        backdropCanvasCache.set(stateKey, created);
        staticCanvas = created;
      }
    }
    if (staticCanvas) {
      ctx.drawImage(staticCanvas, 0, 0);
      usedOffscreenBackdrop = true;
    }
  }

  if (!usedOffscreenBackdrop) {
    renderStaticBackdrop(ctx, layout, mrActive, doorOpen);
  }

  // 5. Collect render info for all agents & depth-sort all scene objects
  const renderInfos = new Map<string, AgentRenderInfo>();
  for (const desk of desks) {
    renderInfos.set(desk.agent.id, engine.getAgentRenderInfo(desk, layout, animFrame));
  }

  type Drawable = { depth: number; draw: () => void };
  const drawables: Drawable[] = [];

  for (const prop of props) {
    drawables.push({
      depth: prop.depth,
      draw: () => drawProp(ctx, prop, animFrame),
    });
  }

  // Lounge Sofa & Coffee Table + Approval Corner Podium (Star-Office-UI / pixel-agents Area props)
  const sofaRamp = makeRamp('#5F8D7E');
  drawables.push({
    depth: layout.lounge.u + layout.lounge.v + 3.1,
    draw: () => {
      drawPixelEllipseShadow(
        ctx,
        layout.lounge.sofaShadowCenter.x,
        layout.lounge.sofaShadowCenter.y,
        15,
        5,
        0.15,
      );
      drawSprite(
        ctx,
        SPRITE_LOUNGE_SOFA,
        {
          o: WOOD_RAMP.outline,
          O: WOOD_RAMP.shadow,
          W: WOOD_RAMP.base,
          L: sofaRamp.light,
          C: sofaRamp.base,
          S: sofaRamp.shadow,
        },
        layout.lounge.sofaPos.x,
        layout.lounge.sofaPos.y,
      );
    },
  });

  drawables.push({
    depth: layout.lounge.u + layout.lounge.v + 4.9,
    draw: () => {
      drawPixelEllipseShadow(
        ctx,
        layout.lounge.tableShadowCenter.x,
        layout.lounge.tableShadowCenter.y,
        10,
        4,
        0.14,
      );
      drawSprite(
        ctx,
        SPRITE_LOUNGE_TABLE,
        {
          o: WOOD_RAMP.outline,
          O: WOOD_RAMP.outline,
          L: WOOD_RAMP.light,
          W: WOOD_RAMP.base,
          S: WOOD_RAMP.shadow,
          M: '#FFFFFF',
        },
        layout.lounge.tablePos.x,
        layout.lounge.tablePos.y,
      );
    },
  });

  drawables.push({
    depth: layout.approvalCorner.u + layout.approvalCorner.v + 3.3,
    draw: () => {
      drawPixelEllipseShadow(
        ctx,
        layout.approvalCorner.podiumShadowCenter.x,
        layout.approvalCorner.podiumShadowCenter.y,
        10,
        4,
        0.15,
      );
      drawSprite(
        ctx,
        SPRITE_APPROVAL_PODIUM,
        {
          o: WOOD_RAMP.outline,
          O: WOOD_RAMP.outline,
          L: WOOD_RAMP.light,
          W: WOOD_RAMP.base,
          S: WOOD_RAMP.shadow,
          A: '#D97706',
          Y: '#FEF3C7',
        },
        layout.approvalCorner.podiumPos.x,
        layout.approvalCorner.podiumPos.y,
      );
    },
  });

  // Meeting room chairs, table, and seated participants
  const meetingOccupants = new Map<number, { desk: DeskLayout; info: AgentRenderInfo }>();
  for (const desk of desks) {
    const info = renderInfos.get(desk.agent.id);
    const rt = engine.getRuntime(desk.agent.id);
    if (info?.isInMeeting && rt?.meetingSeatIndex !== null && rt?.meetingSeatIndex !== undefined) {
      meetingOccupants.set(rt.meetingSeatIndex, { desk, info });
    }
  }

  drawables.push({
    depth: meetingRoom.u + meetingRoom.v + 3.2,
    draw: () => {
      // Back seats (0, 2)
      [0, 2].forEach((seatIdx) => {
        const seat = meetingRoom.seats[seatIdx];
        if (!seat) return;
        drawPixelEllipseShadow(ctx, seat.chairPos.x + 8, seat.chairPos.y + 12, 6, 3, 0.14);
        drawSprite(
          ctx,
          SPRITE_MEETING_CHAIR,
          {
            o: CHAIR_RAMP.outline,
            L: CHAIR_RAMP.light,
            C: CHAIR_RAMP.base,
            S: CHAIR_RAMP.shadow,
            B: PALETTE.agentBodyBase,
          },
          seat.chairPos.x,
          seat.chairPos.y,
        );
        const occ = meetingOccupants.get(seatIdx);
        if (occ) {
          drawCharacterSprite(
            ctx,
            occ.desk.agent.id,
            occ.desk.agent.color || occ.desk.deptAccent,
            occ.info.pose,
            walkFrame4,
            animFrame,
            seat.agentPos.x,
            seat.agentPos.y,
            { flipX: occ.info.flipX },
          );
        }
      });

      // Conference table
      drawPixelEllipseShadow(
        ctx,
        meetingRoom.tableShadowCenter.x,
        meetingRoom.tableShadowCenter.y,
        22,
        9,
        0.16,
      );
      drawSprite(
        ctx,
        SPRITE_MEETING_TABLE,
        {
          O: WOOD_RAMP.outline,
          L: '#FFFFFF',
          W: PALETTE.wall,
          S: PALETTE.wallEdge,
          o: CHAIR_RAMP.outline,
          C: PALETTE.chair,
        },
        meetingRoom.tablePos.x,
        meetingRoom.tablePos.y,
      );

      // Front seats (1, 3)
      [1, 3].forEach((seatIdx) => {
        const seat = meetingRoom.seats[seatIdx];
        if (!seat) return;
        drawPixelEllipseShadow(ctx, seat.chairPos.x + 8, seat.chairPos.y + 12, 6, 3, 0.14);
        drawSprite(
          ctx,
          SPRITE_MEETING_CHAIR,
          {
            o: CHAIR_RAMP.outline,
            L: CHAIR_RAMP.light,
            C: CHAIR_RAMP.base,
            S: CHAIR_RAMP.shadow,
            B: PALETTE.agentBodyBase,
          },
          seat.chairPos.x,
          seat.chairPos.y,
        );
        const occ = meetingOccupants.get(seatIdx);
        if (occ) {
          drawCharacterSprite(
            ctx,
            occ.desk.agent.id,
            occ.desk.agent.color || occ.desk.deptAccent,
            occ.info.pose,
            walkFrame4,
            animFrame,
            seat.agentPos.x,
            seat.agentPos.y,
            { flipX: occ.info.flipX },
          );
        }
      });
    },
  });

  // Workstations (desk + desk-side character)
  for (const desk of desks) {
    const info = renderInfos.get(desk.agent.id)!;
    drawables.push({
      depth: desk.depth,
      draw: () =>
        drawDeskStation(ctx, desk, info, selection.selectedAgentId === desk.agent.id, animFrame),
    });

    // Walking or handoff character rendered at live interpolated depth
    if (info.visible && !info.isAtDesk && !info.isInMeeting) {
      drawables.push({
        depth: info.depth,
        draw: () =>
          drawCharacterSprite(
            ctx,
            desk.agent.id,
            desk.agent.color || desk.deptAccent,
            info.pose,
            walkFrame4,
            animFrame,
            info.pos.x,
            info.pos.y,
            { flipX: info.flipX, alpha: info.alpha },
          ),
      });
    }
  }

  drawables.sort((a, b) => a.depth - b.depth);
  for (const item of drawables) item.draw();

  // 6. Meeting room front glass walls (checker-dithered transparency)
  for (let i = 0; i < meetingRoom.w; i++) {
    const pt = gridToIso(meetingRoom.u + i, meetingRoom.v + meetingRoom.d, originX, originY);
    drawSprite(
      ctx,
      SPRITE_GLASS_WALL_RIGHT,
      { g: PALETTE.glass, e: mrEdgeColor, E: glassFrameShadow },
      pt.x,
      pt.y - 30,
    );
  }
  for (let j = 0; j < meetingRoom.d; j++) {
    const pt = gridToIso(meetingRoom.u + meetingRoom.w, meetingRoom.v + j, originX, originY);
    drawSprite(
      ctx,
      SPRITE_GLASS_WALL_LEFT,
      { g: PALETTE.glass, e: mrEdgeColor, E: glassFrameShadow },
      pt.x - HALF_W,
      pt.y - 30,
    );
  }

  // 7. Foreground Pixel Status Icons & Low-Battery Badges
  const speakerId = engine.getCurrentSpeakerId();
  for (const desk of desks) {
    const info = renderInfos.get(desk.agent.id)!;
    if (!info.visible) continue;

    // Head icon anchor adapts cleanly if in Lounge, Approval Corner, Walking, or Meeting Room
    const iconX = info.iconAnchor.x;
    const iconY = info.iconAnchor.y;

    if (info.isInMeeting && speakerId === desk.agent.id) {
      drawSprite(
        ctx,
        ICON_SPEECH_BUBBLE_FRAMES[animFrame],
        { o: PALETTE.monitorBody, W: '#FFFFFF', C: PALETTE.deptEng },
        iconX,
        iconY,
      );
      continue;
    }

    if (info.state === 'task_assigned') {
      drawSprite(
        ctx,
        SPRITE_POP_BANG,
        { o: PALETTE.monitorBody, Y: '#FDE047', B: PALETTE.monitorBody },
        iconX + 3,
        iconY - 2,
      );
    } else if (info.state === 'thinking') {
      drawSprite(
        ctx,
        ICON_THINK_FRAMES[thinkFrame],
        { o: PALETTE.monitorBody, W: '#FFFFFF', B: PALETTE.deptEng },
        iconX,
        iconY,
      );
    } else if (info.state === 'awaiting_approval') {
      drawSprite(
        ctx,
        ICON_APPROVAL_CARD,
        { o: PALETTE.monitorBody, A: '#D97706', Y: '#FEF3C7', W: '#FFFFFF', B: PALETTE.monitorBody },
        iconX + 1,
        iconY - 3 + approvalOffsetY,
        { alpha: approvalAlpha },
      );
    } else if (info.state === 'idle' || info.state === 'sleeping') {
      drawSprite(
        ctx,
        SPRITE_ICON_IDLE_ZZZ,
        { Z: PALETTE.chair },
        iconX + 1,
        iconY + (info.state === 'sleeping' ? 6 : 2),
        { alpha: 0.85 },
      );
    }

    // Low-battery icon when remaining quota < 20%
    if (info.quotaRatio < 0.2) {
      drawSprite(
        ctx,
        ICON_LOW_BATTERY,
        {
          o: PALETTE.monitorBody,
          W: '#FFFFFF',
          C: info.quotaRatio < 0.1 ? '#EF4444' : '#F59E0B',
        },
        iconX + 18,
        iconY + 2,
      );
    }
  }

  // 8. Transient Floating Pixel Effects (flying envelopes, completed cards, bursts, smoke, handoff docs)
  for (const fx of engine.getEffects()) {
    const t = Math.max(0, Math.min(1, fx.elapsedMs / fx.durationMs));
    const ease = 1 - (1 - t) * (1 - t);
    const x = Math.round(fx.from.x + (fx.to.x - fx.from.x) * ease);
    const y = Math.round(fx.from.y + (fx.to.y - fx.from.y) * ease);

    if (fx.kind === 'envelope_in' || fx.kind === 'card_out') {
      drawSprite(
        ctx,
        SPRITE_ENVELOPE,
        { o: PALETTE.monitorBody, W: '#FEF3C7' },
        x,
        y,
        { alpha: fx.kind === 'card_out' ? 1 - t * 0.7 : 1 },
      );
    } else if (fx.kind === 'doc_pass') {
      drawSprite(
        ctx,
        SPRITE_DOCUMENT,
        { o: PALETTE.monitorBody, W: '#FFFFFF', B: PALETTE.chair, C: PALETTE.deptEng },
        x,
        y,
      );
    } else if (fx.kind === 'check_burst') {
      drawSprite(
        ctx,
        ICON_CHECK_BURST_FRAMES[animFrame],
        { o: '#14532D', G: '#22C55E', Y: '#FACC15' },
        x,
        y,
        { alpha: 1 - t * 0.35 },
      );
    } else if (fx.kind === 'reject_x') {
      drawSprite(
        ctx,
        ICON_REJECT_X,
        { o: '#7F1D1D', R: '#EF4444' },
        x,
        y,
        { alpha: 1 - t * 0.3 },
      );
    } else if (fx.kind === 'smoke_puff') {
      drawSprite(
        ctx,
        ICON_SMOKE_FRAMES[animFrame],
        { o: PALETTE.chair, G: '#CBD5E1' },
        x,
        y,
        { alpha: (1 - t) * 0.85 },
      );
    }
  }

  if (hasSceneOverlayHooks()) {
    runSceneOverlayHooks({ ctx, layout, engine, selection, nowMs });
  }
}
