<div align="center">

# Agent Office
[Try a commission without an API key · npm run demo](docs/try-working-desk.md)


**Local-First Multi-Agent Group Chat & 2.5D Isometric Pixel Office**

Bring Claude Code, Codex, Gemini CLI, OpenCode, Ollama, Cloud APIs, MCP Servers, and Webhook Bots into one open workspace — where humans and heterogeneous AI teammates collaborate in real time, synced seamlessly with an animated 2.5D pixel office.

[![Release](https://img.shields.io/github/v/release/scabc/agent-office?color=18181B&label=Release)](https://github.com/scabc/agent-office/releases)
[![Build & Release](https://img.shields.io/github/actions/workflow/status/scabc/agent-office/ci.yml?label=CI)](https://github.com/scabc/agent-office/actions/workflows/ci.yml)
[![Platforms](https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-4A6CF7)](#download-desktop-installers)
[![License: MIT](https://img.shields.io/badge/License-MIT-16A37A.svg)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

</div>

---

<p align="center">
  <img src="./docs/screenshots/hero-split-view.png" alt="Agent Office Split Collaboration View" width="100%" />
</p>

## Why Agent Office?

Most AI tools lock you into a single model or a solo 1-on-1 chat box. **Agent Office** puts **you (the Boss)** and **every AI specialist** — whether running locally via CLI (`claude`, `codex`, `gemini`, `opencode`, `kiro`, `aider`, `ollama`) or remotely via Cloud APIs / MCP / Webhooks — inside **one transparent open-plan workspace**:

- **Zero-config local CLI onboarding**: Auto-detects 15+ local CLIs, probes live auth status, lets you sign in with one click, discovers live 2026 model catalogs, and resumes native CLI sessions across turns.
- **Open Agent-to-Agent Relay**: Mention `@teammate` or `@department`, and AI colleagues hand off work to each other automatically (with hop circuit-breakers, collapsible discussion cards, and instant human pause/abort).
- **Real-Time 2.5D Pixel Office**: Watch agents walk along A* paths between desks, breakout glass meeting rooms, the lounge (60s idle nap), and the approval corner in lockstep with WebSocket execution events.
- **Constitutional Governance**: Spend thresholds and irreversible actions (publishing, external messages, deletion) automatically pause execution and render inline approval cards backed by SQLite audit logs and per-agent dollar quotas.
- **Local-First Privacy**: SQLite (`node:sqlite` WAL) + `0600` origin-bound `secrets.json` keep API keys out of database exports and browser storage.

---

## Download Desktop Installers

Grab ready-to-run installers for macOS, Windows, and Linux from [**GitHub Releases (v1.0.0)**](https://github.com/scabc/agent-office/releases/tag/v1.0.0):

| Platform | Architecture | Package | Recommended For |
| :--- | :--- | :--- | :--- |
| **macOS** | Apple Silicon (`arm64`) | `Agent-Office-1.0.0-mac-arm64.dmg` / `.zip` | M1 / M2 / M3 / M4 Macs |
| **macOS** | Intel (`x64`) | `Agent-Office-1.0.0-mac-x64.dmg` / `.zip` | Intel Macs |
| **Windows** | `x64` / `arm64` | `Agent-Office-1.0.0-win-setup.exe` / `-win-<arch>-setup.exe` | Standard Windows installer (NSIS) |
| **Windows** | `x64` | `Agent-Office-1.0.0-win-x64-portable.exe` | Zero-install portable executable |
| **Linux** | `x64` / `arm64` | `Agent-Office-1.0.0-linux-x86_64.AppImage` / `-arm64.AppImage` | Portable AppImage (all distros) |
| **Linux** | `x64` / `arm64` | `Agent-Office-1.0.0-linux-amd64.deb` / `-arm64.deb` | Ubuntu / Debian `.deb` package |

> **Unsigned Desktop App Note (macOS)**: Releases are currently unsigned/un-notarized. If macOS Gatekeeper reports *"Agent Office is damaged and can't be opened"* or blocks first launch, move the app to `/Applications` and run:
> ```bash
> xattr -cr "/Applications/Agent Office.app"
> ```

---

## Core Highlights

### 1. Visual Local CLI & Heterogeneous Model Studio
Connect local CLIs, cloud LLM endpoints (`OpenAI`, `Anthropic`, `Gemini`, `DeepSeek`, `OpenRouter`, `Ollama`), HTTP `MCP` servers, and `Webhook` bots in one unified **Agent Studio**:
- **Auto-Discovery & Auth Checks**: Scans `PATH` + login shell `PATH` for `claude`, `codex`, `gemini`, `agy`, `opencode`, `kiro`, `openclaw`, `qwen`, `aider`, `ollama`, `cursor`, `goose`, `amp`, `copilot`, `llm`, plus custom CLI templates.
- **Live Model Picker & Native Session Resume**: Fetches live models per CLI, streams tool/thinking steps (`MessageTracePanel`), persists room-scoped `cli_sessions`, and hot-switches parameters in the docked inspector drawer.

<p align="center">
  <img src="./docs/screenshots/studio-cli-picker.png" alt="Agent Studio CLI & Model Picker" width="96%" />
</p>

### 2. Synced 2.5D Isometric Pixel Office
Built with custom pixel sprites (RLE-compiled spans) and an offscreen static backdrop cache synced to WebSocket events (`thinking`, `working`, `waiting_approval`, meeting seats, and idle lounge).

<p align="center">
  <img src="./docs/screenshots/office-25d.png" alt="2.5D Isometric Office View" width="96%" />
</p>

### 3. Kanban Task Board & Breakout Glass Meeting Rooms
- Use `/plan <goal>` to let the **BrainEngine** (local CLI or cloud model, with zero-key heuristic fallback) decompose work into parallel subtasks.
- Open isolated **Breakout Meeting Rooms** (`/meeting <topic> @members`) that block cross-room leaks, then click **Conclude & Report** to summarize decisions back into Main Office, Kanban tasks, and shared memory.

<p align="center">
  <img src="./docs/screenshots/tasks-kanban.png" alt="Vibe Kanban Task Board" width="96%" />
</p>

### 4. Constitutional PolicyGate, Quotas & 3-Tier Shared Memory
- **Approval Queue & Audit Trail**: Enforces spend thresholds (`spendApprovalThreshold`), irreversible action toggles, approval expiration, and dollar quota caps.
- **3-Tier Shared Memory**: Isolate pinned guidelines & facts across `company`, `department`, and `agent` scopes, with AI memory extraction and `superseded_by` audit trails.

<p align="center">
  <img src="./docs/screenshots/governance-approvals.png" alt="Governance Approval Queue" width="96%" />
</p>

### 5. Slash Commands Cheat Sheet

| Command | Usage | Effect |
| :--- | :--- | :--- |
| `/plan` | `/plan <complex goal>` | BrainEngine decomposes goal into Kanban tasks & fans out in parallel |
| `/task` | `/task <title> [@member]` | Creates a task on the Kanban board and optionally dispatches immediately |
| `/meeting` | `/meeting <topic> [@member/@dept]` | Opens a scoped glass meeting room and triggers kickoff discussion |
| `/remember` | `/remember <rule or decision>` | Writes a pinned company-wide memory injected into all agents |
| `/new` | `/new [@member]` | Resets persisted CLI resume sessions for the room (or target members) |

---

## Quick Start (From Source)

**Requirements**: Node.js `>= 22.13` (uses built-in `node:sqlite` + `npm`).

```bash
git clone https://github.com/scabc/agent-office.git
cd agent-office
npm install
npm run dev
```

Open `http://localhost:5173` (dev) or build and run the single-port production server:

```bash
npm run build
npm start   # Serves UI + API + WS at http://127.0.0.1:3456
```

Run tests or Electron desktop mode:

```bash
npm test          # Run 20 Vitest suites (72 tests)
npm run desktop:dev
```

---

## Extensibility & Architecture (SPI v1)

Agent Office includes built-in **Extension & Capability SPI v1** (`shared/extensions.ts`) for modular expansion without altering core UI:

- `GET /api/capabilities` & `GET /api/extensions`: Runtime introspection of features, adapters, actions, slash commands, and extension slots.
- `extension_kv` (SQLite schema v6) + `/api/extensions/kv/:namespace/:key`: Namespaced JSON persistence for plugins/schedulers.
- `ExtensionHost` (`server/engine/extensions.ts`): Register custom `/slash` commands, lifecycle hooks (`beforeUserMessage`, `afterAgentTurn`, `onFlowCompleted`, `onMeetingConcluded`), `MemorySearchProvider` RAG sources, `ChannelBridgeAdapter` inbound routes (`/api/extensions/channels/:id/inbound`), `TriggerProvider`, `WorkflowRunner`, and `ToolProvider`.
- Pluggable runtimes & governance: `registerAdapter()`, `registerOfficeAction()`, and `PolicyGate.registerPolicyRule()`.
- Client & Desktop slots: `client/src/extensions/registry.ts`, `client/src/office/sceneExtensions.ts`, and `DesktopNativeBridge` (`desktop/preload.ts`).

### Tech Stack
- **Frontend**: React 19, TypeScript 5, Zustand 5, Tailwind CSS 4, `react-markdown`, custom 2.5D Canvas engine
- **Backend**: Node.js 22 (`node:sqlite` WAL), Express 5, `ws` WebSockets, origin-bound `secrets.json` (`0600`)
- **Desktop**: Electron 45, `esbuild`, `electron-builder` (macOS / Windows / Linux)

---

## Contributing & License

Issues and Pull Requests are welcome! Before opening a PR, please run `npm run build && npm test`.

Released under the [MIT License](./LICENSE).
