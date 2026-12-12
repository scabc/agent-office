import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import { startDemo } from '../../scripts/desk-demo.ts';

it('runs the no-key demo through two local CLIs and waits for human acceptance', async () => {
  const { app, taskId, url, close } = await startDemo();
  try {
    expect(app.bindHost).toBe('127.0.0.1');
    const current = () => app.repo.getTask(taskId)!;
    const receiptId = current().receipt_message_id;
    expect(receiptId).toBeTruthy();
    const post = (action: string, fields = {}) => fetch(url + '/api/tasks/' + taskId + '/' + action, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ receiptId, ...fields }),
    });
    expect((await post('review', { decision: 'accept' })).status).toBe(409);
    expect((await post('relay-review', { reviewerAgentId: current().reviewer_agent_id })).status).toBe(202);
    await expect.poll(() => current().relay_state, { timeout: 5000 }).toBe('reported');
    expect(current().relay_report).toContain('标题语气');
    expect(current().status).toBe('review');
    expect((await post('review', { decision: 'accept' })).status).toBe(200);
    expect(current().status).toBe('done');
  } finally {
    await close();
  }
  expect(existsSync(app.dataDir)).toBe(false);
}, 25000);
