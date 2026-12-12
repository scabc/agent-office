import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect,it } from 'vitest';
import { createAppServer } from '../index.ts';
import type { TaskItem } from '../../shared/types.ts';

it('keeps the production delivery across offline and interrupted review, and retries only review', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ao-relay-'));
  let app: Awaited<ReturnType<typeof createAppServer>>|undefined;
  const count=path.join(dir,'make-count');
  const fast=path.join(dir,'fast');
  const maker=path.join(dir,'make.mjs'), reviewer=path.join(dir,'review.mjs');
  fs.writeFileSync(maker,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(count)},'1');console.log('OFFICE_RECEIPT: {"kind":"deliver","evidence":"制作成果 A 保留图形"}');`);
  fs.writeFileSync(reviewer,`import fs from 'node:fs';let input='';process.stdin.on('data',d=>input+=d);
    process.stdin.on('end',()=>{if(!input.includes('制作成果 A 保留图形')||input.includes('UNRELATED_ROOM_CONTEXT'))process.exit(9);
      if(!fs.existsSync(${JSON.stringify(fast)})){setInterval(()=>{},1000);return;}
      console.log('OFFICE_REVIEW: {"verdict":"pass","findings":"对照条件，图形未改"}');});`);
  try {
    app=await createAppServer({dataDir:dir,port:0});
    const add=(name:string,script:string)=>app!.repo.createAgent({name,department_id:'dept-eng',color:'#335544',adapter_type:'local_cli',
      config:{cliPreset:'custom',cliCommand:process.execPath,cliArgs:[script]}});
    const a=add('Maker',maker), b=add('Reviewer',reviewer);
    app.repo.createMessage({room_id:'room-main',sender_type:'user',sender_id:'user',kind:'text',content:'UNRELATED_ROOM_CONTEXT'});
    const post=(suffix:string,body?:unknown)=>fetch(`http://127.0.0.1:${app!.port}/api/tasks`+suffix,{
      method:'POST',headers:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    const {task}=await (await post('',{title:'两棒测试',acceptance:'保持图形',assignee_agent_id:a.id,reviewerAgentId:b.id})).json() as {task:TaskItem};
    const id='/'+task.id;
    expect((await post(id+'/dispatch')).status).toBe(202);
    const current=()=>app!.repo.getTask(task.id);
    await expect.poll(()=>current()?.relay_state).toBe('ready');
    const receiptId=current()!.receipt_message_id;
    expect((await post(id+'/review',{receiptId,decision:'accept'})).status).toBe(409);
    app.repo.setAgentStatus(b.id,'offline');
    expect((await post(id+'/relay-review',{receiptId,reviewerAgentId:b.id})).status).toBe(409);
    expect(current()?.receipt_message_id).toBe(receiptId);
    app.repo.setAgentStatus(b.id,'idle');
    expect((await post(id+'/relay-review',{receiptId,reviewerAgentId:b.id})).status).toBe(202);
    expect((await post(id+'/relay-review',{receiptId,reviewerAgentId:b.id})).status).toBe(409);
    expect(current()?.relay_state).toBe('running');
    const interruptedRun = current()!.active_run_id!;
    const replacement = add('Second reviewer',reviewer);
    expect((await post(id+'/reviewer',{receiptId,reviewerAgentId:replacement.id,authorize:true})).status).toBe(409);
    await app.close();app=undefined;
    app=await createAppServer({dataDir:dir,port:0});
    expect(current()).toMatchObject({status:'review',relay_state:'blocked',receipt_message_id:receiptId});
    fs.writeFileSync(fast,'1');
    expect((await post(id+'/relay-review',{receiptId:'stale',reviewerAgentId:b.id})).status).toBe(409);
    expect((await post(id+'/reviewer',{receiptId,reviewerAgentId:replacement.id})).status).toBe(400);
    expect((await post(id+'/reviewer',{receiptId,reviewerAgentId:a.id,authorize:true})).status).toBe(409);
    expect((await post(id+'/reviewer',{receiptId,reviewerAgentId:replacement.id,authorize:true})).status).toBe(200);
    expect(current()).toMatchObject({receipt_message_id:receiptId, reviewer_agent_id:replacement.id, auto_review:0, relay_state:'ready'});
    expect(app.repo.finishRelayReview(task.id,interruptedRun,receiptId!,{report:'stale'})).toBeUndefined();
    expect((await post(id+'/relay-review',{receiptId,reviewerAgentId:b.id})).status).toBe(409);
    expect((await post(id+'/relay-review',{receiptId,reviewerAgentId:replacement.id})).status).toBe(202);
    await expect.poll(()=>current()?.relay_state).toBe('reported');
    expect(current()?.relay_report).toContain('图形未改');
    expect(fs.readFileSync(count,'utf8')).toBe('1');
    const versions = app.repo.listCommissionDeliveries(task.id);
    expect(versions).toHaveLength(1);
    expect(versions[0].review_attempts).toMatchObject([
      {reviewer_agent_id:replacement.id,status:'reported'},
      {reviewer_agent_id:b.id,status:'blocked'},
    ]);
    expect((await post(id+'/review',{receiptId,decision:'accept'})).status).toBe(200);
    const automatic = await post('',{title:'自动接棒',acceptance:'保持图形',assignee_agent_id:a.id,reviewerAgentId:b.id,autoReview:true});
    expect(automatic.status).toBe(201);
    const automaticId=(await automatic.json() as {task:TaskItem}).task.id;
    expect((await post('/'+automaticId+'/dispatch')).status).toBe(202);
    await expect.poll(()=>app!.repo.getTask(automaticId)?.relay_state).toBe('reported');
    expect(app.repo.getTask(automaticId)?.status).toBe('review');
    expect(fs.readFileSync(count,'utf8')).toBe('11');
    const out = await post('',{title:'离线自动接棒',acceptance:'保持图形',assignee_agent_id:a.id,reviewerAgentId:b.id,autoReview:true});
    const offlineId=(await out.json() as {task:TaskItem}).task.id;
    app.repo.setAgentStatus(b.id,'offline');
    expect((await post('/'+offlineId+'/dispatch')).status).toBe(202);
    await expect.poll(()=>app!.repo.getTask(offlineId)?.relay_state).toBe('blocked');
    expect(app.repo.getTask(offlineId)?.last_error).toContain('离线');

    const ref = app.uploads.saveUpload({name:'参考.png',mimeType:'image/png',base64Data:
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBugAAAAASUVORK5CYII='});
    const manual = await post('',{title:'文本复核',acceptance:'核对说明',assignee_agent_id:a.id,reviewerAgentId:b.id});
    const manualId=(await manual.json() as {task:TaskItem}).task.id;
    expect((await post('/'+manualId+'/deliveries',{imageIds:[ref.id],evidence:'试交图片'})).status).toBe(409);
    expect(app.repo.getTask(manualId)?.status).toBe('todo');
    expect((await post('',{title:'只有图片参考',acceptance:'核对说明',assignee_agent_id:a.id,
      reviewerAgentId:b.id,referenceImageIds:[ref.id]})).status).toBe(400);
    expect((await post('',{title:'图像自动送审',acceptance:'保持图形',assignee_agent_id:a.id,
      reviewerAgentId:b.id,autoReview:true,requiresImages:true})).status).toBe(400);

  } finally {await app?.close();fs.rmSync(dir,{recursive:true,force:true});}
},12000);
