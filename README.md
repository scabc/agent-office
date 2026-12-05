# Agent Office v1

本地优先的多 Agent 群聊与 2.5D 办公室协作工具。用户与异构 Agent（API 模型、本地 CLI、演示 Mock）同处一个全开放房间协作，聊天视图与等距 2.5D 办公室面板同源实时同步。

## 快速启动（≤ 3 步开聊，零配置文件）

```bash
cd agent-office
npm install
npm run dev
```

打开浏览器访问 `http://localhost:5173`（或运行 `npm run build && npm start` 访问 `http://127.0.0.1:3456`），按页面向导添加本机 CLI 或 API 模型即可开始群聊。

## 测试与构建

```bash
npm run build   # TypeScript 校验 + Vite 生产构建
npm test        # 运行 Vitest 单元与集成测试
```
