import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../db/client.ts';
import { OfficeRepo } from '../db/repo.ts';
import { initSchemaAndSeed } from '../db/schema.ts';
import { OfficeHub } from '../engine/hub.ts';
import { ApprovalConflictError, PolicyGate } from '../engine/policyGate.ts';

const tmpDirs: string[] = [];

afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('PolicyGate permission enforcement', () => {
  it('intercepts spend action, blocks execution until approved, then executes and deducts quota', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-gate-'));
    tmpDirs.push(dataDir);

    const { db } = openDatabase(dataDir);
    initSchemaAndSeed(db);
    const repo = new OfficeRepo(db);
    const hub = new OfficeHub(repo);
    const gate = new PolicyGate(repo, hub, dataDir);

    const agentPublic = repo.createAgent({
      name: '林可',
      department_id: 'dept-design',
      color: '#E86F51',
      adapter_type: 'mock',
      quota_limit: 10,
    });
    const agent = repo.getAgentInternal(agentPublic.id)!;

    const { approval, message } = gate.interceptAction({
      roomId: 'room-main',
      agent,
      proposed: {
        actionName: 'purchase_asset_or_ad',
        summary: '购买商业插画素材包',
        estimatedCost: 3.5,
        payload: { item: '插画包', reason: '官网改版' },
      },
    });

    expect(approval.status).toBe('pending');
    expect(message.kind).toBe('approval_card');
    expect(repo.getAgentPublic(agent.id)?.status).toBe('waiting_approval');
    expect(repo.getAgentPublic(agent.id)?.quota_used).toBe(0);

    const decided = await gate.decideApproval(approval.id, 'approve');
    expect(decided.approval.status).toBe('executed');
    expect(repo.getAgentPublic(agent.id)?.quota_used).toBe(3.5);
    expect(repo.getAgentPublic(agent.id)?.status).toBe('idle');

    // Double-approval must be rejected with conflict
    await expect(gate.decideApproval(approval.id, 'approve')).rejects.toThrow(ApprovalConflictError);
    db.close();
  });

  it('restores idle status without deducting quota when rejected', async () => {
    const { db } = openDatabase(':memory:');
    initSchemaAndSeed(db);
    const repo = new OfficeRepo(db);
    const hub = new OfficeHub(repo);
    const gate = new PolicyGate(repo, hub, ':memory:');

    const ag = repo.createAgent({
      name: '苏禾',
      department_id: 'dept-ops',
      color: '#16A37A',
      adapter_type: 'mock',
      quota_limit: 10,
    });
    const { approval } = gate.interceptAction({
      roomId: 'room-main',
      agent: repo.getAgentInternal(ag.id)!,
      proposed: {
        actionName: 'publish_content',
        summary: '发布官方公告',
        payload: { channel: '官网', title: 'v1上线' },
      },
    });

    expect(repo.getAgentPublic(ag.id)?.status).toBe('waiting_approval');
    const res = await gate.decideApproval(approval.id, 'reject');
    expect(res.approval.status).toBe('rejected');
    expect(repo.getAgentPublic(ag.id)?.status).toBe('idle');
    expect(repo.getAgentPublic(ag.id)?.quota_used).toBe(0);
    db.close();
  });
});
