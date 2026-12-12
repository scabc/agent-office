import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAppServer } from '../index.ts';
import { parseCommissionReceipt } from '../engine/commissionReceipt.ts';
import { suggestAcceptance } from '../../shared/quickCommission.ts';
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
  it('persists reference and delivery images in separate versions and serves Chinese filenames', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-commission-images-'));
    const app = await createAppServer({ dataDir: dir, port: 0 });
    try {
      const base = `http://127.0.0.1:${app.port}/api`;
      const post = (suffix: string, body: unknown) => fetch(base + suffix, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBugAAAAASUVORK5CYII=';
      const upload = async (name: string) => (await (await post('/uploads', { name, mimeType: 'image/png', base64Data: png })).json() as
        { attachment: import('../../shared/types.ts').AttachmentRef }).attachment;
      const [ref, first, next] = await Promise.all(['原图.png','版本一.png','版本二.png'].map(upload));
      const image = await fetch(base + '/uploads/' + ref.id);
      expect(image.status).toBe(200);
      expect(image.headers.get('content-disposition')).toContain("filename*=UTF-8''%E5%8E%9F%E5%9B%BE.png");
      expect((await post('/tasks', {title:'海报测试', acceptance:'交一张 PNG', referenceImageIds:['att-missing']})).status).toBe(400);
      const {task} = await (await post('/tasks',{title:'海报测试', acceptance:'交一张 PNG',referenceImageIds:[ref.id]})).json() as {task:TaskItem};
      expect(app.repo.listCommissionReferenceIds(task.id)).toEqual([ref.id]);
      const target = '/tasks/' + task.id;
      const {task: v1} = await (await post(target+'/deliveries',{imageIds:[first.id], evidence:'初版'})).json() as {task:TaskItem};
      expect(v1.status).toBe('review');
      expect((await post(target+'/deliveries',{imageIds:[next.id], evidence:'不覆盖'})).status).toBe(409);
      const pin={imageId:first.id,x:.25,y:.17,note:'只改标题'};
      expect((await post(target+'/review',{receiptId:v1.receipt_message_id, decision:'revise',pins:[{...pin,imageId:ref.id}]})).status).toBe(400);
      expect((await post(target+'/review',{receiptId:v1.receipt_message_id, decision:'revise',pins:[{...pin,y:1.1}]})).status).toBe(400);
      expect((await post(target+'/review',{receiptId:v1.receipt_message_id, decision:'revise',pins:[pin]})).status).toBe(200);
      expect((await post(target+'/deliveries',{imageIds:[next.id], evidence:'仅更新标题'})).status).toBe(201);
      const snapshot = await (await fetch(base+target+'/deliveries')).json();
      expect(snapshot).toMatchObject({references:[{id:ref.id}],deliveries:[
        {origin:'manual',images:[{id:next.id}],requested_changes:'按图上批注修改；保留其他部分。'},
        {origin:'manual',images:[{id:first.id}],decision:'revise',pins:[pin]},
      ]});
    } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
  it('extracts concrete acceptance language without inventing a requirement', () => {
    expect(suggestAcceptance('重排标题，只改字阶，不动图形，导出三张 PNG'))
      .toBe('只改字阶；不动图形；导出三张 PNG');
    expect(suggestAcceptance('做得更好看')).toBe('');
  });
  it('keeps an agent question and one answer on the original task', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-commission-ask-'));
    const app = await createAppServer({ dataDir: dir, port: 0 });
    try {
      const fixture = path.join(dir, 'ask.mjs');
      fs.writeFileSync(fixture,`let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>{
       console.log('OFFICE_RECEIPT: '+JSON.stringify(s.includes('采用替代字体')
       ? {kind:'deliver',evidence:'按确认内容使用替代字体'}
       : {kind:'wait',question:true,reason:'要用替代字体吗？',options:['替代字体','等原字体']}));
      });`);
      const a=app.repo.createAgent({name:'提问测试',department_id:'dept-design',color:'#335544',
        adapter_type:'local_cli',config:{cliPreset:'custom',cliCommand:process.execPath,cliArgs:[fixture]}});
      const url=`http://127.0.0.1:${app.port}/api/tasks`;
      const post=(p:string,b?:unknown)=>fetch(url+p,{method:'POST',headers:{'content-type':'application/json'},body:b===undefined?undefined:JSON.stringify(b)});
      const {task}=await (await post('',{title:'排版',acceptance:'交可核对的说明',assignee_agent_id:a.id})).json() as {task:TaskItem};
      const p='/'+task.id;
      expect((await post(p+'/dispatch')).status).toBe(202);
      await expect.poll(()=>app.repo.getTask(task.id)?.waiting_for).toBe('要用替代字体吗？');
      expect((await post(p+'/dispatch')).status).toBe(409);
      const pending=app.repo.getTask(task.id)!;
      expect((await post(p+'/answer',{receiptId:'old',answer:'采用替代字体'})).status).toBe(409);
      expect((await post(p+'/answer',{receiptId:pending.receipt_message_id,answer:'采用替代字体'})).status).toBe(200);
      expect((await post(p+'/answer',{receiptId:pending.receipt_message_id,answer:'再写一次'})).status).toBe(409);
      expect((await post(p+'/dispatch')).status).toBe(202);
      await expect.poll(()=>app.repo.getTask(task.id)?.status).toBe('review');
      expect(app.repo.getTask(task.id)).toMatchObject({clarification_reply:expect.stringContaining('采用替代字体'), deliverable_summary:'按确认内容使用替代字体'});
    } finally {await app.close();fs.rmSync(dir,{recursive:true,force:true});}
  });
});
