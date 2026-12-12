import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync, mkdtempSync, mkdirSync, openSync, closeSync, writeFileSync, unlinkSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore } from './core.mjs';
import { createRunners } from './runners.mjs';
const MAX = 12 * 1024 * 1024;
const formats = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp','text/plain':'txt','text/markdown':'md','application/pdf':'pdf'};
const testMode = process.argv.includes('--demo');
const data = testMode ? mkdtempSync(join(tmpdir(),'office-v2-demo-')) : (process.env.AGENT_OFFICE_V2_DIR || join(homedir(),'.agent-office-v2'));
mkdirSync(data,{mode:0o700,recursive:true});
const lock=join(data,'.instance.lock');
for(let attempt=0;;attempt++){
 try{const fd=openSync(lock,'wx',0o600);try{writeFileSync(fd,String(process.pid));}finally{closeSync(fd);}break;}
 catch(err){
  if(err.code!=='EEXIST'||attempt>0)throw err;
  let owner;try{owner=Number(readFileSync(lock,'utf8'));}catch{throw Error('V2 工作区锁不可读取');}
  // Do not remove a lock while another process may still be initializing it.
  if(!Number.isInteger(owner)||owner<2)throw Error('V2 工作区正在打开；请先关闭另一个实例');
  try{process.kill(owner,0);}catch(e){if(e.code==='ESRCH'){unlinkSync(lock);continue;}throw e;}
  throw Error('同一个 V2 工作区已经打开，请使用现有窗口。');
 }
}
process.once('exit',()=>{try{if(readFileSync(lock,'utf8')===String(process.pid))unlinkSync(lock);if(testMode)rmSync(data,{recursive:true,force:true});}catch{}});
const core = createCore(data), runners = createRunners(), listeners = new Map();
const token = randomBytes(28).toString('hex');
let viewers = true, demoBusy = false, loopback = '';
const ui = readFileSync(new URL('./ui.html',import.meta.url),'utf8');
const optionalAssets = new Map([['/connections.js',['./connections.js','text/javascript']],['/ui.js',['./ui.js','text/javascript']],['/ui.css',['./ui.css','text/css']]]);
function send(res,c,data){res.writeHead(c,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}
function userError(text, status=400){const e=new Error(text);e.status=status;return e;}
function attachment(x){
 if(!x || typeof x.name!=='string' || !/^[^/\\\u0000-\u001f]{1,100}$/.test(x.name) || !Object.hasOwn(formats,x.mime) || typeof x.data!=='string' || !/^[a-z\d+/]+={0,2}$/i.test(x.data))throw userError('有无法读取的附件');
 const bytes=Buffer.from(x.data,'base64');
 if(!bytes.length || bytes.length>2*1024*1024)throw userError('附件单张最多 2 MB');
 const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 const jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const webp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
 const pdf=bytes.toString('ascii',0,5)==='%PDF-';
 if((x.mime==='image/png'&&!png)||(x.mime==='image/jpeg'&&!jpg)||(x.mime==='image/webp'&&!webp)||(x.mime==='application/pdf'&&!pdf))throw userError('附件格式与内容不符');
 return {name:x.name,mime:x.mime,data:bytes.toString('base64')};
}
async function parse(req){if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw userError('仅接受 JSON');
 let size=0;const chunks=[];for await(const b of req){ size+=b.length;if(size>MAX)throw userError('请求太大',413);chunks.push(b);}
 try{const x=JSON.parse(Buffer.concat(chunks).toString());if(!x||typeof x!=='object'||Array.isArray(x))throw Error();return x;}catch{throw userError('请求格式不正确');}}
async function start(taskId){
 const t=core.state().tasks.find(x=>x.id===taskId);
 if(!t)throw userError('未找到任务',404);
 const c=runners.connections().find(x=>x.id===t.runner);
 if(!c|| !['connected','verified'].includes(c.state))throw userError('请先在「连接」完成验证；工具未达到可运行状态',409);
 const run=core.start(taskId), cancel=new AbortController();
 listeners.set(run.id,cancel);
 void (async()=>{
  try{
   const inputs=[...(run.task.attachments||[]).map(a=>({...a,bytes:Buffer.from(a.data,'base64')})),...(run.source?.files||[]).map(f=>core.file(f.id)),...(run.previous?.files||[]).map(f=>core.file(f.id))];
   if(inputs.some(v=>!v))throw userError('输入附件缺失，没有执行');
   const files=await runners.run({runner:t.runner,title:t.title,brief:run.task.brief+(run.previous?'\n\n返工要求：'+run.previous.note:''),inputs,signal:cancel.signal});
   if(cancel.signal.aborted)throw userError('已取消；没有交付');
   if(!files?.length)throw userError('执行结束，但没有可收取的成果');
   core.finish(run.id,files);
  }catch(e){try{core.fail(run.id,cancel.signal.aborted?'已取消；未自动重跑':(e.status?e.message:String(e.message||'执行失败').slice(0,180)));}catch{}}
  finally{listeners.delete(run.id);}
 })();
 return run.id;
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cache-Control','no-store');res.setHeader('X-Frame-Options','DENY');
 if(req.headers.host!==loopback){send(res,403,{error:'仅限本机访问'});return}
 const p=new URL(req.url,'http://'+loopback).pathname;
 try {
  if(req.method==='GET'&&p==='/'){
   res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'");
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
   res.end(ui.replace(/<head([^>]*)>/i, '<head$1><meta name="ao-token" content="'+token+'"><script>window.AO_TOKEN="'+token+'"</script>'));
   return;
  }
  if(req.method==='GET'&&optionalAssets.has(p)){
   const [f,type]=optionalAssets.get(p);const content=readFileSync(new URL(f,import.meta.url));res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});res.end(content);return;
  }
  if(req.method==='GET'&&p==='/api/state'){send(res,200,{...core.state(),connections:runners.connections(),viewers});return}
  if(req.method==='GET'&&/^\/api\/file\/[a-f0-9-]{36}$/i.test(p)){
   const f=core.file(p.split('/').at(-1));if(!f)throw userError('文件不存在',404);
   const isImage=['image/png','image/jpeg','image/webp'].includes(f.mime);
   const inline=isImage && !new URL(req.url,'http://'+loopback).searchParams.has('download');
   const textual=['text/plain','text/markdown'].includes(f.mime);
   res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
   res.writeHead(200,{'Content-Type':inline?f.mime:textual?'text/plain; charset=utf-8':'application/octet-stream','Content-Disposition':(inline||textual&&!req.url.includes('?download')?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(f.name).replace(/['()]/g,c=>'%'+c.charCodeAt(0).toString(16))});
   res.end(f.bytes);return;
  }
  if(req.method!=='POST'||!p.startsWith('/api/'))throw userError('找不到这个页面',404);
  const sameOrigin=req.headers.origin==='http://'+loopback||((!req.headers.origin||req.headers.origin==='null')&&req.headers['sec-fetch-site']==='same-origin');
  if(!sameOrigin||req.headers['x-ao-token']!==token)throw userError('本机页面验证失败；请刷新工作台',403);
  const b=await parse(req);let out={};
  if(p==='/api/project')out={id:core.project(b.name).id};
  else if(p==='/api/task'){
    if(b.attachments!==undefined&&(!Array.isArray(b.attachments)||b.attachments.length>4))throw userError('每单最多附 4 个文件');
    if(!runners.connections().some(x=>x.id===b.runner))throw userError('请选择有效的执行工具');
    out={id:core.task({...b,attachments:(b.attachments||[]).map(attachment)}).id};
  }
  else if(p==='/api/run'){
   const task=core.state().tasks.find(t=>t.id===b.taskId);
   if(task?.runner!=='demo'&&b.approved!==true)throw userError('请确认将本单资料发送给此工具',403);
   out={id:await start(b.taskId)};
  }
  else if(p==='/api/cancel'){
   const x=listeners.get(b.runId);if(!x)throw userError('执行已经结束或不可取消',409);x.abort();
  }
  else if(p==='/api/decision')core.decide(b.versionId,b.decision,b.note);
  else if(p==='/api/probe')out={connection:await runners.probe(b.id)};
  else if(p==='/api/viewers'){if(typeof b.enabled!=='boolean')throw userError('选项无效');viewers=b.enabled;}
  else if(p==='/api/demo'){
    if(demoBusy)throw userError('示例正在准备',409);demoBusy=true;
    try{
      const project=core.project('潮汐书店 · 免密钥示例');
      const t=core.task({projectId:project.id,title:'整理小型书店的参考方向',brief:'写一份带来源的参考简报，交给下一位做可点击草案。',runner:'demo'});
      await start(t.id);out={id:project.id};
    }finally{demoBusy=false}
  }
  else throw userError('操作不存在',404);
  send(res,200,{ok:true,...out});
 }catch(e){const status=e.status||400;send(res,status,{error:String(e.message||'操作失败').slice(0,240)});}
});
server.listen(Number(process.env.AGENT_OFFICE_V2_PORT||0),'127.0.0.1',()=>{
 loopback='127.0.0.1:'+server.address().port;
 console.log('Agent Office V2 · http://'+loopback);
});
function stop(){for(const l of listeners.values())l.abort();server.close(()=>{if(!listeners.size)core.close();});}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
