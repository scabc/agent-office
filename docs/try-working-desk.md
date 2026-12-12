# Working Desk · 免密钥体验

Use a separate checkout of this preview with Node 22.13+ (tested with Node 24). Run from the repository root. No AI account, Electron app or external CLI is needed for this walkthrough.

```sh
npm ci
npm run demo
```

The command builds the web app, creates a **temporary** office, dispatches a two-line invitation to a scripted writer and prints an address on 127.0.0.1. Open that exact URL; the port changes with each run. Two local Node scripts simulate people, not intelligence. The task, receipt, review and acceptance use the normal server. No model calls are required. This is a text demo; it does not verify image handling or real provider availability.

1. Open **【演示】周末换书会邀请函** on 工作台. Read the title and the time, venue and admission instructions below it.
2. Choose **送交复核**. The second role checks that the original delivery reached it. Look for its note about the headline. A recommendation alone does not close the task.
3. Choose **通过验收** to accept it yourself. The task leaves the pending queue. Restart the demo to try again.

Press Ctrl+C to stop and remove this run’s temporary directory. The demo ignores the normal office data path and port, and disables host CLI auto-detection. It is **not a sandbox**: do not enter real credentials or run arbitrary commands. If forcibly killed it may leave an agent-office-demo-* directory in the system temp folder. The demo rebuilds dist/client, so use a separate checkout from a running office.

## 持久试用、迁移与回退（macOS / Linux）

在独立工作副本里运行以下命令。第一次用空目录；已有办公室请先看下方迁移步骤。此模式不注入演示任务。

```sh
npm ci
npm run build
AGENT_OFFICE_DATA_DIR="$HOME/.agent-office-desk-preview" PORT=3460 HOST=127.0.0.1 node --import tsx server/index.ts
```

访问 http://127.0.0.1:3460/ 。重新启动时沿用同一目录。端口已占用就另选空闲端口，不要停掉无关进程。

- **迁移试验**：先等运行中的任务结束，退出旧客户端和服务。保留旧版本及原数据目录，另做完整离线备份（含数据库、附件、密钥等，勿上传或提交）。将整目录复制到一个全新的私有目录，以上面命令指定这份副本启动。首次启动会初始化或升级数据库，先核对历史任务、附件、验收记录与连接配置，再决定是否切换。不要让两个进程共用同一数据目录。
- **回退**：停止预览服务，保留预览数据，使用旧版本和未动过的旧数据目录重启。不要用旧程序直接打开已升级的数据库。试用期间新增的任务不会自动合并到旧库。
- **自动验收**：运行 `npm test -- deskDemo`，检查真实本地进程交接、复核前拒绝验收、人工确认完成和临时目录清理。此测试不操作浏览器。

More: [Working Desk behavior](working-desk.md).
