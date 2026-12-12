// The connection screen reports observed state, never inferred quota.
function renderConnectionCard(c, e, btn){
 const s={
  verified:['实跑验证','已经收到一次真实任务的成果。','ready'],
  connected:['登录已确认','兼容检查已通过；还没有收到真实成果。','neutral'],
  detected:['检测到 CLI','已找到工具，先检查版本和本机登录。','neutral'],
  missing:['未检测到','安装对应工具后，回到这里检查连接。','attention'],
  auth_required:['需要登录','请在原工具完成订阅登录，再回来检查。','attention'],
  timeout:['检查未确认','本次检查超时；不能据此判断登录状态。','attention'],
  failed:['上次未跑通','展开诊断再决定是否重试。不会自动重跑。','attention'],
  incompatible:['版本不兼容','更新工具后，再检查是否支持安全运行所需的命令。','attention'],
  blocked:['暂未开放','可以检查状态；此版本不会向该工具派单。','attention']
 }[c.state]??['未验证','检查连接，确认当前状态。','neutral'];
 const demo=c.id==='demo', name=demo?'本地示例':String(c.label), type=demo?'本机演示':'执行工具';
 const auth=c.auth?'<span>'+e(c.auth)+'</span>':'';
 return '<article class="sheet link-card"><div class="link-top"><div class="link-mark" aria-hidden="true">'+(demo?'✳':c.id==='codex'?'C':'Cl')+'</div><div><p class="link-kicker">'+type+'</p><h2>'+e(name)+'</h2></div><span class="link-state '+(demo?'neutral':s[2])+'">'+(demo?'不调用模型':s[0])+'</span></div><p class="link-lede">'+(demo?'体验派单、看成果和交接，不需要登录或密钥。':s[1])+'</p>'+(auth?'<div class="link-meta">'+auth+'</div>':'')+(!demo&&c.detail?'<details class="link-diagnostics"><summary>查看诊断</summary><p>'+e(c.detail)+'</p></details>':'')+'<div class="link-actions">'+(demo?btn('demo','试一张示例单'):btn('probe',/timeout|failed/.test(c.state)?'重新检查':'检查连接',c.id))+(demo?'':'<span>用量和额度以服务商为准</span>')+'</div></article>';
}
