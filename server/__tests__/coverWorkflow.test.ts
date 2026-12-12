import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { createAppServer } from '../index.ts';
import type { TaskItem } from '../../shared/types.ts';

// Three distinct PNG fixtures, not model output: slate A, amber B, revised darker B.
const a = 'iVBORw0KGgoAAAANSUhEUgAAAAwAAAAQCAIAAACtAwlQAAAAG0lEQVR4nGM0dA1nIASYCKoYVTSqiIGBgYEBAP+vAO3j34wYAAAAAElFTkSuQmCC';
const b = 'iVBORw0KGgoAAAANSUhEUgAAAAwAAAAQCAIAAACtAwlQAAAAG0lEQVR4nGPc3+HKQAgwEVQxqmhUEQMDAwMDALifAaxO+oICAAAAAElFTkSuQmCC';
const revisedB = 'iVBORw0KGgoAAAANSUhEUgAAAAwAAAAQCAIAAACtAwlQAAAAG0lEQVR4nGOcniLIQAgwEVQxqmhUEQMDAwMDAJGcASycRJirAAAAAElFTkSuQmCC';

it('delivers two covers, sends their bytes to an independent reviewer, revises a pinned image and requires human acceptance', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-two-covers-'));
  const reviewerPrompts: string[] = [];
  const api = http.createServer(async (req, res) => {
    if (!req.url?.endsWith('/chat/completions')) { res.writeHead(404).end(); return; }
    let body = '';
    for await (const chunk of req) body += chunk;
    reviewerPrompts.push(body);
    const revised = body.includes(revisedB);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      choices: [{ message: { content: 'OFFICE_REVIEW: ' + JSON.stringify({
        verdict: revised ? 'pass' : 'changes',
        findings: revised ? 'B 已调整，A 保持。' : 'B 的右上区域用色过亮。',
      }) } }],
    }));
  });
  let app: Awaited<ReturnType<typeof createAppServer>> | undefined;
  try {
    await new Promise<void>(resolve => api.listen(0, '127.0.0.1', resolve));
    app = await createAppServer({ dataDir: dir, port: 0, allowHostCliAutoDetect: false });
    const { repo, port } = app;
    const makerPath = path.join(dir, 'maker.mjs');
    const transcript = path.join(dir, 'maker-revision.txt');
    fs.writeFileSync(makerPath, `import fs from 'node:fs'; import path from 'node:path';
let prompt=''; for await(const s of process.stdin) prompt += s;
const dir = prompt.match(/本次图片交付目录为 (.*?) 。/)?.[1];
if (!dir) throw Error('missing artifact drop');
const revised = prompt.includes('降低 B 右上亮度');
if (revised) fs.writeFileSync(${JSON.stringify(transcript)}, prompt);
fs.writeFileSync(path.join(dir, 'A.png'), Buffer.from(${JSON.stringify(a)}, 'base64'));
fs.writeFileSync(path.join(dir, 'B.png'), Buffer.from(revised ? ${JSON.stringify(revisedB)} : ${JSON.stringify(b)}, 'base64'));
console.log('OFFICE_RECEIPT: ' + JSON.stringify({kind:'deliver',evidence:revised?'仅修改 B':'两张候选封面',files:['A.png','B.png']}));
`);
    const maker = repo.createAgent({ name: '封面制作者', department_id: 'dept-design', color: '#315645', adapter_type: 'local_cli',
      config: { cliPreset: 'custom', cliCommand: process.execPath, cliArgs: [makerPath] } });
    const reviewer = repo.createAgent({ name: '独立校稿', department_id: 'dept-eng', color: '#885549', adapter_type: 'openai_compat',
      config: { baseUrl: 'http://127.0.0.1:' + (api.address() as AddressInfo).port + '/v1', model: 'fixture-vision', apiKey: 'test-only' } });
    const base = 'http://127.0.0.1:' + port;
    const post = (route: string, data = {}) => fetch(base + '/api/tasks' + route, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
    });
    const created = await post('', { title: '两张封面', description: 'A 冷色，B 暖色', acceptance: '交两张 PNG，修订只改 B',
      requiresImages: true, assignee_agent_id: maker.id, reviewerAgentId: reviewer.id });
    expect(created.status).toBe(201);
    const { task } = await created.json() as { task: TaskItem };
    const route = '/' + task.id;
    const current = () => repo.getTask(task.id)!;
    const versions = () => repo.listCommissionDeliveries(task.id);
    async function dispatchAndReview(assetB: string) {
      expect((await post(route + '/dispatch')).status).toBe(202);
      await expect.poll(() => current().relay_state, { timeout: 5000 }).toBe('ready');
      const receiptId = current().receipt_message_id!;
      const version = versions().find(v => v.receipt_id === receiptId)!;
      expect(version.images?.map(i => i.name)).toEqual(['A.png','B.png']);
      for (const [index, expected] of [a, assetB].entries()) {
        const response = await fetch(base + version.images![index].url);
        expect(response.ok).toBe(true);
        expect(Buffer.from(await response.arrayBuffer()).toString('base64')).toBe(expected);
      }
      expect((await post(route + '/review', { receiptId, decision: 'accept' })).status).toBe(409);
      expect((await post(route + '/relay-review', { receiptId, reviewerAgentId: reviewer.id })).status).toBe(202);
      await expect.poll(() => current().relay_state, { timeout: 5000 }).toBe('reported');
      expect(current().status).toBe('review');
      expect(reviewerPrompts.at(-1)).toContain(a);
      expect(reviewerPrompts.at(-1)).toContain(assetB);
      return version;
    }
    const first = await dispatchAndReview(b);
    expect(current().relay_report).toContain('过亮');
    const pin = { imageId: first.images![1].id, x: 0.75, y: 0.2, note: '降低 B 右上亮度' };
    expect((await post(route + '/review', { receiptId: first.receipt_id, decision: 'revise', pins: [pin] })).status).toBe(200);
    expect(versions().find(v => v.receipt_id === first.receipt_id)?.pins).toEqual([pin]);

    const second = await dispatchAndReview(revisedB);
    expect(second.receipt_id).not.toBe(first.receipt_id);
    const revision = fs.readFileSync(transcript, 'utf8');
    expect(revision).toContain('B.png');
    expect(revision).toContain('75% 横 / 20% 纵');
    expect(revision).toContain('降低 B 右上亮度');
    expect(reviewerPrompts).toHaveLength(2);
    expect(reviewerPrompts[1]).not.toContain(b);
    expect(current().relay_report).toContain('A 保持');
    expect((await post(route + '/review', { receiptId: first.receipt_id, decision: 'accept' })).status).toBe(409);
    expect((await post(route + '/review', { receiptId: second.receipt_id, decision: 'accept' })).status).toBe(200);
    expect(current().status).toBe('done');
    expect(versions()).toHaveLength(2);
  } finally {
    await app?.close();
    await new Promise<void>(resolve => api.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 20000);

it.skipIf(process.platform === 'win32')('passes fresh private PNG files to initial and resumed Codex turns and cleans up on success/failure', async () => {
  const { LocalCliAdapter } = await import('../adapters/localCli.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-codex-image-fixture-'));
  let app: Awaited<ReturnType<typeof createAppServer>> | undefined;
  try {
    app = await createAppServer({ dataDir: dir, port: 0, allowHostCliAutoDetect: false });
    const calls = path.join(dir, 'calls.jsonl');
    const binary = path.join(dir, 'fake-codex.mjs');
    fs.writeFileSync(binary, `#!/usr/bin/env node
import fs from 'node:fs';
const argv=process.argv.slice(2);
const files=argv.flatMap((x,i)=>x==='--image'?[argv[i+1]]:[]);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({argv, files,
  contents:files.map(f=>fs.readFileSync(f).toString('base64')),
  modes:files.map(f=>fs.statSync(f).mode & 0o777)})+'\\n');
for await(const _ of process.stdin) {}
if(process.env.FAIL_FIXTURE) {console.error('fixture failure');process.exit(8);}
console.log(JSON.stringify({type:'thread.started',thread_id:'session-1'}));
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'fixture inspected images'}}));
`, { mode: 0o755 });
    const agent = app.repo.createAgent({ name: 'fixture Codex', department_id: 'dept-eng', color: '#313533', adapter_type: 'local_cli',
      config: { cliPreset: 'codex', cliCommand: binary } });
    const internal = app.repo.getAgentInternal(agent.id)!;
    const departments = app.repo.listDepartments();
    const ctx = {
      agent: internal, department: departments.find(d => d.id === agent.department_id)!,
      allAgents: [internal], allDepartments: departments, recentMessages: [],
      triggerPrompt: 'Compare attached covers', hop: 1, maxHops: 1, isPeerTurn: false,
    };
    const image = (base64Data: string, i: number) => ({
      id: 'png-' + i, name: 'Cover-' + i + '.png', mimeType: 'image/png',
      sizeBytes: Buffer.from(base64Data, 'base64').length, isImage: true, base64Data, url: '/fixture/' + i,
    });
    const adapter = new LocalCliAdapter();
    expect(await adapter.runTurn({ ...ctx, attachments: [image(a,1), image(b,2)] })).toMatchObject({ text: 'fixture inspected images' });
    await adapter.runTurn({ ...ctx, resumeSessionId: 'session-1', attachments: [image(revisedB,3)] });
    internal.config.cliEnv = { FAIL_FIXTURE: '1' };
    await expect(adapter.runTurn({ ...ctx, attachments: [image(b,2)] })).rejects.toThrow(/fixture failure/);
    const [initial, resume, failure] = fs.readFileSync(calls, 'utf8').trim().split('\n').map(s => JSON.parse(s));
    expect(initial.argv[0]).toBe('exec');
    expect(initial.argv).not.toContain('resume');
    expect(initial.contents).toEqual([a,b]);
    expect(resume.argv.slice(0,2)).toEqual(['exec','resume']);
    expect(resume.argv.slice(-2)).toEqual(['session-1','-']);
    expect(resume.contents).toEqual([revisedB]);
    expect(failure.contents).toEqual([b]);
    const files = [initial, resume, failure].flatMap(c => {
      expect(c.modes).toEqual(c.files.map(() => 0o600));
      return c.files as string[];
    });
    expect(new Set(files).size).toBe(4);
    for (const file of files) expect(fs.existsSync(path.dirname(file))).toBe(false);
  } finally {
    await app?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 12000);
