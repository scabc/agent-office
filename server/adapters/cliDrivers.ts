import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CliInputMode, CliPermissionMode, CliPresetId, DiscoveredCli } from '../../shared/types.ts';

export interface CliInvocationContext {
  prompt: string;
  model?: string;
  permissionMode: CliPermissionMode;
  workingDir?: string;
  streamJson: boolean;
  extraArgs?: string[];
}

export interface CliInvocationPlan {
  args: string[];
  stdinPayload: string | null;
  tempFiles: string[];
  codexOutFile?: string | null;
  useStreamJsonParser: boolean;
}

export interface CliDriverSpec {
  id: Exclude<CliPresetId, 'custom'>;
  name: string;
  commands: string[];
  category: DiscoveredCli['category'];
  recommendedArgs: string[];
  suggestedModels: string[];
  supportsPermissions: boolean;
  supportsStreamJson: boolean;
  supportsWorkingDir: boolean;
  loginHint: string;
  description: string;
  buildInvocation: (ctx: CliInvocationContext) => CliInvocationPlan;
}

function withModelAndExtras(base: string[], extraArgs?: string[]): string[] {
  return extraArgs && extraArgs.length > 0 ? [...base, ...extraArgs] : base;
}

export const CLI_DRIVERS: CliDriverSpec[] = [
  {
    id: 'claude',
    name: 'Claude Code CLI',
    commands: ['claude'],
    category: 'coding_agent',
    recommendedArgs: ['-p', '--output-format', 'stream-json', '--no-session-persistence'],
    suggestedModels: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-haiku-3-5'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    loginHint: '如提示未登录，请在终端执行 claude login 完成授权',
    description: 'Anthropic 官方本地 CLI，支持流式 JSON、权限档位切换与工程目录读取',
    buildInvocation: ({ prompt, model, permissionMode, workingDir, streamJson, extraArgs }) => {
      const args: string[] = ['-p', '--no-session-persistence'];
      if (permissionMode === 'chat_only') {
        args.push('--tools', '');
      } else if (permissionMode === 'read_repo') {
        args.push('--permission-mode', 'plan');
      } else {
        args.push('--permission-mode', 'acceptEdits');
      }
      if (streamJson) {
        args.push('--output-format', 'stream-json', '--verbose', '--include-partial-messages');
      } else {
        args.push('--output-format', 'text');
      }
      if (workingDir && permissionMode !== 'chat_only') {
        args.push('--add-dir', workingDir);
      }
      if (model) args.push('--model', model);
      return {
        args: withModelAndExtras(args, extraArgs),
        stdinPayload: prompt,
        tempFiles: [],
        useStreamJsonParser: streamJson,
      };
    },
  },
  {
    id: 'codex',
    name: 'OpenAI Codex CLI',
    commands: ['codex'],
    category: 'coding_agent',
    recommendedArgs: ['exec', '--skip-git-repo-check', '--json'],
    suggestedModels: ['gpt-5.3-codex', 'o3', 'gpt-4.1'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    loginHint: '如提示未登录，请在终端执行 codex login 或配置 OPENAI_API_KEY',
    description: 'OpenAI Codex 本地 CLI，支持只读/工作区写入沙盒、仓库目录指定与 JSON 流',
    buildInvocation: ({ prompt, model, permissionMode, workingDir, streamJson, extraArgs }) => {
      const sandbox = permissionMode === 'workspace_write' ? 'workspace-write' : 'read-only';
      const args = ['exec', '--skip-git-repo-check', '-s', sandbox];
      let codexOutFile: string | null = null;
      const tempFiles: string[] = [];
      if (streamJson) {
        args.push('--json');
      } else {
        codexOutFile = path.join(os.tmpdir(), `agent-office-codex-${crypto.randomUUID()}.txt`);
        tempFiles.push(codexOutFile);
        args.push('-o', codexOutFile);
      }
      if (workingDir) args.push('-C', workingDir);
      if (model) args.push('-m', model);
      if (extraArgs?.length) args.push(...extraArgs);
      args.push('-');
      return {
        args,
        stdinPayload: prompt,
        tempFiles,
        codexOutFile,
        useStreamJsonParser: streamJson,
      };
    },
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    commands: ['gemini'],
    category: 'coding_agent',
    recommendedArgs: ['--approval-mode', 'plan', '-o', 'stream-json'],
    suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    loginHint: '如提示未认证，请在终端运行 gemini 完成 Google 登录或配置 GEMINI_API_KEY',
    description: 'Google Gemini CLI，支持 stdin 长上下文透传、plan/auto_edit 模式与流式 JSON',
    buildInvocation: ({ prompt, model, permissionMode, streamJson, extraArgs }) => {
      const approvalMode = permissionMode === 'workspace_write' ? 'auto_edit' : 'plan';
      const args = ['--approval-mode', approvalMode, '-o', streamJson ? 'stream-json' : 'text'];
      if (model) args.push('-m', model);
      if (extraArgs?.length) args.push(...extraArgs);
      // Use stdin for long prompts to avoid ARG_MAX truncation, short inline -p when compact
      if (prompt.length <= 1500) {
        args.push('-p', prompt);
        return { args, stdinPayload: null, tempFiles: [], useStreamJsonParser: streamJson };
      }
      args.push('-p', '请严格结合标准输入中的系统设定、历史上下文与最新要求直接回复。');
      return { args, stdinPayload: prompt, tempFiles: [], useStreamJsonParser: streamJson };
    },
  },
  {
    id: 'agy',
    name: 'Antigravity CLI (agy)',
    commands: ['agy'],
    category: 'coding_agent',
    recommendedArgs: ['-p', '--mode', 'plan', '--output-format', 'stream-json'],
    suggestedModels: ['gemini-4-pro', 'gemini-4-flash', 'claude-sonnet-4-5'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    loginHint: '请确认 Antigravity 客户端或 agy CLI 已完成本机登录授权',
    description: 'Antigravity 官方本地 CLI，支持多模型调度、plan/accept-edits 档位与 stream-json',
    buildInvocation: ({ prompt, model, permissionMode, workingDir, streamJson, extraArgs }) => {
      const mode = permissionMode === 'workspace_write' ? 'accept-edits' : 'plan';
      const args = ['-p', '--mode', mode, '--output-format', streamJson ? 'stream-json' : 'text'];
      if (workingDir && permissionMode !== 'chat_only') {
        args.push('--add-dir', workingDir);
      }
      if (model) args.push('--model', model);
      return {
        args: withModelAndExtras(args, extraArgs),
        stdinPayload: prompt,
        tempFiles: [],
        useStreamJsonParser: streamJson,
      };
    },
  },
  {
    id: 'opencode',
    name: 'OpenCode CLI',
    commands: ['opencode'],
    category: 'coding_agent',
    recommendedArgs: ['run', '--format', 'json'],
    suggestedModels: ['anthropic/claude-sonnet-4-5', 'openai/gpt-4.1'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    loginHint: '如未配置模型认证，请在终端运行 opencode auth',
    description: 'OpenCode 本地编码 Agent CLI，支持 --format json 流与工作区权限控制',
    buildInvocation: ({ prompt, model, permissionMode, streamJson, extraArgs }) => {
      const args = ['run'];
      if (permissionMode === 'workspace_write') args.push('--auto');
      if (streamJson) args.push('--format', 'json');
      if (model) args.push('-m', model);
      if (extraArgs?.length) args.push(...extraArgs);
      args.push(prompt);
      return { args, stdinPayload: null, tempFiles: [], useStreamJsonParser: streamJson };
    },
  },
  {
    id: 'kiro',
    name: 'Kiro CLI',
    commands: ['kiro-cli', 'kiro'],
    category: 'coding_agent',
    recommendedArgs: ['chat', '--no-interactive', '--trust-tools='],
    suggestedModels: ['claude-sonnet-4.5', 'claude-sonnet-4'],
    supportsPermissions: true,
    supportsStreamJson: false,
    supportsWorkingDir: true,
    loginHint: '如提示未登录，请在终端执行 kiro-cli login',
    description: 'AWS Kiro CLI，支持细粒度 --trust-tools 权限收敛与项目目录上下文',
    buildInvocation: ({ prompt, model, permissionMode, extraArgs }) => {
      const args = ['chat', '--no-interactive'];
      if (permissionMode === 'chat_only') {
        args.push('--trust-tools=');
      } else if (permissionMode === 'read_repo') {
        args.push('--trust-workspace', '--trust-tools=fs_read,grep,glob');
      } else {
        args.push('--trust-workspace', '--trust-tools=fs_read,fs_write,grep,glob');
      }
      if (model) args.push('--model', model);
      if (extraArgs?.length) args.push(...extraArgs);
      args.push(prompt);
      return { args, stdinPayload: null, tempFiles: [], useStreamJsonParser: false };
    },
  },
  {
    id: 'openclaw',
    name: 'OpenClaw CLI',
    commands: ['openclaw'],
    category: 'coding_agent',
    recommendedArgs: ['agent', '--local', '--json'],
    suggestedModels: [],
    supportsPermissions: false,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    loginHint: '请确认 OpenClaw Gateway 已运行或 shell 已配置对应模型 API Key',
    description: 'OpenClaw 本地 Agent 命令，支持 --local 嵌入式单轮执行与 JSON 输出',
    buildInvocation: ({ prompt, model, streamJson, extraArgs }) => {
      const args = ['agent', '--local'];
      if (streamJson) args.push('--json');
      if (model) args.push('--model', model);
      if (extraArgs?.length) args.push(...extraArgs);
      args.push('--message', prompt);
      return { args, stdinPayload: null, tempFiles: [], useStreamJsonParser: streamJson };
    },
  },
  {
    id: 'qwen',
    name: 'Qwen Code CLI',
    commands: ['qwen'],
    category: 'coding_agent',
    recommendedArgs: ['-p'],
    suggestedModels: ['qwen3-coder-plus', 'qwen-max'],
    supportsPermissions: false,
    supportsStreamJson: false,
    supportsWorkingDir: true,
    loginHint: '请在终端运行 qwen 检查账号授权或环境变量',
    description: '通义千问 Qwen Code CLI，支持代码协作与问答',
    buildInvocation: ({ prompt, model, extraArgs }) => {
      const args = ['-p', prompt];
      if (model) args.push('-m', model);
      return { args: withModelAndExtras(args, extraArgs), stdinPayload: null, tempFiles: [], useStreamJsonParser: false };
    },
  },
  {
    id: 'aider',
    name: 'Aider CLI',
    commands: ['aider'],
    category: 'coding_agent',
    recommendedArgs: ['--message', '--no-auto-commits', '--yes-always'],
    suggestedModels: ['sonnet', 'gpt-4o', 'deepseek/deepseek-chat'],
    supportsPermissions: true,
    supportsStreamJson: false,
    supportsWorkingDir: true,
    loginHint: '请确认 shell 已导出对应模型 API Key（如 OPENAI_API_KEY / ANTHROPIC_API_KEY）',
    description: 'Aider AI 结对编程 CLI，支持 ask 只读模式或工作区代码修改建议',
    buildInvocation: ({ prompt, model, permissionMode, extraArgs }) => {
      const args = ['--message', prompt, '--no-auto-commits', '--yes-always', '--no-pretty'];
      if (permissionMode === 'chat_only' || permissionMode === 'read_repo') {
        args.push('--chat-mode', 'ask');
      }
      if (model) args.push('--model', model);
      return { args: withModelAndExtras(args, extraArgs), stdinPayload: null, tempFiles: [], useStreamJsonParser: false };
    },
  },
  {
    id: 'ollama',
    name: 'Ollama (本地模型)',
    commands: ['ollama'],
    category: 'local_model',
    recommendedArgs: ['run'],
    suggestedModels: ['qwen2.5:7b', 'llama3.2', 'deepseek-r1:8b'],
    supportsPermissions: false,
    supportsStreamJson: false,
    supportsWorkingDir: false,
    loginHint: '请确认本机已启动 ollama serve 且已拉取目标模型（ollama pull <model>）',
    description: '直接通过 ollama run 本地推理（完全离线零 Key），支持 stdin 长上下文输入',
    buildInvocation: ({ prompt, model, extraArgs }) => {
      const args = ['run', model || 'qwen2.5:7b'];
      return {
        args: withModelAndExtras(args, extraArgs),
        stdinPayload: prompt,
        tempFiles: [],
        useStreamJsonParser: false,
      };
    },
  },
  {
    id: 'cursor',
    name: 'Cursor Agent CLI',
    commands: ['cursor-agent'],
    category: 'coding_agent',
    recommendedArgs: ['-p', '--output-format', 'stream-json'],
    suggestedModels: ['claude-4-sonnet', 'gpt-5'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    loginHint: '请在终端执行 cursor-agent login 完成授权',
    description: 'Cursor Agent 无头命令行工具',
    buildInvocation: ({ prompt, model, streamJson, extraArgs }) => {
      const args = ['-p'];
      if (streamJson) args.push('--output-format', 'stream-json');
      if (model) args.push('--model', model);
      return {
        args: withModelAndExtras(args, extraArgs),
        stdinPayload: prompt,
        tempFiles: [],
        useStreamJsonParser: streamJson,
      };
    },
  },
  {
    id: 'goose',
    name: 'Goose CLI',
    commands: ['goose'],
    category: 'coding_agent',
    recommendedArgs: ['run', '--no-session', '-t'],
    suggestedModels: [],
    supportsPermissions: false,
    supportsStreamJson: false,
    supportsWorkingDir: true,
    loginHint: '请在终端运行 goose configure 完成 Provider 配置',
    description: 'Block Goose 本地开源 Agent CLI',
    buildInvocation: ({ prompt, extraArgs }) => ({
      args: withModelAndExtras(['run', '--no-session', '-t', prompt], extraArgs),
      stdinPayload: null,
      tempFiles: [],
      useStreamJsonParser: false,
    }),
  },
  {
    id: 'amp',
    name: 'Sourcegraph Amp CLI',
    commands: ['amp'],
    category: 'coding_agent',
    recommendedArgs: ['-x'],
    suggestedModels: [],
    supportsPermissions: false,
    supportsStreamJson: false,
    supportsWorkingDir: true,
    loginHint: '请在终端执行 amp login 完成授权',
    description: 'Sourcegraph Amp CLI（单次执行模式 -x）',
    buildInvocation: ({ prompt, extraArgs }) => ({
      args: withModelAndExtras(['-x'], extraArgs),
      stdinPayload: prompt,
      tempFiles: [],
      useStreamJsonParser: false,
    }),
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot CLI',
    commands: ['copilot'],
    category: 'coding_agent',
    recommendedArgs: ['-p', '--silent'],
    suggestedModels: [],
    supportsPermissions: false,
    supportsStreamJson: false,
    supportsWorkingDir: true,
    loginHint: '请在终端执行 copilot login 完成 GitHub 授权',
    description: 'GitHub Copilot 独立本地 CLI',
    buildInvocation: ({ prompt, extraArgs }) => ({
      args: withModelAndExtras(['-p', prompt, '--silent'], extraArgs),
      stdinPayload: null,
      tempFiles: [],
      useStreamJsonParser: false,
    }),
  },
  {
    id: 'llm',
    name: 'LLM CLI (Datasette)',
    commands: ['llm'],
    category: 'general_cli',
    recommendedArgs: [],
    suggestedModels: ['gpt-4o-mini', 'claude-3.5-sonnet'],
    supportsPermissions: false,
    supportsStreamJson: false,
    supportsWorkingDir: false,
    loginHint: '请先运行 llm keys set openai 等配置模型密钥或安装对应插件',
    description: '通用命令行 LLM 工具，支持数十种插件模型直连 stdin',
    buildInvocation: ({ prompt, model, extraArgs }) => {
      const args = model ? ['-m', model] : [];
      return {
        args: withModelAndExtras(args, extraArgs),
        stdinPayload: prompt,
        tempFiles: [],
        useStreamJsonParser: false,
      };
    },
  },
];

const DRIVER_MAP = new Map<string, CliDriverSpec>(CLI_DRIVERS.map((d) => [d.id, d]));

export function getCliDriverSpec(preset?: string): CliDriverSpec | undefined {
  if (!preset || preset === 'custom') return undefined;
  return DRIVER_MAP.get(preset);
}

export function buildCliInvocation(opts: {
  preset: string;
  cliArgs?: string[];
  cliInputMode?: CliInputMode;
  prompt: string;
  model?: string;
  permissionMode?: CliPermissionMode;
  workingDir?: string;
  streamJson?: boolean;
  extraArgs?: string[];
}): CliInvocationPlan {
  const permissionMode: CliPermissionMode = opts.permissionMode || 'chat_only';
  const driver = getCliDriverSpec(opts.preset);
  if (driver) {
    return driver.buildInvocation({
      prompt: opts.prompt,
      model: opts.model,
      permissionMode,
      workingDir: opts.workingDir,
      streamJson: Boolean(opts.streamJson && driver.supportsStreamJson),
      extraArgs: opts.extraArgs,
    });
  }

  // Custom CLI mode: supports stdin, {{prompt}}, or {{prompt_file}}
  const configuredArgs = [...(opts.cliArgs ?? [])];
  const hasPromptPlaceholder = configuredArgs.some((a) => a.includes('{{prompt}}'));
  const hasFilePlaceholder = configuredArgs.some((a) => a.includes('{{prompt_file}}'));
  const effectiveMode: CliInputMode = hasFilePlaceholder
    ? 'temp_file'
    : hasPromptPlaceholder
      ? 'arg_template'
      : opts.cliInputMode || 'stdin';

  if (effectiveMode === 'temp_file') {
    const promptFile = path.join(os.tmpdir(), `agent-office-prompt-${crypto.randomUUID()}.txt`);
    fs.writeFileSync(promptFile, opts.prompt, 'utf8');
    let usedFilePlaceholder = false;
    const mapped = configuredArgs.map((arg) => {
      if (arg.includes('{{prompt_file}}')) {
        usedFilePlaceholder = true;
        return arg.replace(/\{\{prompt_file\}\}/g, promptFile);
      }
      return arg;
    });
    if (!usedFilePlaceholder) {
      mapped.push(promptFile);
    }
    return {
      args: withModelAndExtras(mapped, opts.extraArgs),
      stdinPayload: null,
      tempFiles: [promptFile],
      useStreamJsonParser: false,
    };
  }

  if (effectiveMode === 'arg_template') {
    let usedPromptPlaceholder = false;
    const mapped = configuredArgs.map((arg) => {
      if (arg.includes('{{prompt}}')) {
        usedPromptPlaceholder = true;
        return arg.replace(/\{\{prompt\}\}/g, opts.prompt);
      }
      return arg;
    });
    if (!usedPromptPlaceholder) {
      mapped.push(opts.prompt);
    }
    return {
      args: withModelAndExtras(mapped, opts.extraArgs),
      stdinPayload: null,
      tempFiles: [],
      useStreamJsonParser: false,
    };
  }

  return {
    args: withModelAndExtras(configuredArgs, opts.extraArgs),
    stdinPayload: opts.prompt,
    tempFiles: [],
    useStreamJsonParser: false,
  };
}

export function parseCliCommandLine(raw: string): {
  command: string;
  args: string[];
  inputMode: CliInputMode;
} {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaping = false;

  for (const ch of raw.trim()) {
    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaping = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);

  const [command = '', ...args] = tokens;
  const inputMode: CliInputMode = args.some((a) => a.includes('{{prompt_file}}'))
    ? 'temp_file'
    : args.some((a) => a.includes('{{prompt}}'))
      ? 'arg_template'
      : 'stdin';
  return { command, args, inputMode };
}

export interface ParsedCliOutput {
  text: string;
  usageCost: number;
  inputTokens: number;
  outputTokens: number;
  sawStructuredJson: boolean;
}

function asObj(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

export function createCliOutputParser(
  structuredMode: boolean,
  onTextDelta?: (text: string) => void,
) {
  let lineBuffer = '';
  let streamedText = '';
  let sawStreamDelta = false;
  let finalFallbackText = '';
  let rawAllText = '';
  let sawStructuredJson = false;
  let usageCost = 0;
  let inputTokens = 0;
  let outputTokens = 0;

  const emitDelta = (delta: string) => {
    if (!delta) return;
    sawStreamDelta = true;
    streamedText += delta;
    onTextDelta?.(delta);
  };

  const handleJsonRecord = (obj: Record<string, unknown>): boolean => {
    const type = typeof obj.type === 'string' ? obj.type : '';

    // 1. Claude / Agy stream-json: content_block_delta / stream_event
    if (type === 'stream_event') {
      const ev = asObj(obj.event);
      const delta = ev ? asObj(ev.delta) : null;
      if (delta && typeof delta.text === 'string') {
        emitDelta(delta.text);
        return true;
      }
      if (ev && ev.type === 'content_block_start') {
        const block = asObj(ev.content_block);
        if (block?.type === 'tool_use' && typeof block.name === 'string') {
          return true;
        }
      }
      return true;
    }

    if (type === 'content_block_delta') {
      const delta = asObj(obj.delta);
      if (delta && typeof delta.text === 'string') {
        emitDelta(delta.text);
      }
      return true;
    }

    // Claude / Agy assistant summary frame
    if (type === 'assistant') {
      const msg = asObj(obj.message);
      const blocks = Array.isArray(msg?.content) ? msg.content : [];
      const joined = blocks
        .map((b) => asObj(b))
        .filter((b): b is Record<string, unknown> => Boolean(b && b.type === 'text' && typeof b.text === 'string'))
        .map((b) => String(b.text))
        .join('');
      if (joined && !sawStreamDelta) {
        finalFallbackText = joined;
      }
      return true;
    }

    // Claude / Agy / Gemini result frame
    if (type === 'result') {
      if (typeof obj.result === 'string' && obj.result && !sawStreamDelta) {
        finalFallbackText = obj.result;
      }
      if (typeof obj.total_cost_usd === 'number' && Number.isFinite(obj.total_cost_usd)) {
        usageCost = obj.total_cost_usd;
      }
      const usage = asObj(obj.usage) || asObj(obj.stats);
      if (usage) {
        if (typeof usage.input_tokens === 'number') inputTokens = usage.input_tokens;
        if (typeof usage.output_tokens === 'number') outputTokens = usage.output_tokens;
      }
      return true;
    }

    // 2. Codex --json frames
    if (type === 'item.completed') {
      const item = asObj(obj.item);
      if (item?.type === 'agent_message' && typeof item.text === 'string') {
        emitDelta(streamedText ? `\n${item.text}` : item.text);
      }
      return true;
    }
    if (type === 'turn.completed') {
      const usage = asObj(obj.usage);
      if (usage) {
        if (typeof usage.input_tokens === 'number') inputTokens = usage.input_tokens;
        if (typeof usage.output_tokens === 'number') outputTokens = usage.output_tokens;
      }
      return true;
    }

    // 3. Gemini stream-json message frame
    if (type === 'message' && obj.role === 'assistant' && typeof obj.content === 'string') {
      emitDelta(obj.content);
      return true;
    }

    // 4. OpenCode JSON frames
    if (type === 'text') {
      const part = asObj(obj.part);
      if (part && typeof part.text === 'string') {
        emitDelta(part.text);
        return true;
      }
    }

    // 5. OpenClaw --json / generic single-shot JSON replies
    if (Array.isArray(obj.payloads)) {
      const parts = obj.payloads
        .map((p) => asObj(p))
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p.text === 'string'))
        .map((p) => String(p.text));
      if (parts.length > 0) {
        finalFallbackText = parts.join('\n');
        return true;
      }
    }
    if (typeof obj.reply === 'string') {
      finalFallbackText = obj.reply;
      return true;
    }
    if (typeof obj.response === 'string') {
      finalFallbackText = obj.response;
      return true;
    }
    if (typeof obj.output_text === 'string') {
      finalFallbackText = obj.output_text;
      return true;
    }

    return Boolean(type);
  };

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        const obj = asObj(parsed);
        if (obj && handleJsonRecord(obj)) {
          sawStructuredJson = true;
          return;
        }
      } catch {
        // fallback to plain text below
      }
    }
    emitDelta(`${line}\n`);
  };

  return {
    push(chunk: string) {
      rawAllText += chunk;
      if (!structuredMode) {
        onTextDelta?.(chunk);
        return;
      }
      lineBuffer += chunk;
      let idx = lineBuffer.indexOf('\n');
      while (idx !== -1) {
        const line = lineBuffer.slice(0, idx);
        lineBuffer = lineBuffer.slice(idx + 1);
        processLine(line);
        idx = lineBuffer.indexOf('\n');
      }
    },
    finish(): ParsedCliOutput {
      if (!structuredMode) {
        return {
          text: rawAllText,
          usageCost: 0,
          inputTokens: 0,
          outputTokens: 0,
          sawStructuredJson: false,
        };
      }
      if (lineBuffer.trim()) {
        processLine(lineBuffer);
        lineBuffer = '';
      }
      if (!sawStreamDelta && finalFallbackText) {
        onTextDelta?.(finalFallbackText);
      }
      const chosen = sawStreamDelta ? streamedText : finalFallbackText || rawAllText;
      const estimatedCost =
        usageCost > 0
          ? usageCost
          : inputTokens + outputTokens > 0
            ? Number(((inputTokens * 3 + outputTokens * 15) / 1_000_000).toFixed(6))
            : 0;
      return {
        text: chosen,
        usageCost: estimatedCost,
        inputTokens,
        outputTokens,
        sawStructuredJson,
      };
    },
  };
}
