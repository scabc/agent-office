import { describe, expect, it } from 'vitest';
import type { AgentPublic, Department, Room } from '../../shared/types.ts';
import { computeOfficeLayout, TILE_H, TILE_W } from '../../client/src/office/layout.ts';
import {
  CHAR_SCRATCH_FRAMES,
  CHAR_STRETCH_FRAMES,
  CHAR_THINK_FRAMES,
  CHAR_WALK_BACK_FRAMES,
  CHAR_WALK_FRONT_FRAMES,
  CHAR_WORK_FRAMES,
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
  MONITOR_CODE_FRAMES,
  PALETTE,
  resolveDepartmentAccent,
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
  SPRITE_WALL_CLOCK,
  SPRITE_WHITEBOARD,
  SPRITE_WINDOW_RIGHT,
} from '../../client/src/office/sprites.ts';

function assertRectangularMap(map: readonly string[], expectedWidth?: number, expectedHeight?: number) {
  expect(map.length).toBeGreaterThan(0);
  if (expectedHeight !== undefined) expect(map.length).toBe(expectedHeight);
  const w = expectedWidth ?? map[0].length;
  for (const row of map) {
    expect(row.length).toBe(w);
  }
}

describe('Procedural pixel-art sprites & refined layout', () => {
  it('locks the exact required palette colors and never uses pure black outlines in ramps', () => {
    expect(PALETTE.floorLight).toBe('#E8E4DA');
    expect(PALETTE.floorShade).toBe('#D8D2C4');
    expect(PALETTE.wall).toBe('#F2EFE9');
    expect(PALETTE.wallEdge).toBe('#CFC9BC');
    expect(PALETTE.deskWood).toBe('#B08968');
    expect(PALETTE.deskEdge).toBe('#8A6A4F');
    expect(PALETTE.chair).toBe('#5A6270');
    expect(PALETTE.monitorBody).toBe('#2E3440');
    expect(PALETTE.monitorGlow).toBe('#9BE7C4');
    expect(PALETTE.plantGreen).toBe('#4E9A51');
    expect(PALETTE.plantDark).toBe('#35703A');
    expect(PALETTE.pot).toBe('#B5654A');
    expect(PALETTE.glass).toBe('#A8D8EA');
    expect(PALETTE.glassEdge).toBe('#6FB3D1');
    expect(PALETTE.deptDesign).toBe('#E07856');
    expect(PALETTE.deptEng).toBe('#5B8DEF');
    expect(PALETTE.deptOps).toBe('#43B581');
    expect(PALETTE.agentBodyBase).toBe('#3A4152');
    expect(PALETTE.skinTones).toEqual(['#F2C9A0', '#C98D64', '#8A5A3B']);
    expect(PALETTE.nightOverlay).toBe('#1E2A3A');

    for (const base of [PALETTE.deskWood, PALETTE.chair, PALETTE.deptDesign, PALETTE.deptEng, PALETTE.plantGreen]) {
      const ramp = makeRamp(base);
      expect(ramp.outline).not.toBe('#000000');
      expect(ramp.light).not.toBe(ramp.base);
      expect(ramp.shadow).not.toBe(ramp.base);
    }
  });

  it('defines 24x36 character sprites, 4-frame walk cycles, 32x16 tiles, wall decor, and dept/shared props', () => {
    expect(TILE_W).toBe(32);
    expect(TILE_H).toBe(16);
    assertRectangularMap(SPRITE_FLOOR_TILE, 32, 16);
    assertRectangularMap(SPRITE_DAYLIGHT_TILE, 32, 16);
    assertRectangularMap(SPRITE_LAMP_GLOW_TILE, 32, 16);
    assertRectangularMap(SPRITE_MEETING_RUG_TILE, 32, 16);

    // Characters (all 24x36)
    assertRectangularMap(SPRITE_CHAR_IDLE, 24, 36);
    assertRectangularMap(SPRITE_CHAR_LOOK_UP, 24, 36);
    assertRectangularMap(SPRITE_CHAR_RAISE_HAND, 24, 36);
    assertRectangularMap(SPRITE_CHAR_DROOP, 24, 36);
    assertRectangularMap(SPRITE_CHAR_SLEEP, 24, 36);
    CHAR_THINK_FRAMES.forEach((f) => assertRectangularMap(f, 24, 36));
    CHAR_WORK_FRAMES.forEach((f) => assertRectangularMap(f, 24, 36));
    CHAR_STRETCH_FRAMES.forEach((f) => assertRectangularMap(f, 24, 36));
    CHAR_SCRATCH_FRAMES.forEach((f) => assertRectangularMap(f, 24, 36));
    expect(CHAR_WALK_FRONT_FRAMES.length).toBe(4);
    expect(CHAR_WALK_BACK_FRAMES.length).toBe(4);
    CHAR_WALK_FRONT_FRAMES.forEach((f) => assertRectangularMap(f, 24, 36));
    CHAR_WALK_BACK_FRAMES.forEach((f) => assertRectangularMap(f, 24, 36));
    HAIR_FRONT_VARIANTS.forEach((h) => assertRectangularMap(h, 24));
    HAIR_BACK_VARIANTS.forEach((h) => assertRectangularMap(h, 24));

    // Furniture & Dept / Shared Props
    assertRectangularMap(SPRITE_DESK, 64);
    assertRectangularMap(SPRITE_CHAIR_OCCUPIED, 22);
    assertRectangularMap(SPRITE_CHAIR_EMPTY, 22);
    assertRectangularMap(SPRITE_PROP_DESIGN_TABLET, 22);
    assertRectangularMap(SPRITE_PROP_ENG_DUAL_MONITOR, 30);
    assertRectangularMap(SPRITE_PROP_OPS_PHONE, 14);
    assertRectangularMap(SPRITE_SERVER_RACK_F0, 24);
    assertRectangularMap(SPRITE_SERVER_RACK_F1, 24);
    assertRectangularMap(SPRITE_CALENDAR_BOARD, 28);
    assertRectangularMap(SPRITE_BOOKSHELF, 30);
    assertRectangularMap(SPRITE_FLOOR_LAMP, 16);
    assertRectangularMap(SPRITE_COFFEE_COUNTER_F0, 38);
    assertRectangularMap(SPRITE_COFFEE_COUNTER_F1, 38);

    // Wall decor & Door & Glass meeting room
    assertRectangularMap(SPRITE_WINDOW_RIGHT, 32);
    assertRectangularMap(SPRITE_WHITEBOARD, 32);
    assertRectangularMap(SPRITE_WALL_CLOCK, 14);
    assertRectangularMap(SPRITE_POSTER_A, 18);
    assertRectangularMap(SPRITE_POSTER_B, 18);
    assertRectangularMap(SPRITE_DOOR_CLOSED, 24);
    assertRectangularMap(SPRITE_DOOR_OPEN, 24);
    assertRectangularMap(SPRITE_GLASS_WALL_LEFT, 16);
    assertRectangularMap(SPRITE_GLASS_WALL_RIGHT, 16);
    expect(SPRITE_GLASS_WALL_LEFT.join('')).toContain('g.');
    assertRectangularMap(SPRITE_MEETING_TABLE, 56);
    assertRectangularMap(SPRITE_MEETING_CHAIR, 16);
    assertRectangularMap(SPRITE_PLANT_SMALL, 18);
    assertRectangularMap(SPRITE_PLANT_TALL, 24);

    // Event & Status pixel icons
    assertRectangularMap(SPRITE_ENVELOPE, 14);
    assertRectangularMap(SPRITE_DOCUMENT, 12);
    assertRectangularMap(SPRITE_POP_BANG, 11);
    expect(ICON_THINK_FRAMES.length).toBe(3);
    ICON_THINK_FRAMES.forEach((f) => assertRectangularMap(f, 18));
    assertRectangularMap(ICON_APPROVAL_CARD, 15);
    ICON_SPEECH_BUBBLE_FRAMES.forEach((f) => assertRectangularMap(f, 16));
    ICON_CHECK_BURST_FRAMES.forEach((f) => assertRectangularMap(f, 18));
    assertRectangularMap(ICON_REJECT_X, 14);
    ICON_SMOKE_FRAMES.forEach((f) => assertRectangularMap(f, 16));
    assertRectangularMap(ICON_LOW_BATTERY, 14);
    assertRectangularMap(SPRITE_ICON_IDLE_ZZZ, 15);
    MONITOR_CODE_FRAMES.forEach((f) => assertRectangularMap(f, 9));
  });

  it('derives deterministic skin & hair appearance from agent id', () => {
    const a1 = getAgentAppearance('agent-abc-123');
    const a2 = getAgentAppearance('agent-abc-123');
    expect(a1).toEqual(a2);
    expect(PALETTE.skinTones).toContain(a1.skin);
  });

  it('computes isometric layout for 3-person demo team with wall decor, dept props, and door', () => {
    const departments: Department[] = [
      { id: 'dept-design', name: '设计部', color: '#E86F51', floor_zone_order: 0, description: null, created_at: '' },
      { id: 'dept-eng', name: '工程部', color: '#4A6CF7', floor_zone_order: 1, description: null, created_at: '' },
      { id: 'dept-ops', name: '运营部', color: '#16A37A', floor_zone_order: 2, description: null, created_at: '' },
    ];
    const mkAgent = (id: string, name: string, deptId: string): AgentPublic => ({
      id,
      name,
      department_id: deptId,
      avatar_seed: name,
      color: '#4A6CF7',
      role_prompt: '',
      adapter_type: 'mock',
      config_summary: { hasApiKey: false },
      status: 'idle',
      quota_limit: 10,
      quota_used: 0,
      desk_slot: 0,
      created_at: '',
    });
    const agents = [
      mkAgent('a1', '林可', 'dept-design'),
      mkAgent('a2', '程墨', 'dept-eng'),
      mkAgent('a3', '苏禾', 'dept-ops'),
    ];
    const meetingRoom: Room = {
      id: 'room-meeting-a',
      name: '玻璃会议室 A',
      type: 'meeting',
      parent_room_id: 'room-main',
      topic: null,
      status: 'idle',
      created_at: '',
    };

    expect(resolveDepartmentAccent(departments[0])).toBe('#E07856');
    expect(resolveDepartmentAccent(departments[1])).toBe('#5B8DEF');
    expect(resolveDepartmentAccent(departments[2])).toBe('#43B581');

    const layout = computeOfficeLayout(departments, agents, meetingRoom);
    expect(layout.zones.length).toBe(3);
    expect(layout.desks.length).toBe(3);
    expect(layout.desks.map((d) => d.deptKind)).toEqual(['design', 'engineering', 'operations']);
    expect(layout.wallDecors.length).toBeGreaterThanOrEqual(6);
    expect(layout.props.some((p) => p.kind === 'server_rack')).toBe(true);
    expect(layout.props.some((p) => p.kind === 'bookshelf')).toBe(true);
    expect(layout.props.some((p) => p.kind === 'coffee_counter')).toBe(true);
    expect(layout.props.some((p) => p.kind === 'floor_lamp')).toBe(true);
    expect(layout.meetingRoom.seats.length).toBe(4);
  });
});
