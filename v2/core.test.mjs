import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore } from './core.mjs';
import { createRunners } from './runners.mjs';
test('versions, selected-source handoff, revision and interrupted restart are separate',async()=>{
 const d=mkdtempSync(join(tmpdir(),'office-core-test-'));let core=createCore(d);
 try{
  const {id:projectId}=core.project('项目'), {id:other}=core.project('另一项目');
  const create=(title,extra={})=>core.task({projectId,title,brief:'same brief',runner:'demo',...extra});
  const a=create('A');const initial=core.start(a.id);
  assert.throws(()=>core.start(a.id),/不能/);
  const file=(s)=>[{name:'参考.md',mime:'text/markdown',bytes:Buffer.from(s)}];
  const v1=core.finish(initial.id,file('first'));
  const b=create('B',{sourceVersionId:v1.id});
  assert.throws(()=>create('C',{projectId:other,sourceVersionId:v1.id}),/不属于/);
  core.decide(v1.id,'revise','局部修改');const revision=core.start(a.id);
  assert.equal(revision.previous.note,'局部修改');
  const v2=core.finish(revision.id,file('second'));
  assert.throws(()=>core.decide(v1.id,'accept'),/当前/);
  core.decide(v2.id,'accept');
  const next=core.start(b.id);assert.equal(next.source.id,v1.id);
  assert.equal(core.file(next.source.files[0].id).bytes.toString(),'first');
  core.close();core=createCore(d);const state=core.state();
  assert.equal(state.tasks.find(t=>t.id===b.id).state,'blocked');
  assert.equal(state.runs.find(t=>t.id===next.id).state,'interrupted');
  assert.throws(()=>core.finish(next.id,file('stale')),/结束/);
  assert.equal(core.state().versions.length,2);
 }finally{core.close();rmSync(d,{recursive:true,force:true});}
});
test('demo reports no real inference and retains selected attachment names',async()=>{
 const runners=createRunners(), result=await runners.run({runner:'demo',title:'第二棒',brief:'制作草案',inputs:[{name:'选定版-01.md'}]});
 assert.match(result[0].bytes.toString(),/没有调用模型/);
 assert.match(result[0].bytes.toString(),/选定版-01/);
 await assert.rejects(runners.run({runner:'claude'}),/未开放/);
});

test('CLI diagnostics do not expose raw output or confuse API key auth with subscription',async()=>{
 const {classifyCodexFailure,codexAuth}=await import('./connection-diagnostics.mjs');
 const secret='secret string in stderr';
 const x=classifyCodexFailure('app-server: Read-only file system '+secret);
 assert.match(x.detail,/本机运行环境/);
 assert.ok(!JSON.stringify(x).includes(secret));
 assert.equal(codexAuth('Logged in using an API key',0).ok,false);
 assert.equal(codexAuth('Logged in using ChatGPT',0).ok,true);
 assert.equal(codexAuth('Logged in using ChatGPT',1).ok,false);
});
