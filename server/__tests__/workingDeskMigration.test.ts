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
  await a.close();a=undefined;
  const prev=new DatabaseSync(path.join(dir,'office.db'));
  try{prev.exec('DELETE FROM schema_version WHERE version=7; ALTER TABLE tasks DROP COLUMN auto_review;');}finally{prev.close();}
  a=await createAppServer({dataDir:dir,port:0});
  expect(a.repo.getSchemaVersion()).toBe(7);
  expect(a.repo.getTask(created.id)).toMatchObject({auto_review:0,revision_feedback:'旧意见'});
  expect(a.repo.listCommissionDeliveries(created.id)).toMatchObject([{receipt_id:delivery.receipt_message_id,decision:'revise',pins,images:[{id:image.id}]}]);
  expect(a.uploads.readUploadFile(image.id)?.buffer.length).toBeGreaterThan(0);
 } finally{await a?.close();fs.rmSync(dir,{recursive:true,force:true});}
});
