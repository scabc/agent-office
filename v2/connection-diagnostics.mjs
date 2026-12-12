// Only fixed strings leave this module. Provider stderr may contain secrets.
export function classifyCodexFailure(stderr=''){
 const s=String(stderr);
 if(/read-only file system|failed to initialize.{0,60}app-server|sandbox.{0,60}(unavailable|operation not permitted)|bubblewrap/i.test(s))return {state:'failed',detail:'本机运行环境阻止了 Codex 的启动或隔离。保持现有权限；该次任务没有交付。'};
 if(/unauthorized|\b401\b|token.{0,36}(expired|invalid)|not logged in/i.test(s))return {state:'auth_required',detail:'原工具授权未通过。请在 Codex 完成订阅登录，再检查连接。'};
 if(/usage limit|rate limit|\b429\b/i.test(s))return {state:'failed',detail:'服务返回用量或速率限制。请到原工具核对；本应用不显示估算额度。'};
 if(/model.{0,50}(unavailable|not found|not supported)/i.test(s))return {state:'failed',detail:'所选账户当前无法使用模型。请在原工具核对可用模型。'};
 if(/unexpected argument|unknown (option|feature)|unrecognized (option|feature)/i.test(s))return {state:'incompatible',detail:'原生 CLI 命令不兼容。更新后再检查，应用不会放宽执行限制。'};
 if(/connection (refused|reset)|network error|failed to connect|econnrefused|timed out|dns/i.test(s))return {state:'failed',detail:'服务网络未完成。确认连接后再手动重试。'};
 return {state:'failed',detail:'执行未交付，原因未确认。请检查原工具；不会自动重试。'};
}
export function codexAuth(output,code){
 if(code===0&&/logged in using chatgpt/i.test(output))return {ok:true,label:'ChatGPT 已登录'};
 if(/api key/i.test(output))return {ok:false,label:'API 密钥模式（本版不使用）'};
 if(/not logged in|login required/i.test(output))return {ok:false,label:'未登录'};
 return {ok:false,label:'登录未确认'};
}
