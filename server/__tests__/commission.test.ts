import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAppServer } from '../index.ts';
import { parseCommissionReceipt } from '../engine/commissionReceipt.ts';
import type { TaskItem } from '../../shared/types.ts';

describe('Working Desk commissions', () => {
  it('never confuses acknowledgement, waiting, quoted examples, or malformed output with delivery', () => {
    for (const text of ['收到，马上查', 'OFFICE_RECEIPT: null', 'OFFICE_RECEIPT: {bad',
      'OFFICE_RECEIPT: {"kind":"deliver","evidence":" "}', 'OFFICE_RECEIPT: {"kind":"deliver","evidence":"A"}\nNot finished yet']) {
      expect(parseCommissionReceipt(text)).toBeNull();
    }
    expect(parseCommissionReceipt('收到\nOFFICE_RECEIPT: {"kind":"wait","reason":"在等收件证明"}'))
      .toEqual({ kind: 'wait', reason: '在等收件证明' });
  });

  it('runs the designated agent, gates review, preserves revisions and rejects stale acceptance', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-commission-'));
    const app = await createAppServer({ dataDir: dir, port: 0 });
    try {
      const fixture = path.join(dir, 'receipt.mjs');
      fs.writeFileSync(fixture, `let s = ''; process.stdin.on('data', d => s += d);
process.stdin.on('end', () => { if (s.includes('补上时间')) process.stdout.write('OFFICE_RECEIPT: ' + JSON.stringify({kind:'deliver',evidence:'时间记录：12:30'})); else process.stdout.write('OFFICE_RECEIPT: ' + JSON.stringify({kind:'wait',reason:'在等收件证明'})); });`);
      const a = app.repo.createAgent({ name: '验证员', department_id: 'dept-eng', color: '#325947',
        adapter_type: 'local_cli', config: { cliPreset: 'custom', cliCommand: process.execPath, cliArgs: [fixture] } });
      const b = app.repo.createAgent({ name: '旁观者', department_id: 'dept-design', color: '#865a48',
        adapter_type: 'mock', config: {} });
      const url = `http://127.0.0.1:${app.port}/api/tasks`;
      const req = (suffix: string, body?: unknown, method = 'POST') => fetch(url + suffix, {
        method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
      });
      const { task } = await (await req('', { title: '回执测试', description: '不要调度 @旁观者',
        acceptance: '给可核对的收件时间', assignee_agent_id: a.id })).json() as { task: TaskItem };
      const target = '/' + task.id;
      const awaitSettle = () => expect.poll(() => app.repo.getTask(task.id)?.active_run_id, { timeout: 5000 }).toBeNull();
      expect((await req(target + '/dispatch')).status).toBe(202);
      await awaitSettle();
      expect(app.repo.getTask(task.id)).toMatchObject({ status: 'todo', waiting_for: '在等收件证明' });
      expect(app.repo.listMessages('room-main', 50).some(m => m.sender_id === b.id)).toBe(false);
      const second = app.repo.createAgent({ name: '接棒者', department_id: 'dept-eng', color: '#325947',
        adapter_type: 'local_cli', config: { cliPreset: 'custom', cliCommand: process.execPath, cliArgs: [fixture] } });
      expect((await req(target + '/handoff', { fromAgent: b.id, toAgent: second.id, note: '补上时间' })).status).toBe(409);
      expect((await req(target + '/handoff', { fromAgent: a.id, toAgent: second.id, note: '补上时间' })).status).toBe(200);
      expect(app.repo.getTask(task.id)).toMatchObject({ assignee_agent_id: second.id, handoff_note: '补上时间', status: 'todo' });
      expect((await req(target + '/dispatch')).status).toBe(202);
      await awaitSettle();
      const first = app.repo.getTask(task.id)!;
      expect(first).toMatchObject({ status: 'review', deliverable_summary: '时间记录：12:30' });
      expect((await req(target, { status: 'done' }, 'PATCH')).status).toBe(409);
      expect((await req(target + '/review', { receiptId: first.receipt_message_id, decision: 'revise', note: '保留证据，补时区' })).status).toBe(200);
      expect(app.repo.getTask(task.id)).toMatchObject({ status: 'todo', revision_feedback: '保留证据，补时区', deliverable_summary: '时间记录：12:30' });
      expect((await req(target + '/dispatch')).status).toBe(202);
      await awaitSettle();
      const latest = app.repo.getTask(task.id)!;
      expect(latest.receipt_message_id).not.toBe(first.receipt_message_id);
      expect((await req(target + '/review', { receiptId: first.receipt_message_id, decision: 'accept' })).status).toBe(409);
      expect((await req(target + '/review', { receiptId: latest.receipt_message_id, decision: 'accept' })).status).toBe(200);
      expect(app.repo.getTask(task.id)?.status).toBe('done');
      const { deliveries } = await (await req(target + '/deliveries', undefined, 'GET')).json() as
        { deliveries: import('../../shared/types.ts').CommissionDelivery[] };
      expect(deliveries).toMatchObject([
        { receipt_id: latest.receipt_message_id, decision: 'accept', requested_changes: '保留证据，补时区' },
        { receipt_id: first.receipt_message_id, decision: 'revise', review_note: '保留证据，补时区' },
      ]);
    } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
