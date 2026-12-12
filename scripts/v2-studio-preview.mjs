import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCore } from '../v2/core.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dataDir = mkdtempSync(join(tmpdir(), 'office-v2-studio-preview-'));

const v1Img = readFileSync(join(root, 'v2/assets/tide-bookstore-cover-v1.jpg'));
const v2Img = readFileSync(join(root, 'v2/assets/tide-bookstore-cover-v2.jpg'));

const briefMarkdown = [
  '# 潮汐书店 · 周末开放日策划简报',
  '',
  '> 本简报为工作台排版展示样例（本地预置内容，非真实模型实时调研）。',
  '',
  '## 1. 主视觉与首屏结构建议',
  '- 首屏只保留一张 3:4 竖版海边窗景主图与简短展览标题，确保手机端缩略图下仍能一眼辨认书店氛围。',
  '- 顶部留出至少 28% 的浅色墙面呼吸空间，用于放置中文主标题「潮汐书店 · 秋季开放日」与副标题日期。',
  '- 避免在封面叠加过多活动规则标签，将时间、地点与报名入口收进下方两栏区块。',
  '',
  '## 2. 周末三场次活动排期草案',
  '',
  '| 时段 | 活动主题 | 建议人数 | 物料需求 |',
  '| --- | --- | --- | --- |',
  '| 周六 14:30 | 海洋自然写作与独立出版对谈 | 24 人 | 签到牌、单页折页 |',
  '| 周六 19:00 | 海岸线黑胶与夜间选书专场 | 18 人 | 桌卡、饮品提示牌 |',
  '| 周日 15:00 | 手工线装小册子工作坊 | 12 人 | 纸张材料包、台卡 |',
  '',
  '## 3. 下一棒交接要点',
  '1. **网页报名原型** 优先把「选择场次 → 填写称呼与人数 → 获取到店提醒」做进首屏以下第一屏。',
  '2. **印刷物料** 统一使用冷白底与深炭黑文字，保留与主视觉一致的窄边距和留白比例。',
  '3. 所有外部参考链接仅作为资料索引保留在文末：[潮汐书店项目基线](https://github.com/scabc/agent-office)。',
].join('\n');

const prototypeHtml = [
  '<!doctype html>',
  '<html lang="zh-CN">',
  '<head><meta charset="utf-8"><title>潮汐书店周末活动报名页原型</title></head>',
  '<body>',
  '  <main>',
  '    <h1>潮汐书店 · 秋季周末开放日</h1>',
  '    <p>海边阅读、独立出版对谈与夜间选书专场</p>',
  '  </main>',
  '</body>',
  '</html>',
].join('\n');

const core = createCore(dataDir);
try {
  const mainProject = core.project('潮汐书店 · 秋季主题视觉与活动企划');

  const taskPoster = core.task({
    projectId: mainProject.id,
    title: '视觉封面定稿',
    brief: '制作 3:4 竖版秋季海边书店主题海报：突出自然光影与安静阅读氛围，顶部预留标题呼吸空间。',
    runner: 'demo',
  });
  const posterRun1 = core.start(taskPoster.id);
  const posterV1 = core.finish(posterRun1.id, [
    {
      name: '潮汐书店秋季主题视觉主海报_初稿竖版_V1.jpg',
      mime: 'image/jpeg',
      bytes: v1Img,
    },
  ]);
  core.decide(posterV1.id, 'revise', '希望增强海面光影层次，顶部留出更干净的呼吸空间');

  const posterRun2 = core.start(taskPoster.id);
  core.finish(posterRun2.id, [
    {
      name: '潮汐书店秋季主题视觉主海报_最终精修竖版_V2_待设计总监确认.jpg',
      mime: 'image/jpeg',
      bytes: v2Img,
    },
  ]);

  const taskBrief = core.task({
    projectId: mainProject.id,
    title: '周末开放日参考简报',
    brief: '整理潮汐书店周末三场开放日活动排期、主视觉留白要求与下一棒网页原型交接清单。',
    runner: 'demo',
  });
  const briefRun1 = core.start(taskBrief.id);
  const briefV1 = core.finish(briefRun1.id, [
    {
      name: '潮汐书店_周末开放日策划简报_含来源与排期建议.md',
      mime: 'text/markdown',
      bytes: Buffer.from(briefMarkdown, 'utf8'),
    },
  ]);

  const taskProto = core.task({
    projectId: mainProject.id,
    title: '活动报名页静态原型',
    brief: '基于参考简报生成一版轻量的单页 HTML 报名原型，仅作原件导出与浏览器单独打开检查。',
    runner: 'demo',
    sourceVersionId: briefV1.id,
  });
  const protoRun1 = core.start(taskProto.id);
  const protoV1 = core.finish(protoRun1.id, [
    {
      name: '潮汐书店周末活动报名页原型.html',
      mime: 'text/html',
      bytes: Buffer.from(prototypeHtml, 'utf8'),
    },
  ]);
  core.decide(protoV1.id, 'accept', '');

  const taskPrint = core.task({
    projectId: mainProject.id,
    title: '印刷物料核对清单',
    brief: '整理现场折页、桌卡与签到牌的纸张克重与出血位核对条目。',
    runner: 'codex',
  });
  const printRun1 = core.start(taskPrint.id);
  core.fail(printRun1.id, '上次执行未交付：模型服务连接超时，未自动重跑。请检查连接后手动重试。');

  core.task({
    projectId: mainProject.id,
    title: '海报文案终稿润色',
    brief: '结合已确认的活动排期，给出封面主标题、副标题与 3 句社交媒体导语。',
    runner: 'demo',
    sourceVersionId: briefV1.id,
  });

  core.project('空项目 · 冬季特展筹备');
} finally {
  core.close();
}

const server = spawn(process.execPath, [join(root, 'v2/server.mjs')], {
  cwd: root,
  env: { ...process.env, AGENT_OFFICE_V2_DIR: dataDir },
  stdio: 'inherit',
});

let cleaned = false;
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  try {
    rmSync(dataDir, { recursive: true, force: true });
  } catch {}
}

function shutdown(signal) {
  if (!server.killed) server.kill(signal);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('exit', cleanup);
server.on('exit', code => {
  cleanup();
  process.exit(code ?? 0);
});
