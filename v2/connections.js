'use strict';
// Connection card renderer: reports observed 3-stage readiness and actionable next steps.
// Never infers subscription quota or fabricates a non-existent login flow.

function connectionMeta(c) {
  const map = {
    verified: {
      label: '实跑通过',
      tone: 'ok',
      next: '工具检测、订阅登录与真实任务试跑均已通过，可直接派单。',
    },
    connected: {
      label: '已登录 · 待实测',
      tone: 'accent',
      next: '已确认本机工具与订阅登录；首次在工作台派发文本任务后将标记为实跑通过。',
    },
    detected: {
      label: '检测到工具',
      tone: 'warn',
      next: '已发现命令行工具。点击「检查连接」核对版本兼容性与本机登录状态。',
    },
    missing: {
      label: '未检测到工具',
      tone: 'neutral',
      next: '请先在本机安装对应 CLI 工具并加入 PATH，再回来点击「检查连接」；当前仍可使用本地示例。',
    },
    auth_required: {
      label: '需要订阅登录',
      tone: 'warn',
      next: '请先在终端或原工具中完成订阅登录，完成后回到这里点击「重新检查」。',
    },
    timeout: {
      label: '检查未确认',
      tone: 'warn',
      next: '本次检查或运行超时，无法确认状态。请确认网络或原工具状态后手动「重新检查」。',
    },
    failed: {
      label: '上次未跑通',
      tone: 'danger',
      next: '不会自动重试。请展开下方诊断查看原因，处理后再手动「重新检查」。',
    },
    incompatible: {
      label: '版本不兼容',
      tone: 'danger',
      next: '当前工具版本缺少安全运行所需的隔离选项，请升级工具后再点击「重新检查」。',
    },
    blocked: {
      label: '本版暂未开放',
      tone: 'neutral',
      next: '本版仅探测状态，暂不向该工具派单；可以先用「本地示例」或「Codex CLI」。',
    },
  };
  return map[c.state] || {
    label: '未检查',
    tone: 'neutral',
    next: '点击「检查连接」核对本机可用状态。',
  };
}

function connectionSteps(c) {
  const detected = c.state !== 'missing';
  const loggedIn =
    c.state === 'connected' ||
    c.state === 'verified' ||
    /已登录/.test(String(c.auth || ''));
  const authFailed = c.state === 'auth_required';
  const verified = c.state === 'verified';
  const runFailed = c.state === 'failed';

  const versionUnconfirmed = c.state === 'timeout' || (c.state === 'blocked' && !c.auth);

  const step1 = !detected
    ? { label: '1. 检测到工具', value: '未发现', cls: 'fail' }
    : c.state === 'incompatible'
      ? { label: '1. 检测到工具', value: '版本不兼容', cls: 'warn' }
      : versionUnconfirmed
        ? { label: '1. 检测到工具', value: '待确认', cls: 'warn' }
        : { label: '1. 检测到工具', value: '已发现', cls: 'pass' };

  const step2 = !detected
    ? { label: '2. 已登录', value: '未检查', cls: '' }
    : loggedIn
      ? { label: '2. 已登录', value: c.auth || '已确认', cls: 'pass' }
      : authFailed
        ? { label: '2. 已登录', value: '需登录', cls: 'fail' }
        : { label: '2. 已登录', value: c.auth || '待确认', cls: 'warn' };

  const step3 = verified
    ? { label: '3. 实跑通过', value: '已通过', cls: 'pass' }
    : runFailed
      ? { label: '3. 实跑通过', value: '未跑通', cls: 'fail' }
      : c.state === 'blocked'
        ? { label: '3. 实跑通过', value: '暂未开放', cls: '' }
        : { label: '3. 实跑通过', value: '待实测', cls: '' };

  return [step1, step2, step3];
}

function renderConnectionCard(c, e, btn, iconHtml) {
  const isDemo = c.id === 'demo';
  if (isDemo) {
    return (
      '<article class="conn-card demo">' +
        '<div class="conn-top">' +
          '<div class="conn-id">' +
            '<div class="conn-mark" aria-hidden="true">' + iconHtml('sparkles') + '</div>' +
            '<div>' +
              '<div class="conn-kind">本机演示环境</div>' +
              '<h3 class="conn-title">本地示例</h3>' +
            '</div>' +
          '</div>' +
          '<span class="pill">免登录 · 不调用模型</span>' +
        '</div>' +
        '<p class="conn-next">无需模型密钥或终端配置，即可体验派单、查看排版简报、退回修改与指定版本接棒。示例输出为固定本地内容，不代表真实模型研究。</p>' +
        '<div class="conn-foot">' +
          '<span class="conn-footnote">随时可用 · 零外发</span>' +
          btn('demo', iconHtml('play') + '<span>试一张示例单</span>', '', 'btn btn-primary btn-sm') +
        '</div>' +
      '</article>'
    );
  }

  const meta = connectionMeta(c);
  const steps = connectionSteps(c);
  const pillCls = meta.tone === 'ok' ? 'ok' : meta.tone === 'accent' ? 'running' : meta.tone === 'warn' ? 'warn' : meta.tone === 'danger' ? 'danger' : '';
  const mark = c.id === 'codex' ? 'Cx' : c.id === 'claude' ? 'Cc' : String(c.label || '?').slice(0, 2);
  const probeLabel = /timeout|failed|incompatible|auth_required/.test(c.state) ? '重新检查' : '检查连接';

  return (
    '<article class="conn-card">' +
      '<div class="conn-top">' +
        '<div class="conn-id">' +
          '<div class="conn-mark" aria-hidden="true">' + e(mark) + '</div>' +
          '<div>' +
            '<div class="conn-kind">本机执行工具</div>' +
            '<h3 class="conn-title">' + e(c.label) + '</h3>' +
          '</div>' +
        '</div>' +
        '<span class="pill ' + pillCls + '">' + e(meta.label) + '</span>' +
      '</div>' +
      '<div class="conn-stepper" aria-label="连接准备度三步检查">' +
        steps.map(s => (
          '<div class="conn-step ' + s.cls + '">' +
            '<span class="conn-step-label">' + e(s.label) + '</span>' +
            '<span class="conn-step-value">' + e(s.value) + '</span>' +
          '</div>'
        )).join('') +
      '</div>' +
      '<p class="conn-next"><strong>下一步：</strong>' + e(meta.next) + '</p>' +
      (c.detail
        ? '<details class="conn-diagnostics"><summary>查看诊断信息</summary><p>' + e(c.detail) + '</p></details>'
        : '') +
      '<div class="conn-foot">' +
        '<span class="conn-footnote">用量与额度请以原工具服务商为准（本台不估算额度）</span>' +
        btn('probe', iconHtml('refresh') + '<span>' + probeLabel + '</span>', c.id, 'btn btn-sm') +
      '</div>' +
    '</article>'
  );
}
