import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentPublic, ApprovalRequest, Department, Discussion, Room } from '../../shared/types.ts';
import { OfficeAnimEngine } from '../../client/src/office/animStateMachine.ts';
import { computeOfficeLayout } from '../../client/src/office/layout.ts';
import { openDatabase } from '../db/client.ts';
import { OfficeRepo } from '../db/repo.ts';
import { initSchemaAndSeed } from '../db/schema.ts';

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe('Supplement 5 architecture, custom icon system, state-as-location & cross-room search', () => {
  const cleanupDirs: string[] = [];
  afterEach(() => {
    for (const d of cleanupDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('uses exclusively custom 24x24 inline SVG icons in client/src with zero lucide-react imports', () => {
    const clientSrc = path.resolve(process.cwd(), 'client/src');
    const files = walkFiles(clientSrc).filter((f) => /\.(ts|tsx)$/.test(f));
    for (const f of files) {
      const content = fs.readFileSync(f, 'utf8');
      expect(content, `${f} must not import lucide-react`).not.toContain('lucide-react');
    }

    const iconBase = fs.readFileSync(path.join(clientSrc, 'components/icons/IconBase.tsx'), 'utf8');
    expect(iconBase).toContain('viewBox="0 0 24 24"');

    const iconsIndex = fs.readFileSync(path.join(clientSrc, 'components/icons/index.tsx'), 'utf8');
    const requiredKeys = [
      'logo_mark',
      'zone_collab',
      'zone_tasks',
      'zone_governance',
      'zone_assets',
      'room',
      'meeting_room',
      'department',
      'member',
      'search',
      'approvals',
      'settings',
      'task_board',
      'memory',
      'studio_add',
      'send',
      'attach',
      'mention',
      'slash_command',
      'status_thinking',
      'status_approval',
      'status_offline',
      'zoom_in',
      'zoom_out',
      'reset_view',
      'collapse',
      'expand',
      'close',
      'check',
      'warning',
    ];
    for (const key of requiredKeys) {
      expect(iconsIndex).toContain(`key: '${key}'`);
    }
  });

  it('maps agent states to named office Areas (Lounge / Approval Corner / Work Desk / Meeting Room)', () => {
    const departments: Department[] = [
      { id: 'dept-design', name: '设计部', color: '#E07856', floor_zone_order: 0, description: null, created_at: '' },
      { id: 'dept-eng', name: '工程部', color: '#5B8DEF', floor_zone_order: 1, description: null, created_at: '' },
      { id: 'dept-ops', name: '运营部', color: '#43B581', floor_zone_order: 2, description: null, created_at: '' },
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

    const layout = computeOfficeLayout(departments, agents, meetingRoom);
    expect(layout.lounge.slots.length).toBeGreaterThanOrEqual(4);
    expect(layout.approvalCorner.slots.length).toBeGreaterThanOrEqual(3);
    expect(layout.lounge.u + layout.lounge.w).toBeLessThanOrEqual(layout.gridW);
    expect(layout.approvalCorner.u + layout.approvalCorner.w).toBeLessThanOrEqual(layout.gridW);
    expect(layout.approvalCorner.v + layout.approvalCorner.d).toBeLessThanOrEqual(layout.gridD);

    const engine = new OfficeAnimEngine();
    const pendingApproval: ApprovalRequest = {
      id: 'ap-s5',
      room_id: 'room-main',
      message_id: 'm-s5',
      agent_id: 'a3',
      action_name: 'publish_post',
      category: 'irreversible',
      estimated_cost: 0,
      title: '发布内容',
      summary: '等待审批',
      payload: {},
      status: 'pending',
      result: null,
      decided_at: null,
      created_at: '',
    };
    engine.syncSnapshot(layout, agents, [], [pendingApproval]);

    // Idle agent stays in Lounge
    expect(engine.getAgentRenderInfo(layout.desks[0], layout, 0).area).toBe('lounge');
    // Waiting approval agent stands in Approval Corner
    expect(engine.getAgentRenderInfo(layout.desks[2], layout, 0).area).toBe('approval_corner');
    expect(engine.getAgentRenderInfo(layout.desks[2], layout, 0).pose).toBe('raise_hand');

    // Working agent sits at own department Work Desk
    engine.handleEvent(
      { type: 'agent:status_changed', payload: { agentId: 'a1', status: 'working' } },
      layout,
      { agents, departments, discussions: [] },
    );
    expect(engine.getAgentRenderInfo(layout.desks[0], layout, 0).area).toBe('work_desk');

    // Meeting participant enters Meeting Room
    const disc: Discussion = {
      id: 'disc-s5',
      room_id: 'room-main',
      trigger_message_id: 'm1',
      participant_agent_ids: ['a1', 'a2', 'a3'],
      summary: '跨部门评审',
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
    for (let t = 0; t < 15_000; t += 100) engine.step(100, layout);
    expect(engine.getAgentRenderInfo(layout.desks[1], layout, 0).area).toBe('meeting_room');
  });

  it('supports cross-room message search via listMessagesPage({ roomId: "all" })', () => {
    const { db } = openDatabase(':memory:');
    initSchemaAndSeed(db);
    const repo = new OfficeRepo(db);

    const meeting = repo.createMeetingRoom({ name: '架构专题会', topic: '图标体系重构' });
    repo.createMessage({
      room_id: 'room-main',
      sender_type: 'user',
      sender_id: 'user',
      kind: 'text',
      content: '请在主办公室同步 Prism-Token 检查清单',
    });
    repo.createMessage({
      room_id: meeting.id,
      sender_type: 'user',
      sender_id: 'user',
      kind: 'text',
      content: '在会议室评审 Prism-Token 24x24 图标规范',
    });

    const page = repo.listMessagesPage({ roomId: 'all', search: 'Prism-Token', limit: 10 });
    expect(page.messages.length).toBe(2);
    expect(new Set(page.messages.map((m) => m.room_id))).toEqual(new Set(['room-main', meeting.id]));
    db.close();
  });
});
