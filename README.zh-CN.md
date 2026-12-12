<div align="center">

# Agent Office
[免密钥试跑一单 · npm run demo](docs/try-working-desk.md)


**本地优先的多 Agent 群聊与 2.5D 像素办公室协作工作台**

将 Claude Code、Codex、Gemini CLI、OpenCode、Ollama、云端大模型 API、MCP 服务与 Webhook Bot 接入同一开放工作室——人类老板与异构 AI 同事在群聊中实时协同，并与 2.5D 等距像素办公室同源动画同步。

[![Release](https://img.shields.io/github/v/release/scabc/agent-office?color=18181B&label=Release)](https://github.com/scabc/agent-office/releases)
[![Build & Release](https://img.shields.io/github/actions/workflow/status/scabc/agent-office/ci.yml?label=CI)](https://github.com/scabc/agent-office/actions/workflows/ci.yml)
[![Platforms](https://img.shields.io/badge/支持平台-macOS%20%7C%20Windows%20%7C%20Linux-4A6CF7)](#下载桌面安装包)
[![License: MIT](https://img.shields.io/badge/License-MIT-16A37A.svg)](./LICENSE)

[English](./README.md) | **简体中文**

</div>

---

<p align="center">
  <img src="./docs/screenshots/hero-split-view.png" alt="Agent Office 双栏协作主视图" width="100%" />
</p>

## 为什么选择 Agent Office？

传统 AI 客户端往往把你限制在“单一模型 + 一问一答”的对话框里。**Agent Office** 让**人类老板**与不同引擎驱动的 **AI 同事**——无论是本地 CLI（`claude`、`codex`、`gemini`、`opencode`、`kiro`、`aider`、`ollama`）还是云端 API / MCP / Webhook——同处一个全开放数字办公室：

- **本地 CLI 零配置一键入驻**：自动探测本机 15+ 种主流 CLI，实时校验授权登录状态并提供终端一键登录入口，自动拉取 2026 最新可用模型列表，支持按房间持久化原生会话续聊。
- **开放多 Agent 接力协作**：在群里 `@同事` 或 `@部门`，AI 同事间自动按波次接力协同、防死循环熔断，讨论过程默认折叠成紧凑摘要卡片，支持随时人工一键暂停或中止单轮执行。
- **2.5D 像素办公室实时映射**：工位打字、走廊 A* 寻路、玻璃会议室圆桌讨论、休息区 60 秒空闲打盹与审批角气泡提醒，全部由 WebSocket 同源驱动（已做离屏静态底图缓存与 RLE 精灵绘制优化）。
- **宪法级安全治理**：涉及花钱超阈值或不可撤销操作（对外发布、发外部邮件、删除资源）时自动冻结并弹出内嵌审批卡片，配套配额限流与完整审计记录。
- **本地优先与隐私隔离**：数据保存在本地 SQLite（`node:sqlite` WAL），密钥独立存放在 `0600` 权限、Origin 强绑定的 `secrets.json`，支持流式 JSON/Markdown 全量导出与自动差异备份。

---

## 下载桌面安装包

前往 [**GitHub Releases (v1.0.0)**](https://github.com/scabc/agent-office/releases/tag/v1.0.0) 直接下载各主流平台安装包：

| 平台 | 架构 | 安装包格式 | 适用场景 |
| :--- | :--- | :--- | :--- |
| **macOS** | Apple Silicon (`arm64`) | `Agent-Office-1.0.0-mac-arm64.dmg` / `.zip` | M1 / M2 / M3 / M4 系列 Mac |
| **macOS** | Intel (`x64`) | `Agent-Office-1.0.0-mac-x64.dmg` / `.zip` | Intel 芯片 Mac |
| **Windows** | `x64` / `arm64` | `Agent-Office-1.0.0-win-setup.exe` / `-win-<arch>-setup.exe` | 标准 Windows 安装向导 (NSIS) |
| **Windows** | `x64` | `Agent-Office-1.0.0-win-x64-portable.exe` | 免安装绿色便携版 |
| **Linux** | `x64` / `arm64` | `Agent-Office-1.0.0-linux-x86_64.AppImage` / `-arm64.AppImage` | 通用便携版（赋予执行权限即可运行） |
| **Linux** | `x64` / `arm64` | `Agent-Office-1.0.0-linux-amd64.deb` / `-arm64.deb` | Ubuntu / Debian 安装包 |

> **macOS 未签名应用首次启动提示**：当前开源安装包尚未进行 Apple 公证签名。若系统提示「已损坏」或无法打开，请拖入 `/Applications` 后在终端执行一次：
> ```bash
> xattr -cr "/Applications/Agent Office.app"
> ```

---

## 核心功能亮点

### 1. 可视化本地 CLI 与全模型 Studio
在一个统一工作台接入本地 CLI、云端大模型（`OpenAI`、`Anthropic`、`Gemini`、`DeepSeek`、`OpenRouter`、`Ollama`）、`MCP HTTP` 服务与 `Webhook` Bot：
- **环境探测与授权诊断**：自动扫描终端登录 `PATH` 下的 `claude`、`codex`、`gemini`、`agy`、`opencode`、`kiro`、`openclaw`、`qwen`、`aider`、`ollama`、`cursor`、`goose`、`amp`、`copilot`、`llm`，直观展示安装版本与登录就绪状态。
- **流式轨迹与原生续聊**：实时展示 CLI 思考/工具调用步骤（`MessageTracePanel`），按房间自动记录 `cli_sessions`，并可在成员右侧抽屉热切换模型、目录与权限模式。

<p align="center">
  <img src="./docs/screenshots/studio-cli-picker.png" alt="Agent Studio 可视化 CLI 与模型选择器" width="96%" />
</p>

### 2. 实时同步的 2.5D 等距像素办公室
与聊天流水完全同源的状态机渲染，直观看到每一位数字同事是在工位思考、在会议室讨论，还是在审批角等你拍板。

<p align="center">
  <img src="./docs/screenshots/office-25d.png" alt="2.5D 像素办公室全屏视图" width="96%" />
</p>

### 3. 任务执行看板与分房玻璃会议室
- 发送 `/plan <复杂需求>` 即可调用 **总控大脑（BrainEngine）** 自动拆解子任务并并行派发给对应部门同事。
- 开启 `/meeting <主题> @成员` 进入独立隔离的**玻璃会议室**，严格阻止跨房间误派单；讨论完成后点击**结会并汇报主房间**，自动沉淀纪要卡片、待办任务与长期记忆。

<p align="center">
  <img src="./docs/screenshots/tasks-kanban.png" alt="任务执行看板" width="96%" />
</p>

### 4. 审批网关、配额监控与三级共享记忆
- **治理与审计中心**：统一管理待审批队列、历史审计、成员美元额度控制与系统运行日志。
- **三级记忆隔离**：支持 `全员（company）`、`部门（department）`、`个人（agent）` 三级记忆注入，支持 AI 共识提炼与 `superseded_by` 版本取代审计。

<p align="center">
  <img src="./docs/screenshots/governance-approvals.png" alt="治理审批队列" width="96%" />
</p>

### 5. 群聊斜杠命令速查

| 命令 | 用法 | 作用 |
| :--- | :--- | :--- |
| `/plan` | `/plan <复杂需求>` | 总控大脑智能拆解子任务并并行派发执行 |
| `/task` | `/task <标题> [@成员]` | 写入任务看板并可选立即派单执行 |
| `/meeting` | `/meeting <主题> [@成员/@部门]` | 开设独立玻璃会议室并启动专题研讨 |
| `/remember` | `/remember <规范或决策>` | 写入全员共享记忆，后续所有 Agent 自动遵循 |
| `/new` | `/new [@成员]` | 重置当前房间（或指定成员）的本地 CLI 续聊会话 |

---

## 从源码快速启动

**前置要求**：Node.js `>= 22.13`（内置 `node:sqlite`）。

```bash
git clone https://github.com/scabc/agent-office.git
cd agent-office
npm install
npm run dev
```

开发模式打开 `http://localhost:5173`；或编译并以单端口生产模式运行：

```bash
npm run build
npm start   # 访问 http://127.0.0.1:3456
```

运行自动化测试或桌面开发窗口：

```bash
npm test            # 运行全部 20 组 Vitest 测试套件（72 项断言）
npm run desktop:dev # 构建并启动 Electron 桌面端
```

---

## 扩展接口预留（Extension & Capability SPI v1）

项目内置了全栈可扩展接口（[shared/extensions.ts](./shared/extensions.ts)），方便按需二开而无需改动主干架构：

- `GET /api/capabilities` 与 `GET /api/extensions`：运行时自省系统功能完善度、适配器能力、受控动作与扩展插槽状态。
- `extension_kv`（SQLite Schema v6）与 `/api/extensions/kv/:namespace/:key`：供扩展/调度器持久化状态的命名空间 KV 存储。
- `ExtensionHost`（[server/engine/extensions.ts](./server/engine/extensions.ts)）：可注册自定义 `/命令`、编排生命周期钩子（`beforeUserMessage`、`afterAgentTurn`、`onFlowCompleted`、`onMeetingConcluded`）、外部向量记忆 `MemorySearchProvider`、外部 IM 入站网桥 `ChannelBridgeAdapter`（`/api/extensions/channels/:channelId/inbound`）、`TriggerProvider`、`WorkflowRunner` 与 `ToolProvider`。
- 动态内核与策略：`registerAdapter()`、`registerOfficeAction()`、`PolicyGate.registerPolicyRule()`。
- 前端与桌面插槽：`client/src/extensions/registry.ts`、`client/src/office/sceneExtensions.ts` 与 `DesktopNativeBridge`（[desktop/preload.ts](./desktop/preload.ts)）。

### 技术栈
- **前端**：React 19、TypeScript 5、Zustand 5、Tailwind CSS 4、`react-markdown`、自研 2.5D Canvas 渲染引擎
- **后端**：Node.js 22（`node:sqlite` WAL）、Express 5、`ws`、Origin 绑定密钥文件（`0600`）
- **桌面端**：Electron 45、`esbuild`、`electron-builder`（macOS / Windows / Linux）

---

## 参与贡献与开源协议

欢迎提交 Issue 或 Pull Request！提交前请确保本地通过 `npm run build && npm test`。

本项目基于 [MIT License](./LICENSE) 开源。
