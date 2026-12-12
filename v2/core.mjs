import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, closeSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
export function createCore(dir) {
 mkdirSync(dir,{recursive:true,mode:0o700});
 const path=join(dir,'desk-v2.sqlite');closeSync(openSync(path,'a',0o600));
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,projectId TEXT NOT NULL REFERENCES projects(id),title TEXT NOT NULL,brief TEXT NOT NULL,runner TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'open',sourceVersionId TEXT REFERENCES versions(id),attachments TEXT NOT NULL DEFAULT '[]');
 CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,taskId TEXT NOT NULL REFERENCES tasks(id),state TEXT NOT NULL,error TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS one_live_run ON runs(taskId) WHERE state='running';
 CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY,taskId TEXT NOT NULL REFERENCES tasks(id),runId TEXT NOT NULL UNIQUE REFERENCES runs(id),number INTEGER NOT NULL,decision TEXT,note TEXT,UNIQUE(taskId,number));
 CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,versionId TEXT NOT NULL REFERENCES versions(id),name TEXT NOT NULL,mime TEXT NOT NULL,bytes BLOB NOT NULL);
 CREATE TRIGGER IF NOT EXISTS immutable_files BEFORE UPDATE ON files BEGIN SELECT RAISE(ABORT,'Artifact bytes and metadata are immutable'); END;
 CREATE TRIGGER IF NOT EXISTS immutable_version BEFORE UPDATE OF id,taskId,runId,number ON versions BEGIN SELECT RAISE(ABORT,'Artifact version identity is immutable'); END;`);
 const one=(q,...a)=>db.prepare(q).get(...a),all=(q,...a)=>db.prepare(q).all(...a),run=(q,...a)=>db.prepare(q).run(...a);
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}};
 const need=(ok,message,status=409)=>{if(!ok){const e=new Error(message);e.status=status;throw e;}};
 const str=(s,max,label)=>{need(typeof s==='string'&&s.trim()&&s.length<=max,label+'填写有误',400);return s.trim();};
 const taskBy=id=>{const t=typeof id==='string'&&one('SELECT * FROM tasks WHERE id=?',id);need(t,'任务不存在',404);return {...t,attachments:JSON.parse(t.attachments)};};
 const version=v=>({...v,files:all('SELECT id,name,mime FROM files WHERE versionId=? ORDER BY rowid',v.id).map(f=>({...f,url:'/api/file/'+f.id}))});
 const versionBy=id=>{const v=typeof id==='string'&&one('SELECT * FROM versions WHERE id=?',id);need(v,'版本不存在',404);return version(v);};
 const active=id=>{const r=one('SELECT * FROM runs WHERE id=?',id);need(r?.state==='running','本次执行已结束');return r;};
 tx(()=>{run("UPDATE tasks SET state='blocked' WHERE id IN (SELECT taskId FROM runs WHERE state='running')");run("UPDATE runs SET state='interrupted',error='上次执行中断；未自动重跑。' WHERE state='running'");});
 return {
  state(){return {projects:all('SELECT * FROM projects ORDER BY rowid'),tasks:all('SELECT * FROM tasks ORDER BY rowid').map(({attachments,...t})=>({...t,attachments:JSON.parse(attachments).map(({name,mime})=>({name,mime}))})),runs:all('SELECT * FROM runs ORDER BY rowid'),versions:all('SELECT * FROM versions ORDER BY rowid').map(version)};},
  project(name){const p={id:randomUUID(),name:str(name,200,'项目名')};run('INSERT INTO projects VALUES (?,?)',p.id,p.name);return p;},
  task({projectId,title,brief,runner,sourceVersionId=null,attachments=[]}){return tx(()=>{
   need(typeof projectId==='string'&&one('SELECT id FROM projects WHERE id=?',projectId),'项目不存在',404);
   if(sourceVersionId!==null){need(typeof sourceVersionId==='string'&&one('SELECT tasks.projectId FROM versions JOIN tasks ON tasks.id=versions.taskId WHERE versions.id=?',sourceVersionId)?.projectId===projectId,'来源版本不属于这个项目');}
   need(Array.isArray(attachments)&&attachments.length<=4,'附件数量超限',400);
   const t={id:randomUUID(),projectId,title:str(title,200,'标题'),brief:str(brief,20000,'任务说明'),runner:str(runner,100,'执行工具'),state:'open',sourceVersionId,attachments};
   run('INSERT INTO tasks VALUES (?,?,?,?,?,?,?,?)',t.id,t.projectId,t.title,t.brief,t.runner,t.state,sourceVersionId,JSON.stringify(attachments));return t;
  });},
  start(taskId){return tx(()=>{const task=taskBy(taskId);need(['open','blocked'].includes(task.state),'当前状态不能再次派出');
   const id=randomUUID(), latest=one('SELECT * FROM versions WHERE taskId=? ORDER BY number DESC LIMIT 1',taskId);
   run("INSERT INTO runs(id,taskId,state) VALUES (?,?,'running')",id,taskId);run("UPDATE tasks SET state='running' WHERE id=?",taskId);
   return {id,task:{...task,state:'running'},source:task.sourceVersionId?versionBy(task.sourceVersionId):null,previous:latest?.decision==='revise'?version(latest):null};
  });},
  finish(id,files){return tx(()=>{const {taskId}=active(id);need(files.length>0&&files.length<=20,'没有可收取的成果');
   const number=one('SELECT COALESCE(MAX(number),0)+1 AS n FROM versions WHERE taskId=?',taskId).n;
   const versionId=randomUUID();run('INSERT INTO versions(id,taskId,runId,number) VALUES (?,?,?,?)',versionId,taskId,id,number);
   let size=0;for(const f of files){const name=str(f.name,220,'文件名'),mime=str(f.mime,100,'文件格式');need(!name.includes('/')&&!name.includes(String.fromCharCode(92))&&![...name].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127)&&name!=='.'&&name!=='..','文件名不受支持');need(/^[\w.+-]+\/[\w.+-]+$/.test(mime)&&Buffer.isBuffer(f.bytes),'文件格式不受支持');size+=f.bytes.length;need(size<=20*1024*1024,'成果超过上限');run('INSERT INTO files VALUES (?,?,?,?,?)',randomUUID(),versionId,name,mime,f.bytes);}
   run("UPDATE runs SET state='finished' WHERE id=?",id);run("UPDATE tasks SET state='review' WHERE id=?",taskId);return versionBy(versionId);
  });},
  fail(id,error){return tx(()=>{const {taskId}=active(id);run("UPDATE runs SET state='failed',error=? WHERE id=?",String(error??'执行失败').slice(0,240),id);run("UPDATE tasks SET state='blocked' WHERE id=?",taskId);});},
  decide(id,decision,note=''){return tx(()=>{need(['accept','revise'].includes(decision),'未知验收动作',400);need(typeof note==='string'&&note.length<=1200&&(decision!=='revise'||note.trim()),'请写明需要改什么，最多 1200 字',400);
   const v=versionBy(id);need(v.decision===null&&taskBy(v.taskId).state==='review'&&one('SELECT MAX(number) n FROM versions WHERE taskId=?',v.taskId).n===v.number,'只能处理当前待验收版本');
   run('UPDATE versions SET decision=?,note=? WHERE id=?',decision,note,id);run('UPDATE tasks SET state=? WHERE id=?',decision==='accept'?'accepted':'open',v.taskId);return versionBy(id);
  });},
  file(id){const f=one('SELECT name,mime,bytes FROM files WHERE id=?',id);return f?{...f,bytes:Buffer.from(f.bytes)}:undefined;},
  close(){db.close();}
 };
}
