import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect,it } from 'vitest';
import { createAppServer } from '../index.ts';

it('upgrades a previous desk database and keeps the version, image, pin and human rejection', async ()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ao-migration-'));
 let a: Awaited<ReturnType<typeof createAppServer>>|undefined;
 try {
  a=await createAppServer({dataDir:dir,port:0});
  const created=a.repo.createTask({title:'旧项目',acceptance:'保留图形'});
  const image=a.uploads.saveUpload({name:'旧封面.png',mimeType:'image/png',base64Data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBugAAAAASUVORK5CYII='});
  const delivery=a.repo.submitCommissionImages(created.id,[image],'旧版')!;
  const pins=[{imageId:image.id,x:.4,y:.3,note:'旧定位'}];
  a.repo.reviewCommission(created.id,delivery.receipt_message_id!,'revise','旧意见',pins);
  const maker=a.repo.createAgent({name:'Legacy maker',department_id:'dept-eng',color:'#334455',adapter_type:'mock',config:{}});
  const reviewer=a.repo.createAgent({name:'Legacy reviewer',department_id:'dept-eng',color:'#334455',adapter_type:'mock',config:{}});
  const withReview=a.repo.createTask({title:'历史复核',acceptance:'核对图形',assignee_agent_id:maker.id,reviewer_agent_id:reviewer.id});
  const previousDelivery=a.repo.submitCommissionImages(withReview.id,[image],'以前的结果')!;
  const previousReceipt=previousDelivery.receipt_message_id!;
  expect(a.repo.claimRelayReview(withReview.id,previousReceipt,'legacy-review-run')).toBeTruthy();
  expect(a.repo.finishRelayReview(withReview.id,'legacy-review-run',previousReceipt,{report:'迁移前复核意见'})).toBeTruthy();
  await a.close();a=undefined;
  const prev=new DatabaseSync(path.join(dir,'office.db'));
  try{prev.exec('DROP TABLE commission_review_attempts; DELETE FROM schema_version WHERE version>=7; ALTER TABLE tasks DROP COLUMN auto_review;');}finally{prev.close();}
  a=await createAppServer({dataDir:dir,port:0});
  expect(a.repo.getSchemaVersion()).toBe(8);
  expect(a.repo.getTask(created.id)).toMatchObject({auto_review:0,revision_feedback:'旧意见'});
  expect(a.repo.listCommissionDeliveries(created.id)).toMatchObject([{receipt_id:delivery.receipt_message_id,decision:'revise',pins,images:[{id:image.id}]}]);
  expect(a.repo.listCommissionDeliveries(withReview.id)).toMatchObject([{receipt_id:previousReceipt,
    review_attempts:[{reviewer_agent_id:reviewer.id,status:'reported',report:'迁移前复核意见'}]}]);
  expect(a.uploads.readUploadFile(image.id)?.buffer.length).toBeGreaterThan(0);
 } finally{await a?.close();fs.rmSync(dir,{recursive:true,force:true});}
});
