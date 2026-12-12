import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAppServer } from '../index.ts';
import { collectCommissionImages, createCommissionImageDrop, removeCommissionImageDrop } from '../engine/commissionImageDrop.ts';
import { UploadManager } from '../engine/uploads.ts';
import type { TaskItem } from '../../shared/types.ts';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBugAAAAASUVORK5CYII=';
describe('Local CLI image delivery', () => {
  it('accepts only ordinary images in the run folder', () => {
    const drop = createCommissionImageDrop();
    const uploads = new UploadManager(':memory:');
    try {
      fs.writeFileSync(path.join(drop,'成品.png'),Buffer.from(PNG,'base64'));
      fs.writeFileSync(path.join(drop,'invalid.png'),'Not an image');
      for (const names of [[], ['missing.png'], ['/absolute.png'], ['../other.png'], ['成品.png','成品.png'], ['invalid.png']]) {
        expect(() => collectCommissionImages(drop,names,uploads)).toThrow();
      }
      if (process.platform !== 'win32') {
        fs.symlinkSync(path.join(drop,'成品.png'),path.join(drop,'link.png'));
        expect(() => collectCommissionImages(drop,['link.png'],uploads)).toThrow();
      }
      const [image] = collectCommissionImages(drop,['成品.png'],uploads);
      expect(image).toMatchObject({name:'成品.png',mimeType:'image/png'});
    } finally { removeCommissionImageDrop(drop); }
  });

  it('requires a real file before review, then stores the agent image and removes the scratch copy', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-cli-image-test-'));
    const app = await createAppServer({ dataDir: dir, port: 0 });
    try {
      const script = path.join(dir, 'fixture.mjs');
      const captured = path.join(dir,'last-drop.txt');
      fs.writeFileSync(script, `import fs from 'node:fs'; import path from 'node:path';
let s='';process.stdin.on('data', d=>s+=d);process.stdin.on('end',()=>{
 const drop=s.match(/本次图片交付目录为 (.*?) 。/)?.[1];
 if (!drop) process.exit(9);
 fs.writeFileSync(${JSON.stringify(captured)},drop);
 if (s.includes('实际生成')) fs.writeFileSync(path.join(drop,'成品.png'),Buffer.from(${JSON.stringify(PNG)},'base64'));
 console.log('OFFICE_RECEIPT: '+JSON.stringify({kind:'deliver',evidence:'已按要求制作。',files:['成品.png']}));
});`);
      const agent = app.repo.createAgent({name:'本地制图',department_id:'dept-design',color:'#315645',
        adapter_type:'local_cli',config:{cliPreset:'custom',cliCommand:process.execPath,cliArgs:[script]}});
      const base = `http://127.0.0.1:${app.port}/api/tasks`;
      const req=(suffix:string,body?:unknown,method='POST')=>fetch(base+suffix,{method,
        headers:{'content-type':'application/json'},body:body ? JSON.stringify(body) : undefined});
      const {task}=await (await req('',{ title:'图片测试', acceptance:'交 PNG', requiresImages:true,
        assignee_agent_id:agent.id})).json() as {task:TaskItem};
      const id='/'+task.id;
      expect((await req(id+'/dispatch')).status).toBe(202);
      await expect.poll(()=>app.repo.getTask(task.id)?.waiting_for,{timeout:5000}).toContain('交付图缺失');
      expect(app.repo.getTask(task.id)?.status).toBe('todo');
      expect(app.repo.listCommissionDeliveries(task.id)).toEqual([]);
      const firstDrop=fs.readFileSync(captured,'utf8');
      await expect.poll(()=>fs.existsSync(firstDrop),{timeout:5000}).toBe(false);
      await req(id,{description:'实际生成'},'PATCH');
      expect((await req(id+'/dispatch')).status).toBe(202);
      await expect.poll(()=>app.repo.getTask(task.id)?.status,{timeout:5000}).toBe('review');
      const [latest]=app.repo.listCommissionDeliveries(task.id);
      expect(latest).toMatchObject({origin:'agent',images:[{name:'成品.png',isImage:true}]});
      const image=await fetch(`http://127.0.0.1:${app.port}${latest.images![0].url}`);
      expect(image.status).toBe(200);
      const secondDrop=fs.readFileSync(captured,'utf8');
      expect(secondDrop).not.toBe(firstDrop);
      await expect.poll(()=>fs.existsSync(secondDrop),{timeout:5000}).toBe(false);
    } finally { await app.close();fs.rmSync(dir,{recursive:true,force:true}); }
  });
});
