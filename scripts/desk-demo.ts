import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { createAppServer } from '../server/index.ts';
import type { TaskItem } from '../shared/types.ts';

export async function startDemo() {
  const dir = mkdtempSync(join(tmpdir(), 'agent-office-demo-'));
  let app: Awaited<ReturnType<typeof createAppServer>> | undefined;
  const close = async () => {
    await app?.close();
    rmSync(dir, { recursive: true, force: true });
  };
  try {
    app = await createAppServer({
      dataDir: dir, host: '127.0.0.1', port: 0, allowHostCliAutoDetect: false,
    });
    const { repo, port } = app;
    const url = 'http://127.0.0.1:' + port;
    const fixture = fileURLToPath(new URL('./desk-fixture.mjs', import.meta.url));
    const add = (name: string, role: 'maker' | 'reviewer') => repo.createAgent({
      name, department_id: 'dept-eng', color: role === 'maker' ? '#315645' : '#885549',
      adapter_type: 'local_cli',
      config: { cliPreset: 'custom', cliCommand: process.execPath, cliArgs: [fixture, role] },
    });
    const maker = add('演示 · 文案', 'maker');
    const reviewer = add('演示 · 校对', 'reviewer');
    const created = await fetch(url + '/api/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: '【演示】周末换书会邀请函',
        description: '为河岸书店写两行邀请。时间为周六下午两点，入场请带一本旧书。',
        acceptance: '标题简短；第二行说明时间、地点和入场方式。',
        assignee_agent_id: maker.id, reviewerAgentId: reviewer.id,
      }),
    });
    if (!created.ok) throw Error('演示建单失败：' + await created.text());
    const { task } = await created.json() as { task: TaskItem };
    const dispatched = await fetch(url + '/api/tasks/' + task.id + '/dispatch', { method: 'POST' });
    if (!dispatched.ok) throw Error('演示派单失败：' + await dispatched.text());
    const deadline = Date.now() + 15000;
    while (repo.getTask(task.id)?.relay_state !== 'ready') {
      if (Date.now() > deadline) throw Error('演示交付超时，请检查本机 Node 子进程权限。');
      await sleep(50);
    }
    return { app, url, taskId: task.id, close };
  } catch (err) {
    await close();
    throw err;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { url, close } = await startDemo();
  console.log(`\nAgent Office · 免密钥演示（两位模拟同事，无模型调用）\n${url}/\n打开「【演示】周末换书会邀请函」→ 送交复核 → 阅读意见 → 通过验收。\n临时办公室，勿放真实资料。Ctrl+C 退出并清理。\n`);
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}
