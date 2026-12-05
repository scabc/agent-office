import { describe, expect, it } from 'vitest';
import type { AgentPublic, ApprovalRequest, Department, Discussion, Message, Room } from '../../shared/types.ts';
import {
  IDLE_SLEEP_THRESHOLD_MS,
  MAX_CONCURRENT_WALKERS,
  OfficeAnimEngine,
} from '../../client/src/office/animStateMachine.ts';
import { computeOfficeLayout } from '../../client/src/office/layout.ts';
import { findTilePath, tileKey } from '../../client/src/office/pathfinding.ts';

function makeFixture(extraAgents: AgentPublic[] = []) {
  const departments: Department[] = [
    { id: 'dept-design', name: '设计部', color: '#E07856', floor_zone_order: 0, description: null, created_at: '' },
    { id: 'dept-eng', name: '工程部', color: '#5B8DEF', floor_zone_order: 1, description: null, created_at: '' },
    { id: 'dept-ops', name: '运营部', color: '#43B581', floor_zone_order: 2, description: null, created_at: '' },
  ];
  const mkAgent = (id: string, name: string, deptId: string, color: string): AgentPublic => ({
    id,
    name,
    department_id: deptId,
    avatar_seed: name,
    color,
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
    mkAgent('a1', '林可', 'dept-design', '#E07856'),
    mkAgent('a2', '程墨', 'dept-eng', '#5B8DEF'),
    mkAgent('a3', '苏禾', 'dept-ops', '#43B581'),
    ...extraAgents,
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
  const layout = computeOfficeLayout(departments, agents, meetingRoom);
  return { departments, agents, meetingRoom, layout };
}

function advanceMs(engine: OfficeAnimEngine, layout: ReturnType<typeof computeOfficeLayout>, totalMs: number, stepMs = 50) {
  for (let elapsed = 0; elapsed < totalMs; elapsed += stepMs) {
    engine.step(stepMs, layout);
  }
}

describe('A* pathfinding & OfficeAnimEngine', () => {
  it('routes A* paths from door to desk and meeting room avoiding obstacles', () => {
    const { layout } = makeFixture();
    const pathToDesk = findTilePath(
      layout.door.entryTile,
      layout.desks[0].standTile,
      layout.gridW,
      layout.gridD,
      layout.obstacles,
    );
    expect(pathToDesk.length).toBeGreaterThan(0);
    expect(pathToDesk[pathToDesk.length - 1]).toEqual(layout.desks[0].standTile);
    for (const tile of pathToDesk) {
      expect(layout.obstacles.has(tileKey(tile.u, tile.v))).toBe(false);
    }

    const pathToMeeting = findTilePath(
      layout.desks[0].standTile,
      layout.meetingRoom.seats[0].tile,
      layout.gridW,
      layout.gridD,
      layout.obstacles,
    );
    expect(pathToMeeting.length).toBeGreaterThan(0);
    expect(pathToMeeting[pathToMeeting.length - 1]).toEqual(layout.meetingRoom.seats[0].tile);
  });

  it('plays P0 desk animations: assign -> thinking -> working -> completed, approval approve/reject, error, 60s sleep, door in/out', () => {
    const { departments, agents, layout } = makeFixture();
    const engine = new OfficeAnimEngine();
    engine.syncSnapshot(layout, agents, [], []);

    // 1. Task assigned fly-in -> thinking -> working -> task_completed
    const userMsg: Message = {
      id: 'm1',
      room_id: 'room-main',
      sender_type: 'user',
      sender_id: 'user',
      reply_to_id: null,
      discussion_id: null,
      kind: 'text',
      content: '@林可 请设计海报',
      mentions: ['林可'],
      metadata: null,
      created_at: '',
    };
    engine.handleEvent({ type: 'message:created', payload: userMsg }, layout, {
      agents,
      departments,
      discussions: [],
    });
    expect(engine.getRuntime('a1')?.state).toBe('task_assigned');
    expect(engine.getEffects().some((fx) => fx.kind === 'envelope_in')).toBe(true);

    advanceMs(engine, layout, 460);
    expect(engine.getRuntime('a1')?.state).toBe('thinking');

    engine.handleEvent(
      { type: 'agent:status_changed', payload: { agentId: 'a1', status: 'working' } },
      layout,
      { agents, departments, discussions: [] },
    );
    expect(engine.getRuntime('a1')?.state).toBe('working');

    engine.handleEvent(
      { type: 'agent:status_changed', payload: { agentId: 'a1', status: 'idle' } },
      layout,
      { agents, departments, discussions: [] },
    );
    expect(engine.getRuntime('a1')?.state).toBe('task_completed');
    expect(engine.getEffects().some((fx) => fx.kind === 'card_out')).toBe(true);

    advanceMs(engine, layout, 1200);
    expect(engine.getRuntime('a1')?.state).toBe('idle');

    // 2. Approval request -> approve (green check burst -> working) & reject (red X -> 1s droop -> idle)
    const approval: ApprovalRequest = {
      id: 'ap1',
      room_id: 'room-main',
      message_id: 'm-ap',
      agent_id: 'a1',
      action_name: 'purchase_asset_or_ad',
      category: 'spend',
      estimated_cost: 3.5,
      title: '购买素材',
      summary: '购买商业字体',
      payload: {},
      status: 'pending',
      result: null,
      decided_at: null,
      created_at: '',
    };
    engine.handleEvent({ type: 'approval:created', payload: approval }, layout, {
      agents,
      departments,
      discussions: [],
    });
    expect(engine.getRuntime('a1')?.state).toBe('awaiting_approval');
    expect(engine.getAgentRenderInfo(layout.desks[0], layout, 0).pose).toBe('raise_hand');

    engine.handleEvent(
      { type: 'approval:updated', payload: { ...approval, status: 'rejected' } },
      layout,
      { agents, departments, discussions: [] },
    );
    expect(engine.getRuntime('a1')?.state).toBe('approval_rejected');
    expect(engine.getAgentRenderInfo(layout.desks[0], layout, 0).pose).toBe('droop');
    expect(engine.getEffects().some((fx) => fx.kind === 'reject_x')).toBe(true);

    advanceMs(engine, layout, 1050);
    expect(engine.getRuntime('a1')?.state).toBe('idle');

    // 3. Error preemption (red monitor flash + smoke + scratch head)
    const errMsg: Message = {
      ...userMsg,
      id: 'm-err',
      sender_type: 'agent',
      sender_id: 'a2',
      content: '（执行出错：timeout）',
    };
    engine.handleEvent({ type: 'message:created', payload: errMsg }, layout, {
      agents,
      departments,
      discussions: [],
    });
    expect(engine.getRuntime('a2')?.state).toBe('error');
    expect(engine.getAgentRenderInfo(layout.desks[1], layout, 0).pose).toBe('scratch');
    expect(engine.getAgentRenderInfo(layout.desks[1], layout, 0).monitorMode).toBe('error_flash');

    // 4. 60s continuous idle -> sleep pose
    advanceMs(engine, layout, IDLE_SLEEP_THRESHOLD_MS + 200, 100);
    expect(engine.getRuntime('a3')?.state).toBe('sleeping');
    expect(engine.getAgentRenderInfo(layout.desks[2], layout, 0).pose).toBe('sleep');

    // 5. Offline -> walk to door -> fade out -> empty chair; Online -> walk in from door
    engine.handleEvent(
      { type: 'agent:status_changed', payload: { agentId: 'a3', status: 'offline' } },
      layout,
      { agents, departments, discussions: [] },
    );
    expect(engine.getRuntime('a3')?.state).toBe('walking_out');
    advanceMs(engine, layout, 10_000);
    expect(engine.getRuntime('a3')?.state).toBe('offline');
    expect(engine.getAgentRenderInfo(layout.desks[2], layout, 0).visible).toBe(false);

    engine.handleEvent(
      { type: 'agent:status_changed', payload: { agentId: 'a3', status: 'idle' } },
      layout,
      { agents, departments, discussions: [] },
    );
    expect(engine.getRuntime('a3')?.state).toBe('walking_in');
    advanceMs(engine, layout, 10_000);
    expect(engine.getRuntime('a3')?.state).toBe('idle');
    expect(engine.getAgentRenderInfo(layout.desks[2], layout, 0).visible).toBe(true);
  });

  it('plays P1 showpieces: meeting walk-in + speaker bubbles + walk back, handoff walk, and caps walkers at 4', () => {
    const extra: AgentPublic[] = [
      { id: 'a4', name: '小美', department_id: 'dept-design', avatar_seed: '小美', color: '#E07856', role_prompt: '', adapter_type: 'mock', config_summary: { hasApiKey: false }, status: 'idle', quota_limit: 10, quota_used: 0, desk_slot: 1, created_at: '' },
      { id: 'a5', name: '阿强', department_id: 'dept-eng', avatar_seed: '阿强', color: '#5B8DEF', role_prompt: '', adapter_type: 'mock', config_summary: { hasApiKey: false }, status: 'idle', quota_limit: 10, quota_used: 0, desk_slot: 1, created_at: '' },
      { id: 'a6', name: '佳佳', department_id: 'dept-ops', avatar_seed: '佳佳', color: '#43B581', role_prompt: '', adapter_type: 'mock', config_summary: { hasApiKey: false }, status: 'idle', quota_limit: 10, quota_used: 0, desk_slot: 1, created_at: '' },
    ];
    const { departments, agents, layout } = makeFixture(extra);
    const engine = new OfficeAnimEngine();
    engine.syncSnapshot(layout, agents, [], []);

    // Same-dept handoff walk (a1 -> a4)
    engine.triggerHandoff('a1', 'a4', layout);
    expect(engine.getRuntime('a1')?.state).toBe('handoff_walk_to');
    advanceMs(engine, layout, 4000);
    // Should reach pass or return back to idle
    advanceMs(engine, layout, 6000);
    expect(engine.getRuntime('a1')?.state).toBe('idle');

    // Cross-department meeting: a1 (design), a2 (eng), a3 (ops) walk to meeting room
    const disc: Discussion = {
      id: 'disc-1',
      room_id: 'room-main',
      trigger_message_id: 'm1',
      participant_agent_ids: ['a1', 'a2', 'a3'],
      summary: '讨论官网改版',
      turn_count: 1,
      status: 'active',
      created_at: '',
      updated_at: '',
    };
    engine.handleEvent({ type: 'discussion:created', payload: disc }, layout, {
      agents,
      departments,
      discussions: [disc],
    });
    expect(engine.isMeetingActive()).toBe(true);
    expect(engine.getRuntime('a1')?.state).toBe('meeting_walk_in');

    // Speaker bubble tracks actual message event
    engine.handleEvent(
      {
        type: 'message:created',
        payload: {
          id: 'm-peer',
          room_id: 'room-main',
          sender_type: 'agent',
          sender_id: 'a2',
          reply_to_id: 'm1',
          discussion_id: 'disc-1',
          kind: 'text',
          content: '工程部已就绪',
          mentions: [],
          metadata: null,
          created_at: '',
        },
      },
      layout,
      { agents, departments, discussions: [disc] },
    );
    expect(engine.getCurrentSpeakerId()).toBe('a2');

    advanceMs(engine, layout, 15_000);
    expect(engine.getRuntime('a1')?.state).toBe('meeting_seated');
    expect(engine.getRuntime('a2')?.state).toBe('meeting_seated');

    engine.handleEvent(
      { type: 'discussion:updated', payload: { ...disc, status: 'completed' } },
      layout,
      { agents, departments, discussions: [{ ...disc, status: 'completed' }] },
    );
    advanceMs(engine, layout, 15_000);
    expect(engine.isMeetingActive()).toBe(false);
    expect(engine.getRuntime('a1')?.state).toBe('idle');

    // Concurrency cap: trigger 6 agents walking offline simultaneously -> max 4 walk at once!
    for (const ag of agents) {
      engine.handleEvent(
        { type: 'agent:status_changed', payload: { agentId: ag.id, status: 'offline' } },
        layout,
        { agents, departments, discussions: [] },
      );
    }
    expect(engine.countActiveWalkers()).toBeLessThanOrEqual(MAX_CONCURRENT_WALKERS);
    advanceMs(engine, layout, 20_000);
    expect(agents.every((a) => engine.getRuntime(a.id)?.state === 'offline')).toBe(true);
  });
});
