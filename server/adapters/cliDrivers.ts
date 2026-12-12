import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AgentTraceStep,
  CliInputMode,
  CliPermissionMode,
  CliPresetId,
  DiscoveredCli,
} from '../../shared/types.ts';

export interface CliInvocationContext {
  prompt: string;
  model?: string;
  permissionMode: CliPermissionMode;
  workingDir?: string;
  streamJson: boolean;
  extraArgs?: string[];
  sessionId?: string;
  persistSession?: boolean;
  imageFiles?: string[];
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
  supportsSessionResume?: boolean;
  loginHint: string;
  loginCommand?: string;
  authEnvKeys?: string[];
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
    suggestedModels: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2', 'claude-haiku-5-5'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    supportsSessionResume: true,
    loginHint: '如提示未登录，请在终端执行 claude auth login 完成授权',
    loginCommand: 'claude auth login',
    authEnvKeys: ['ANTHROPIC_API_KEY'],
    description: 'Anthropic 官方本地 CLI，支持流式 JSON、权限档位切换与工程目录读取',
    buildInvocation: ({ prompt, model, permissionMode, workingDir, streamJson, extraArgs, sessionId, persistSession }) => {
      const args: string[] = ['-p'];
      if (!persistSession && !sessionId) {
        args.push('--no-session-persistence');
      }
      if (sessionId) {
        args.push('--resume', sessionId);
      }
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
    suggestedModels: ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    supportsSessionResume: true,
    loginHint: '如提示未登录，请在终端执行 codex login 或配置 OPENAI_API_KEY',
    loginCommand: 'codex login',
    authEnvKeys: ['OPENAI_API_KEY'],
    description: 'OpenAI Codex 本地 CLI，支持只读/工作区写入沙盒、仓库目录指定与 JSON 流',
    buildInvocation: ({ prompt, model, permissionMode, workingDir, streamJson, extraArgs, sessionId, imageFiles }) => {
      const sandbox = permissionMode === 'workspace_write' ? 'workspace-write' : 'read-only';
      let codexOutFile: string | null = null;
      const tempFiles: string[] = [];
      if (sessionId) {
        const args = ['exec', 'resume', '--skip-git-repo-check'];
        if (streamJson) {
          args.push('--json');
        } else {
          codexOutFile = path.join(os.tmpdir(), `agent-office-codex-${crypto.randomUUID()}.txt`);
          tempFiles.push(codexOutFile);
          args.push('-o', codexOutFile);
        }
        if (model) args.push('-m', model);
        args.push('-c', `sandbox_mode="${sandbox}"`);
        if (extraArgs?.length) args.push(...extraArgs);
        for (const file of imageFiles ?? []) args.push('--image', file);
        args.push(sessionId, '-');
        return {
          args,
          stdinPayload: prompt,
          tempFiles,
          codexOutFile,
          useStreamJsonParser: streamJson,
        };
      }
      const args = ['exec', '--skip-git-repo-check', '-s', sandbox];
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
      for (const file of imageFiles ?? []) args.push('--image', file);
      args.push('--', '-');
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
    suggestedModels: ['auto', 'gemini-3.5-flash', 'gemini-2.5-pro'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    supportsSessionResume: true,
    loginHint: '如提示未认证，请在终端运行 gemini 完成 Google 登录或配置 GEMINI_API_KEY',
    loginCommand: 'gemini',
    authEnvKeys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    description: 'Google Gemini CLI，支持 stdin 长上下文透传、plan/auto_edit 模式与流式 JSON',
    buildInvocation: ({ prompt, model, permissionMode, streamJson, extraArgs, sessionId }) => {
      const approvalMode = permissionMode === 'workspace_write' ? 'auto_edit' : 'plan';
      const args = ['--approval-mode', approvalMode, '-o', streamJson ? 'stream-json' : 'text'];
      if (sessionId) args.push('--resume', sessionId);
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
    suggestedModels: ['gemini-4-neon-xhigh', 'claude-opus-5-5-high', 'claude-sonnet-5-5-high'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    supportsSessionResume: true,
    loginHint: '请确认 Antigravity 客户端或 agy CLI 已完成本机登录授权',
    loginCommand: 'agy usage',
    authEnvKeys: [],
    description: 'Antigravity 官方本地 CLI，支持多模型调度、plan/accept-edits 档位与 stream-json',
    buildInvocation: ({ prompt, model, permissionMode, workingDir, streamJson, extraArgs, sessionId }) => {
      const mode = permissionMode === 'workspace_write' ? 'accept-edits' : 'plan';
      const args = ['-p', '--mode', mode, '--output-format', streamJson ? 'stream-json' : 'text'];
      if (sessionId) args.push('--resume', sessionId);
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
    suggestedModels: ['magpie/codex/gpt-6.2-sol', 'magpie/devin/claude-opus-5-5'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    supportsSessionResume: true,
    loginHint: '如未配置模型认证，请在终端运行 opencode auth login',
    loginCommand: 'opencode auth login',
    authEnvKeys: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'MINIMAX_API_KEY'],
    description: 'OpenCode 本地编码 Agent CLI，支持 --format json 流与工作区权限控制',
    buildInvocation: ({ prompt, model, permissionMode, streamJson, extraArgs, sessionId }) => {
      const args = ['run'];
      if (permissionMode === 'workspace_write') args.push('--auto');
      if (streamJson) args.push('--format', 'json');
      if (sessionId) args.push('--session', sessionId);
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
    suggestedModels: ['claude-sonnet-5.5', 'claude-sonnet-4.5'],
    supportsPermissions: true,
    supportsStreamJson: false,
    supportsWorkingDir: true,
    loginHint: '如提示未登录，请在终端执行 kiro-cli login',
    loginCommand: 'kiro-cli login',
    authEnvKeys: ['KIRO_API_KEY'],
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
    loginCommand: 'openclaw models status',
    authEnvKeys: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'MINIMAX_API_KEY'],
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
    suggestedModels: ['qwen3-coder-next', 'qwen-3.8-flash'],
    supportsPermissions: false,
    supportsStreamJson: false,
    supportsWorkingDir: true,
    loginHint: '请在终端运行 qwen 检查账号授权或环境变量',
    loginCommand: 'qwen',
    authEnvKeys: ['DASHSCOPE_API_KEY', 'OPENAI_API_KEY'],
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
    suggestedModels: ['sonnet', 'gpt-6.2-sol', 'deepseek/deepseek-v4.1-flash'],
    supportsPermissions: true,
    supportsStreamJson: false,
    supportsWorkingDir: true,
    loginHint: '请确认 shell 已导出对应模型 API Key（如 OPENAI_API_KEY / ANTHROPIC_API_KEY）',
    authEnvKeys: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'DEEPSEEK_API_KEY'],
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
    suggestedModels: ['qwen3:8b', 'llama3.3', 'deepseek-r1:8b'],
    supportsPermissions: false,
    supportsStreamJson: false,
    supportsWorkingDir: false,
    loginHint: '请确认本机已启动 ollama serve 且已拉取目标模型（ollama pull <model>）',
    loginCommand: 'ollama serve',
    authEnvKeys: ['OLLAMA_HOST'],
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
    suggestedModels: ['claude-opus-5-5', 'claude-sonnet-5-5', 'gpt-6.2-astra'],
    supportsPermissions: true,
    supportsStreamJson: true,
    supportsWorkingDir: true,
    loginHint: '请在终端执行 cursor-agent login 完成授权',
    loginCommand: 'cursor-agent login',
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
    loginCommand: 'goose configure',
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
    loginCommand: 'amp login',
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
    loginCommand: 'copilot login',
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
    suggestedModels: ['gpt-6.2-sol', 'claude-sonnet-5-5', 'gemini-4-hydrogen'],
    supportsPermissions: false,
    supportsStreamJson: false,
    supportsWorkingDir: false,
    loginHint: '请先运行 llm keys set openai 等配置模型密钥或安装对应插件',
    loginCommand: 'llm keys set openai',
    authEnvKeys: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY'],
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
  sessionId?: string;
  persistSession?: boolean;
  imageFiles?: string[];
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
      sessionId: opts.sessionId,
      persistSession: opts.persistSession,
      imageFiles: opts.imageFiles,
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
  sessionId?: string;
  traceSteps?: AgentTraceStep[];
}

function asObj(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function friendlyToolTitle(toolName: string): string {
  const lower = toolName.toLowerCase();
  if (/^(read|read_file|view_file|fs_read)$/.test(lower) || lower.includes('read_file')) {
    return '读取文件';
  }
  if (
    /^(edit|write|edit_file|write_file|multiedit|replace_file_content|fs_write)$/.test(lower) ||
    lower.includes('write_file') ||
    lower.includes('edit_file')
  ) {
    return '编辑文件';
  }
  if (
    /^(bash|run_command|execute_command|shell|command_execution|terminal)$/.test(lower) ||
    lower.includes('command')
  ) {
    return '执行命令';
  }
  if (
    /^(grep|glob|grep_search|find_by_name|batch_search|list_dir)$/.test(lower) ||
    lower.includes('search')
  ) {
    return '检索代码';
  }
  if (/^(websearch|webfetch|search_web|fetch)$/.test(lower) || lower.includes('web')) {
    return '联网检索';
  }
  return toolName;
}

function summarizeToolInput(input: unknown): string | undefined {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    return trimmed ? trimmed.slice(0, 180) : undefined;
  }
  const obj = asObj(input);
  if (!obj) return undefined;
  const candidateKeys = [
    'file_path',
    'path',
    'Path',
    'TargetFile',
    'command',
    'CommandLine',
    'cmd',
    'pattern',
    'Query',
    'query',
    'url',
    'SearchPath',
  ];
  for (const key of candidateKeys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim().slice(0, 180);
    }
  }
  const keys = Object.keys(obj);
  if (keys.length === 0) return undefined;
  try {
    return JSON.stringify(obj).slice(0, 180);
  } catch {
    return undefined;
  }
}

export function createCliOutputParser(
  structuredMode: boolean,
  onTextDelta?: (text: string) => void,
  onTraceStep?: (step: AgentTraceStep) => void,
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
  let sessionId: string | undefined;

  const MAX_TRACE_STEPS = 40;
  const traceSteps: AgentTraceStep[] = [];
  const stepIndexById = new Map<string, number>();
  const activeBlocks = new Map<
    number,
    {
      id: string;
      kind: 'thinking' | 'tool_use';
      name?: string;
      rawInput: string;
      thinkingText: string;
      lastEmittedThinkingLen: number;
    }
  >();

  const captureSessionId = (val: unknown) => {
    if (sessionId || typeof val !== 'string') return;
    const trimmed = val.trim();
    if (trimmed.length >= 4 && trimmed.length <= 160 && !/\s/.test(trimmed)) {
      sessionId = trimmed;
    }
  };

  const upsertStep = (
    input: Omit<AgentTraceStep, 'startedAt'> & { startedAt?: number },
    emit = true,
  ): AgentTraceStep | undefined => {
    const existingIdx = stepIndexById.get(input.id);
    if (existingIdx !== undefined) {
      const prev = traceSteps[existingIdx];
      const nextStatus = input.status;
      const computedDuration =
        input.durationMs !== undefined
          ? input.durationMs
          : prev.status === 'running' && nextStatus !== 'running'
            ? Math.max(1, Date.now() - prev.startedAt)
            : prev.durationMs;
      const updated: AgentTraceStep = {
        ...prev,
        ...input,
        detail: input.detail !== undefined ? input.detail : prev.detail,
        toolName: input.toolName !== undefined ? input.toolName : prev.toolName,
        startedAt: prev.startedAt,
        durationMs: computedDuration,
      };
      traceSteps[existingIdx] = updated;
      if (emit) onTraceStep?.({ ...updated });
      return updated;
    }

    if (traceSteps.length >= MAX_TRACE_STEPS) return undefined;
    const created: AgentTraceStep = {
      id: input.id,
      kind: input.kind,
      title: input.title,
      detail: input.detail,
      toolName: input.toolName,
      status: input.status,
      startedAt: input.startedAt ?? Date.now(),
      durationMs: input.durationMs,
    };
    stepIndexById.set(created.id, traceSteps.length);
    traceSteps.push(created);
    if (emit) onTraceStep?.({ ...created });
    return created;
  };

  const emitDelta = (delta: string) => {
    if (!delta) return;
    sawStreamDelta = true;
    streamedText += delta;
    onTextDelta?.(delta);
  };

  const handleJsonRecord = (obj: Record<string, unknown>): boolean => {
    const type = typeof obj.type === 'string' ? obj.type : '';
    captureSessionId(obj.session_id ?? obj.conversation_id ?? obj.thread_id ?? obj.sessionID);
    const partObj = asObj(obj.part);
    if (partObj?.sessionID) {
      captureSessionId(partObj.sessionID);
    }

    // 1. Claude / Agy stream-json: content_block_delta / stream_event
    if (type === 'stream_event') {
      const ev = asObj(obj.event);
      const delta = ev ? asObj(ev.delta) : null;
      const blockIndex = typeof ev?.index === 'number' ? ev.index : -1;

      if (ev?.type === 'content_block_start') {
        const block = asObj(ev.content_block);
        if (block?.type === 'thinking') {
          const id = `think-${blockIndex >= 0 ? blockIndex : traceSteps.length}`;
          const initial = typeof block.thinking === 'string' ? block.thinking : '';
          activeBlocks.set(blockIndex, {
            id,
            kind: 'thinking',
            rawInput: '',
            thinkingText: initial,
            lastEmittedThinkingLen: initial.length,
          });
          upsertStep({
            id,
            kind: 'thinking',
            title: '思考分析',
            detail: initial ? initial.slice(-200) : undefined,
            status: 'running',
          });
          return true;
        }
        if (block?.type === 'tool_use' && typeof block.name === 'string') {
          const id =
            typeof block.id === 'string' && block.id
              ? block.id
              : `tool-${blockIndex >= 0 ? blockIndex : traceSteps.length}`;
          activeBlocks.set(blockIndex, {
            id,
            kind: 'tool_use',
            name: block.name,
            rawInput: '',
            thinkingText: '',
            lastEmittedThinkingLen: 0,
          });
          upsertStep({
            id,
            kind: 'tool_use',
            title: friendlyToolTitle(block.name),
            toolName: block.name,
            detail: summarizeToolInput(block.input),
            status: 'running',
          });
          return true;
        }
      }

      if (ev?.type === 'content_block_delta' || (delta && typeof delta.text === 'string')) {
        if (delta && typeof delta.text === 'string') {
          emitDelta(delta.text);
          return true;
        }
        const active = activeBlocks.get(blockIndex);
        if (active && delta) {
          if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
            active.thinkingText = (active.thinkingText + delta.thinking).slice(-800);
            const shouldEmit =
              active.thinkingText.length - active.lastEmittedThinkingLen >= 60;
            if (shouldEmit) {
              active.lastEmittedThinkingLen = active.thinkingText.length;
              upsertStep({
                id: active.id,
                kind: 'thinking',
                title: '思考分析',
                detail: active.thinkingText.slice(-200),
                status: 'running',
              });
            }
          } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
            if (active.rawInput.length < 600) {
              active.rawInput += delta.partial_json;
            }
          }
        }
        return true;
      }

      if (ev?.type === 'content_block_stop') {
        const active = activeBlocks.get(blockIndex);
        if (active) {
          activeBlocks.delete(blockIndex);
          if (active.kind === 'thinking') {
            upsertStep({
              id: active.id,
              kind: 'thinking',
              title: '思考分析',
              detail: active.thinkingText ? active.thinkingText.slice(-200) : undefined,
              status: 'done',
            });
          } else if (active.kind === 'tool_use' && active.rawInput) {
            try {
              const parsedInput = JSON.parse(active.rawInput) as unknown;
              const detail = summarizeToolInput(parsedInput);
              if (detail) {
                upsertStep({
                  id: active.id,
                  kind: 'tool_use',
                  title: friendlyToolTitle(active.name || 'tool'),
                  toolName: active.name,
                  detail,
                  status: 'running',
                });
              }
            } catch {
              // partial or malformed JSON fragment
            }
          }
        }
        return true;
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
      const textParts: string[] = [];
      blocks.forEach((rawBlock, idx) => {
        const block = asObj(rawBlock);
        if (!block) return;
        if (block.type === 'text' && typeof block.text === 'string') {
          textParts.push(block.text);
        } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
          const id = `think-asst-${idx}`;
          if (!stepIndexById.has(id) && traceSteps.every((s) => s.kind !== 'thinking')) {
            upsertStep({
              id,
              kind: 'thinking',
              title: '思考分析',
              detail: block.thinking.slice(-200),
              status: 'done',
            });
          }
        } else if (block.type === 'tool_use' && typeof block.name === 'string') {
          const id =
            typeof block.id === 'string' && block.id ? block.id : `tool-${block.name}-${idx}`;
          const existingIdx = stepIndexById.get(id);
          const existing = existingIdx !== undefined ? traceSteps[existingIdx] : undefined;
          upsertStep({
            id,
            kind: 'tool_use',
            title: friendlyToolTitle(block.name),
            toolName: block.name,
            detail: summarizeToolInput(block.input),
            status: existing && existing.status !== 'running' ? existing.status : 'running',
          });
        }
      });
      const joined = textParts.join('');
      if (joined && !sawStreamDelta) {
        finalFallbackText = joined;
      }
      return true;
    }

    // Claude / Agy tool_result frame
    if (type === 'user') {
      const msg = asObj(obj.message);
      const blocks = Array.isArray(msg?.content) ? msg.content : [];
      for (const rawBlock of blocks) {
        const block = asObj(rawBlock);
        if (block?.type === 'tool_result' && typeof block.tool_use_id === 'string') {
          const idx = stepIndexById.get(block.tool_use_id);
          if (idx !== undefined) {
            const prev = traceSteps[idx];
            upsertStep({
              id: prev.id,
              kind: prev.kind,
              title: prev.title,
              toolName: prev.toolName,
              detail: prev.detail,
              status: block.is_error === true ? 'error' : 'done',
            });
          }
        }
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
    if (type === 'thread.started') {
      captureSessionId(obj.thread_id);
      return true;
    }
    if (type === 'item.started' || type === 'item.updated' || type === 'item.completed') {
      const item = asObj(obj.item);
      const isCompleted = type === 'item.completed';
      if (isCompleted && item?.type === 'agent_message' && typeof item.text === 'string') {
        emitDelta(streamedText ? `\n${item.text}` : item.text);
        return true;
      }
      if (item && typeof item.type === 'string' && item.type !== 'agent_message') {
        const itemId =
          typeof item.id === 'string' && item.id
            ? item.id
            : `codex-${item.type}-${traceSteps.length}`;
        const status = isCompleted ? 'done' : 'running';
        if (item.type === 'reasoning') {
          upsertStep({
            id: itemId,
            kind: 'thinking',
            title: '推理思考',
            detail: typeof item.text === 'string' ? item.text.slice(0, 200) : undefined,
            status,
          });
        } else if (item.type === 'command_execution') {
          const exitCode = typeof item.exit_code === 'number' ? item.exit_code : 0;
          upsertStep({
            id: itemId,
            kind: 'tool_use',
            title: '执行命令',
            toolName: 'shell',
            detail: typeof item.command === 'string' ? item.command.slice(0, 180) : undefined,
            status: isCompleted ? (exitCode !== 0 ? 'error' : 'done') : 'running',
          });
        } else if (item.type === 'file_change') {
          const changes = Array.isArray(item.changes)
            ? item.changes
                .map((c) => asObj(c)?.path)
                .filter((p): p is string => typeof p === 'string')
                .slice(0, 3)
                .join(', ')
            : undefined;
          upsertStep({
            id: itemId,
            kind: 'tool_use',
            title: '修改文件',
            toolName: 'file_change',
            detail: changes || undefined,
            status,
          });
        } else if (item.type === 'mcp_tool_call') {
          const tName = typeof item.tool === 'string' ? item.tool : 'mcp_tool';
          upsertStep({
            id: itemId,
            kind: 'tool_use',
            title: friendlyToolTitle(tName),
            toolName: tName,
            detail: summarizeToolInput(item.arguments),
            status: isCompleted ? (item.error ? 'error' : 'done') : 'running',
          });
        } else if (item.type === 'web_search') {
          upsertStep({
            id: itemId,
            kind: 'tool_use',
            title: '联网检索',
            toolName: 'web_search',
            detail: typeof item.query === 'string' ? item.query.slice(0, 180) : undefined,
            status,
          });
        }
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

    // 3. Gemini stream-json frames
    if (type === 'init') {
      captureSessionId(obj.session_id);
      return true;
    }
    if (type === 'tool_use') {
      const tName =
        typeof obj.tool_name === 'string'
          ? obj.tool_name
          : typeof partObj?.tool === 'string'
            ? partObj.tool
            : 'tool';
      const id =
        typeof obj.tool_id === 'string' && obj.tool_id
          ? obj.tool_id
          : typeof partObj?.callID === 'string' && partObj.callID
            ? partObj.callID
            : `tool-${traceSteps.length}`;
      const stateObj = asObj(partObj?.state);
      const rawStatus = typeof stateObj?.status === 'string' ? stateObj.status : '';
      const status =
        rawStatus === 'completed' ? 'done' : rawStatus === 'error' ? 'error' : 'running';
      upsertStep({
        id,
        kind: 'tool_use',
        title: friendlyToolTitle(tName),
        toolName: tName,
        detail: summarizeToolInput(obj.parameters ?? obj.input ?? stateObj?.input),
        status,
      });
      return true;
    }
    if (type === 'tool_result') {
      const id =
        typeof obj.tool_id === 'string'
          ? obj.tool_id
          : typeof obj.id === 'string'
            ? obj.id
            : '';
      if (id && stepIndexById.has(id)) {
        const prev = traceSteps[stepIndexById.get(id)!];
        upsertStep({
          id: prev.id,
          kind: prev.kind,
          title: prev.title,
          toolName: prev.toolName,
          detail: prev.detail,
          status: obj.status === 'error' ? 'error' : 'done',
        });
      }
      return true;
    }
    if (type === 'message' && obj.role === 'assistant' && typeof obj.content === 'string') {
      emitDelta(obj.content);
      return true;
    }

    // 4. OpenCode JSON frames
    if (type === 'text') {
      if (partObj && typeof partObj.text === 'string') {
        emitDelta(partObj.text);
        return true;
      }
    }
    if (type === 'reasoning' && partObj && typeof partObj.text === 'string') {
      upsertStep({
        id: typeof partObj.id === 'string' ? partObj.id : `reason-${traceSteps.length}`,
        kind: 'thinking',
        title: '推理思考',
        detail: partObj.text.slice(-200),
        status: 'done',
      });
      return true;
    }
    if (partObj?.type === 'tool' && typeof partObj.tool === 'string') {
      const stateObj = asObj(partObj.state);
      const rawStatus = typeof stateObj?.status === 'string' ? stateObj.status : '';
      const id =
        typeof partObj.callID === 'string' && partObj.callID
          ? partObj.callID
          : `oc-tool-${traceSteps.length}`;
      upsertStep({
        id,
        kind: 'tool_use',
        title: friendlyToolTitle(partObj.tool),
        toolName: partObj.tool,
        detail: summarizeToolInput(stateObj?.input),
        status: rawStatus === 'completed' ? 'done' : rawStatus === 'error' ? 'error' : 'running',
      });
      return true;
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
      const now = Date.now();
      for (let i = 0; i < traceSteps.length; i += 1) {
        if (traceSteps[i].status === 'running') {
          traceSteps[i] = {
            ...traceSteps[i],
            status: 'done',
            durationMs: traceSteps[i].durationMs ?? Math.max(1, now - traceSteps[i].startedAt),
          };
        }
      }
      return {
        text: chosen,
        usageCost: estimatedCost,
        inputTokens,
        outputTokens,
        sawStructuredJson,
        sessionId,
        ...(traceSteps.length > 0 ? { traceSteps } : {}),
      };
    },
  };
}
