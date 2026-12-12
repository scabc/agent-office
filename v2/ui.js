'use strict';
const q=s=>document.querySelector(s), e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tabs={projects:'项目',inbox:'收件箱',connections:'连接'};
const status={open:'待运行',running:'运行中',review:'待验收',accepted:'已验收',blocked:'待处理',accept:'已验收',revise:'已退回',verified:'已实测',connected:'已连接 · 待实测',detected:'检测到',missing:'未发现',finished:'执行完成',interrupted:'执行中断'};
let state,page='projects',project='',source='',busy=false,poll=null,focus=null,dirty=false, selectedVersion=null, composing=false, addingProject=false;
const msg=s=>{q('#notice').textContent=s;};
async function api(path,data){const r=await fetch('/api/'+path,data===undefined?undefined:{method:'POST',headers:{'content-type':'application/json','x-ao-token':window.AO_TOKEN},body:JSON.stringify(data)});const j=await r.json();if(!r.ok)throw Error(j.error||'操作没有完成');return j;}
function btn(a,title,value='',cls=''){return '<button type="button" class="'+cls+'" data-act="'+a+'" data-value="'+e(value)+'">'+title+'</button>';}
function hero(n,h,p,a=''){return '<div class="hero"><div><div class="eyebrow">'+n+'</div><h1>'+h+'</h1><p>'+p+'</p></div>'+a+'</div>';}
const chip=s=>'<span class="chip">'+e(status[s]||s||'待验收')+'</span>';
const taskBy=id=>state.tasks.find(t=>t.id===id);
function file(f){
 if(!/^\/api\/file\/[a-f0-9-]{36}$/i.test(f.url))return '';
 const text=/^text\/(plain|markdown)$/.test(f.mime), image=/^image\/(png|jpeg|webp)$/.test(f.mime), url=e(f.url);
 return '<section class="file"><div class="row split"><strong>'+e(f.name)+'</strong><a href="'+url+'?download" download>下载原件</a></div>'+(state.viewers?(image?'<img class="preview" src="'+url+'" alt="'+e(f.name)+'">':text?'<details open><summary>成果预览</summary><div class="document" data-document="'+url+'" data-format="'+e(f.mime)+'">正在读取…</div></details>':''):'')+'</section>';
}
function version(v){
 const t=taskBy(v.taskId), label=e(t?.title), review=t?.state==='review'&&!v.decision;
 return '<article class="sheet stack" data-version="'+e(v.id)+'"><div class="row split"><div><div class="index">ARTIFACT / '+String(v.number).padStart(2,'0')+'</div><h3>'+label+'</h3></div>'+chip(v.decision)+'</div>'+v.files.map(file).join('')+(v.note?'<p class="cue">返工要求：'+e(v.note)+'</p>':'')+(review?'<form data-form="decision" data-id="'+e(v.id)+'"><label>返工备注<textarea name="note" placeholder="只说明哪一处需要改"></textarea></label><div class="row"><button class="primary" value="accept">验收通过</button><button value="revise">退回修改</button></div></form>':'')+'<div>'+btn('handoff','交给下一棒 · 版本 '+e(v.number),v.id)+'</div></article>';
}
const rFor=t=>state.runs.filter(r=>r.taskId===t.id).at(-1);
function task(t){const run=rFor(t), src=state.versions.find(v=>v.id===t.sourceVersionId);return '<article class="sheet stack"><div class="row split"><h3>'+e(t.title)+'</h3>'+chip(t.state)+'</div><div class="brief">'+e(t.brief)+'</div><small>'+e(state.connections.find(c=>c.id===t.runner)?.label||t.runner)+(src?' · 接续「'+e(taskBy(src.taskId)?.title)+'」V'+src.number:'')+'</small>'+(run?.error?'<div class="cue">'+e(run.error)+'</div>':'')+'<div class="row">'+(['open','blocked'].includes(t.state)?btn('run',t.state==='blocked'?'确认后重试':'运行任务',t.id,'primary'):'')+(t.state==='running'?btn('cancel','取消',run?.id):'')+'</div></article>';}
function draw(){
 dirty=false;
 q('nav').innerHTML=Object.entries(tabs).map(([k,v])=>'<button type="button" data-act="tab" data-value="'+k+'" '+(k===page?'aria-current="page"':'')+'>'+v+'</button>').join('');
 const p=state.projects.find(p=>p.id===project), tasks=state.tasks.filter(t=>t.projectId===project), vs=[...state.versions].reverse();
 let h='';
 if(page==='connections'){
  h=hero('03 / CONNECTIONS','连接','先检查已有登录。不读取订阅凭据，也不估算额度。')+'<div class="grid"><div class="stack">'+state.connections.map(c=>'<article class="sheet stack"><div class="row split"><h3>'+e(c.label)+'</h3>'+chip(c.state)+'</div><p>'+e(c.detail)+'</p><div>'+btn('probe','检查连接',c.id)+'</div></article>').join('')+'</div><aside class="sheet stack"><h2>内置成果视图</h2><p>关闭后，原件仍能下载、验收和交接。</p><div>'+btn('viewer',state.viewers?'关闭内置预览':'开启内置预览')+'</div></aside></div>';
 }else if(page==='inbox'){
  const pending=vs.filter(v=>taskBy(v.taskId)?.state==='review'&&!v.decision), blocked=state.tasks.filter(t=>t.state==='blocked');
  h=hero('02 / INBOX','收件箱','只处理要你验收的成果和没跑完的任务。')+'<div class="grid"><section class="stack"><h2 class="group">待验收 '+pending.length+'</h2>'+(pending.map(version).join('')||'<p class="empty">暂时没有待验收的成果。</p>')+'</section><section class="stack"><h2 class="group">需要处理 '+blocked.length+'</h2>'+(blocked.map(task).join('')||'<p class="empty">没有卡住的任务。</p>')+'</section></div>';
 }else{
  const refs=vs.filter(v=>taskBy(v.taskId)?.projectId===project), opts=state.connections.map(c=>'<option value="'+e(c.id)+'" '+(['verified','connected'].includes(c.state)?'':'disabled')+'>'+e(c.label)+' · '+e(status[c.state]||c.state)+'</option>').join('');
  const picked=refs.find(v=>v.id===selectedVersion)||refs[0];
  const runCount=tasks.filter(t=>t.state==='running').length;
  const form='<form data-form="task"><label>任务标题<input name="title" maxlength="200" required placeholder="例如：整理活动参考"></label><label>交付要求<textarea name="brief" maxlength="20000" required placeholder="写清想要的成果和不能改的部分"></textarea></label><div class="form-pair"><label>执行工具<select name="runner">'+opts+'</select></label><label>交接来源<select name="sourceVersionId"><option value="">不关联</option>'+refs.map(v=>'<option value="'+e(v.id)+'" '+(v.id===source?'selected':'')+'>'+e(taskBy(v.taskId)?.title)+' · V'+v.number+' · '+e(status[v.decision]||'待验收')+'</option>').join('')+'</select></label></div><label>参考文件 · 最多 4 个，每个 2 MB<input name="attachments" type="file" multiple accept=".png,.jpg,.jpeg,.webp,.md,.txt,.pdf"></label><small>真实运行前会告知接收方；示例不外发。</small><div class="row"><button value="run" class="primary">保存并运行</button><button value="draft">只保存</button>'+btn('dismiss','取消')+'</div></form>';
  h=hero('工作区 / 项目',p?e(p.name):'项目','',p?btn('compose','＋ 新任务','','primary'):'')+
   (!p?'<section class="start"><div><p class="eyebrow">GET STARTED</p><h2>从一张工作单开始</h2><p>把参考、交付和返工留在同一个项目里。先跑一张免密钥示例，或建立自己的项目。</p><div class="row">'+btn('demo','试一张示例单','','primary')+btn('addProject','新建项目')+'</div></div><div class="start-art" aria-hidden="true"><i></i><i></i><i></i></div></section>':'')+
   '<div class="desk"><section class="ledger stack" aria-label="项目任务"><div class="section-bar"><h2>工作记录</h2><small>'+tasks.length+' 项任务'+(runCount?' · '+runCount+' 运行中':'')+'</small></div>'+
   (composing&&p?'<section class="composer" aria-label="新任务"><h2>新任务</h2>'+form+'</section>':'')+
   (tasks.map(task).join('')||'<p class="empty">'+(p?'还没有任务。点「新任务」开始。':'这里会显示你发出的任务。')+'</p>')+'</section>'+
   '<aside class="output stack" aria-label="项目成果"><div class="section-bar"><h2>成果</h2><small>'+refs.length+' 个版本</small></div>'+
   (refs.length?'<div class="version-strip" aria-label="切换成果版本">'+refs.map(v=>btn('version',e(taskBy(v.taskId)?.title)+' · V'+v.number,v.id,v.id===picked.id?'selected':'')).join('')+'</div>'+version(picked):'<p class="empty">交付内容会出现在这里。<br>可预览、验收或交给下一棒。</p>')+'</aside></div>';

 }
 const projects=state.projects.map(x=>'<button type="button" class="project '+(x.id===project&&page==='projects'?'selected':'')+'" data-act="project" data-value="'+e(x.id)+'" title="'+e(x.name)+'">✦ <span>'+e(x.name)+'</span></button>').join('');
 q('#rail-projects').innerHTML='<div class="section-bar"><span>我的项目</span>'+btn('addProject','＋','','icon-btn')+'</div>'+projects+(addingProject?'<form data-form="project"><label>新项目名<input name="name" required maxlength="200"></label><button class="primary">创建</button></form>':'');
 q('#office-state').textContent=state.runs.filter(r=>r.state==='running').length+' 项执行中。详情见项目任务。';
 q('#view').innerHTML=h;
 if(focus){q(focus)?.focus();focus=null;}
 for(const d of document.querySelectorAll('details[open]'))d.dispatchEvent(new Event('toggle'));
}
async function update(render=true){const next=await api('state'),changed=JSON.stringify(next)!==JSON.stringify(state);state=next;if(!state.projects.some(p=>p.id===project))project=state.projects[0]?.id||'';if(render&&(render!=='poll'||changed)){const open=[...document.querySelectorAll('details[open] [data-document]')].map(x=>x.dataset.document);draw();for(const pre of document.querySelectorAll('[data-document]'))if(open.includes(pre.dataset.document))pre.parentElement.open=true;}schedule();}
function schedule(){
 clearTimeout(poll);
 if(state.runs.some(r=>r.state==='running'))poll=setTimeout(async()=>{if(busy||dirty||q('form :focus'))return schedule();try{await update('poll');}catch(x){msg(x.message);}},850);
}
async function act(fn){if(busy)return;busy=true;msg('正在处理…');try{await fn();await update();msg('');}catch(err){msg(err.message);}finally{busy=false;schedule();}}
function approved(runner,attachments=[],pinned='',taskId=''){
 if(runner==='demo')return true;
 const selected=state.versions.find(v=>v.id===pinned), prior=state.versions.filter(v=>v.taskId===taskId).at(-1);
 const lines=['将任务标题、要求和以下资料发给 '+(state.connections.find(c=>c.id===runner)?.label||runner)+' 的模型服务：',
  ...(attachments.length?['参考文件：'+attachments.map(f=>f.name).join('、')]:[]),
  ...(selected?['选定来源 V'+selected.number+'：'+selected.files.map(f=>f.name).join('、')]:[]),
  ...(prior?.decision==='revise'?['上版 V'+prior.number+'：'+prior.files.map(f=>f.name).join('、'),'返工备注：'+prior.note]:[]),
  '确认运行？'];
 return window.confirm(lines.join('\n'));
}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('[data-act]');if(!b||!state)return;
 const a=b.dataset.act,v=b.dataset.value;
 if(a==='tab'){page=v;draw();return;}
 if(a==='project'){project=v;selectedVersion=null;source='';composing=false;page='projects';draw();return;}
 if(a==='version'){selectedVersion=v;draw();return;}
 if(a==='compose'||a==='dismiss'){composing=a==='compose';if(!composing)source='';focus=composing?'form[data-form=task] input':null;draw();return;}
 if(a==='addProject'){addingProject=!addingProject;focus=addingProject?'form[data-form=project] input':null;draw();return;}
 if(a==='handoff'){const t=taskBy(state.versions.find(x=>x.id===v)?.taskId);if(!t)return;project=t.projectId;source=v;selectedVersion=v;composing=true;page='projects';focus='form[data-form=task] input';draw();return;}
 if(a==='run'){const task=taskBy(v);if(!task||!approved(task.runner,task.attachments,task.sourceVersionId,task.id))return;}
 const ops={run:()=>api('run',{taskId:v,approved:true}),cancel:()=>api('cancel',{runId:v}),demo:async()=>{const d=await api('demo',{});project=d.id;selectedVersion=null;page='projects';},probe:()=>api('probe',{id:v}),viewer:()=>api('viewers',{enabled:!state.viewers})};
 if(ops[a])act(ops[a]);
});
document.addEventListener('change',ev=>{if(ev.target.id==='project'){project=ev.target.value;source='';draw();}});
function renderDocument(el,value){
 if(el.dataset.format!=='text/markdown'){el.textContent=value;return;}
 const fragment=document.createDocumentFragment();let list=null;
 for(const line of value.split(/\r?\n/).slice(0,400)){
  if(!line.trim()){list=null;continue;}
  const item=line.match(/^[-*]\s+(.+)/);
  if(item){if(!list){list=document.createElement('ul');fragment.append(list);}const li=document.createElement('li');li.textContent=item[1];list.append(li);continue;}
  list=null;const heading=line.match(/^(#{1,6})\s+(.+)/), quote=line.match(/^>\s*(.+)/);
  const block=document.createElement(heading?(heading[1].length===1?'h4':'h5'):(quote?'blockquote':'p'));
  block.textContent=heading?heading[2]:quote?quote[1]:line;fragment.append(block);
 }
 el.replaceChildren(fragment);
}
document.addEventListener('toggle',async ev=>{
 const p=ev.target.open&&ev.target.querySelector?.('[data-document]');if(!p||p.dataset.loaded)return;
 try{const r=await fetch(p.dataset.document);if(!r.ok)throw Error();renderDocument(p,(await r.text()).slice(0,30000));p.dataset.loaded='1';}catch{p.textContent='预览未能读取，可以下载原件。';}
},true);
const to64=f=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve({name:f.name,mime:f.name.toLowerCase().endsWith('.md')?'text/markdown':(f.type||'application/octet-stream'),data:String(r.result).split(',')[1]});r.onerror=reject;r.readAsDataURL(f);});
document.addEventListener('input',ev=>{if(ev.target.closest('form'))dirty=true;});
document.addEventListener('submit',ev=>{
 const form=ev.target;if(!form.dataset.form)return;ev.preventDefault();const kind=form.dataset.form,f=new FormData(form),button=ev.submitter?.value;
 if(kind==='task'&&button==='run'&&!approved(f.get('runner'),f.getAll('attachments').filter(x=>x.name),f.get('sourceVersionId')))return;
 act(async()=>{
  if(kind==='project'){project=(await api('project',{name:f.get('name')})).id;source='';selectedVersion=null;composing=false;addingProject=false;page='projects';return;}
  if(kind==='decision'){await api('decision',{versionId:form.dataset.id,decision:button,note:f.get('note')});return;}
  const files=f.getAll('attachments').filter(x=>x.name);
  if(files.length>4||files.some(x=>x.size>2*1024*1024))throw Error('最多四个附件，每个最多 2 MB');
  const data={projectId:project,title:f.get('title'),brief:f.get('brief'),runner:f.get('runner'),attachments:await Promise.all(files.map(to64))};
  if(f.get('sourceVersionId'))data.sourceVersionId=f.get('sourceVersionId');
  const t=await api('task',data);source='';composing=false;
  if(button==='run'){try{await api('run',{taskId:t.id,approved:true});}catch(err){await update();throw Error('任务已保存。'+err.message);}}
 });
});
update().catch(x=>msg(x.message));
