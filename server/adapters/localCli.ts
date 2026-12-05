import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CliInputMode, CliPermissionMode } from '../../shared/types.ts';
import type { AgentInternal } from '../db/repo.ts';
import {
  buildOfficeSystemPrompt,
  extractActionAndTaskMarkers,
  formatConversationTranscript,
  formatTriggerWithAttachments,
  type AgentAdapter,
  type HealthCheckResult,
  type TurnContext,
  type TurnResult,
} from './base.ts';
import {
  buildCliInvocation,
  createCliOutputParser,
  getCliDriverSpec,
  type ParsedCliOutput,
} from './cliDrivers.ts';
import { findCliExecutable, probeCliVersion } from './discover.ts';

function stripAnsi(str: string): string {
  return str.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '');
}

const BLOCKED_ENV_KEYS = new Set([
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'DYLD_INSERT_LIBRARIES',
  'DYLD_LIBRARY_PATH',
  'DYLD_FRAMEWORK_PATH',
  'NODE_OPTIONS',
]);

function sanitizeCliEnv(extraEnv?: Record<string, string>): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
  if (!extraEnv) return merged;
  for (const [rawK, rawV] of Object.entries(extraEnv)) {
    const k = rawK.trim();
    if (!k || BLOCKED_ENV_KEYS.has(k.toUpperCase())) continue;
    if (typeof rawV === 'string') {
      merged[k] = rawV;
    }
  }
  return merged;
}

function resolveValidatedWorkingDir(workingDir?: string): string {
  const trimmed = workingDir?.trim();
  if (trimmed) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(trimmed);
    } catch {
      throw new Error(`指定工作目录不存在或不可访问：${trimmed}`);
    }
    if (!stat.isDirectory()) {
      throw new Error(`指定工作路径不是目录：${trimmed}`);
    }
    return trimmed;
  }
  return process.cwd() === '/' || process.cwd().includes('.app/Contents')
    ? os.homedir()
    : process.cwd();
}

export class LocalCliAdapter implements AgentAdapter {
  readonly type = 'local_cli' as const;

  private resolveBinary(opts: {
    preset: string;
    cliCommand?: string;
    cliPathOverrides?: Record<string, string>;
  }): { binaryPath: string; rawCmd: string } {
    const preset = opts.preset || 'custom';
    const overrideCmd = preset !== 'custom' ? opts.cliPathOverrides?.[preset]?.trim() : undefined;
    const driver = getCliDriverSpec(preset);
    const candidates = [
      overrideCmd,
      opts.cliCommand?.trim(),
      ...(driver?.commands ?? (preset !== 'custom' ? [preset] : [])),
    ].filter((c): c is string => Boolean(c));

    for (const candidate of candidates) {
      const hit = findCliExecutable(candidate, overrideCmd && candidate === overrideCmd ? overrideCmd : undefined);
      if (hit) {
        return { binaryPath: hit, rawCmd: candidate };
      }
    }
    throw new Error(`未找到可执行的本地 CLI 命令: ${candidates[0] || '(空)'}`);
  }

  async runStructuredPrompt(opts: {
    preset: string;
    cliCommand?: string;
    cliArgs?: string[];
    cliExtraArgs?: string[];
    cliInputMode?: CliInputMode;
    cliPermissionMode?: CliPermissionMode;
    cliTimeoutSec?: number;
    cliEnv?: Record<string, string>;
    model?: string;
    prompt: string;
    cliPathOverrides?: Record<string, string>;
    workingDir?: string;
    streamJson?: boolean;
    signal?: AbortSignal;
    onChunk?: (text: string) => void;
  }): Promise<ParsedCliOutput> {
    const { binaryPath } = this.resolveBinary(opts);
    const cwd = resolveValidatedWorkingDir(opts.workingDir);
    const driver = getCliDriverSpec(opts.preset);
    const plan = buildCliInvocation({
      preset: opts.preset || 'custom',
      cliArgs: opts.cliArgs,
      cliInputMode: opts.cliInputMode,
      prompt: opts.prompt,
      model: opts.model,
      permissionMode: opts.cliPermissionMode,
      workingDir: opts.workingDir?.trim() || undefined,
      streamJson: Boolean(opts.streamJson),
      extraArgs: opts.cliExtraArgs,
    });

    const timeoutMs =
      Math.max(15, Math.min(600, Number(opts.cliTimeoutSec) || 90)) * 1000;
    const env = sanitizeCliEnv(opts.cliEnv);
    const parser = createCliOutputParser(plan.useStreamJsonParser, opts.onChunk);

    try {
      const stdout = await this.execProcess(
        binaryPath,
        plan.args,
        plan.stdinPayload,
        cwd,
        env,
        timeoutMs,
        opts.signal,
        (chunk) => {
          if (!plan.codexOutFile) {
            parser.push(stripAnsi(chunk));
          }
        },
        driver?.loginHint,
      );

      if (plan.codexOutFile && fs.existsSync(plan.codexOutFile)) {
        const fileText = stripAnsi(fs.readFileSync(plan.codexOutFile, 'utf8')).trim();
        if (fileText) {
          opts.onChunk?.(fileText);
          return {
            text: fileText,
            usageCost: 0,
            inputTokens: 0,
            outputTokens: 0,
            sawStructuredJson: false,
          };
        }
      }

      if (plan.useStreamJsonParser) {
        const parsed = parser.finish();
        return {
          ...parsed,
          text: stripAnsi(parsed.text).trim(),
        };
      }

      return {
        text: stripAnsi(stdout).trim(),
        usageCost: 0,
        inputTokens: 0,
        outputTokens: 0,
        sawStructuredJson: false,
      };
    } finally {
      for (const tmpFile of plan.tempFiles) {
        if (fs.existsSync(tmpFile)) {
          try {
            fs.unlinkSync(tmpFile);
          } catch {
            // ignore temp file cleanup error
          }
        }
      }
    }
  }

  async runRawPrompt(opts: {
    preset: string;
    cliCommand?: string;
    cliArgs?: string[];
    cliExtraArgs?: string[];
    cliInputMode?: CliInputMode;
    cliPermissionMode?: CliPermissionMode;
    cliTimeoutSec?: number;
    cliEnv?: Record<string, string>;
    model?: string;
    prompt: string;
    cliPathOverrides?: Record<string, string>;
    workingDir?: string;
    signal?: AbortSignal;
    onChunk?: (text: string) => void;
  }): Promise<string> {
    const res = await this.runStructuredPrompt({
      ...opts,
      streamJson: false,
    });
    return res.text;
  }

  async runTurn(ctx: TurnContext): Promise<TurnResult> {
    const preset = ctx.agent.config.cliPreset || 'custom';
    const systemPrompt = buildOfficeSystemPrompt(ctx);
    const transcript = formatConversationTranscript(ctx);
    const promptBody = formatTriggerWithAttachments(ctx);
    const fullPrompt = [
      systemPrompt,
      '',
      transcript ? `【群聊近期记录】\n${transcript}` : '',
      '',
      `【当前需要你回应】\n${promptBody}`,
    ]
      .filter(Boolean)
      .join('\n');

    const res = await this.runStructuredPrompt({
      preset,
      cliCommand: ctx.agent.config.cliCommand,
      cliArgs: ctx.agent.config.cliArgs,
      cliExtraArgs: ctx.agent.config.cliExtraArgs,
      cliInputMode: ctx.agent.config.cliInputMode,
      cliPermissionMode: ctx.agent.config.cliPermissionMode,
      cliTimeoutSec: ctx.agent.config.cliTimeoutSec,
      cliEnv: ctx.agent.config.cliEnv,
      model: ctx.agent.config.model,
      prompt: fullPrompt,
      cliPathOverrides: ctx.cliPathOverrides,
      workingDir: ctx.agent.config.workingDir,
      streamJson: true,
      signal: ctx.signal,
      onChunk: ctx.onDelta,
    });

    const parsed = extractActionAndTaskMarkers(res.text);
    return {
      text:
        parsed.cleanText ||
        (parsed.proposedActions.length
          ? `我需要申请执行受控动作：${parsed.proposedActions[0].summary}`
          : '（CLI 未返回文本）'),
      proposedActions: parsed.proposedActions,
      taskCard: parsed.taskCard,
      usageCost: res.usageCost || 0,
    };
  }

  private execProcess(
    binaryPath: string,
    args: string[],
    stdinPayload: string | null,
    cwd: string,
    env: NodeJS.ProcessEnv,
    timeoutMs: number,
    externalSignal?: AbortSignal,
    onChunk?: (text: string) => void,
    loginHint?: string,
  ): Promise<string> {
    const MAX_OUTPUT_BYTES = 512 * 1024;
    return new Promise((resolve, reject) => {
      if (externalSignal?.aborted) {
        reject(new Error('操作已取消'));
        return;
      }

      const useDetachedGroup = process.platform !== 'win32';
      const child = spawn(binaryPath, args, {
        cwd,
        detached: useDetachedGroup,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let stdoutTruncated = false;
      let settled = false;
      let suppressChunks = false;
      let cancelReason: Error | null = null;
      let killTimer: ReturnType<typeof setTimeout> | null = null;
      let forceRejectTimer: ReturnType<typeof setTimeout> | null = null;

      const terminateProcessTree = () => {
        try {
          if (useDetachedGroup && child.pid) {
            process.kill(-child.pid, 'SIGTERM');
          } else {
            child.kill('SIGTERM');
          }
        } catch {
          try {
            child.kill('SIGTERM');
          } catch {
            // ignore
          }
        }
        if (!killTimer) {
          killTimer = setTimeout(() => {
            try {
              if (useDetachedGroup && child.pid) {
                process.kill(-child.pid, 'SIGKILL');
              } else {
                child.kill('SIGKILL');
              }
            } catch {
              try {
                child.kill('SIGKILL');
              } catch {
                // ignore
              }
            }
          }, 1500);
          killTimer.unref();
        }
      };

      const cleanupTimers = () => {
        clearTimeout(timeout);
        if (killTimer) {
          clearTimeout(killTimer);
          killTimer = null;
        }
        if (forceRejectTimer) {
          clearTimeout(forceRejectTimer);
          forceRejectTimer = null;
        }
        externalSignal?.removeEventListener('abort', onAbort);
      };

      const finishError = (err: Error) => {
        if (!settled) {
          settled = true;
          cleanupTimers();
          reject(err);
        }
      };

      const triggerTermination = (err: Error) => {
        suppressChunks = true;
        if (!cancelReason) cancelReason = err;
        terminateProcessTree();
        if (!forceRejectTimer) {
          forceRejectTimer = setTimeout(() => {
            finishError(cancelReason ?? err);
          }, 2200);
          forceRejectTimer.unref();
        }
      };

      const timeout = setTimeout(() => {
        const sec = Math.round(timeoutMs / 1000);
        triggerTermination(new Error(`本地 CLI 执行超时（>${sec}s）：${path.basename(binaryPath)}`));
      }, timeoutMs);

      const onAbort = () => {
        triggerTermination(new Error('操作已取消'));
      };

      if (externalSignal) {
        externalSignal.addEventListener('abort', onAbort, { once: true });
      }

      child.stdout.on('data', (buf: Buffer) => {
        if (suppressChunks) return;
        const remaining = MAX_OUTPUT_BYTES - stdoutBytes;
        if (remaining > 0) {
          const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
          const str = slice.toString('utf8');
          stdout += str;
          stdoutBytes += slice.length;
          onChunk?.(str);
          if (buf.length > remaining && !stdoutTruncated) {
            stdoutTruncated = true;
            stdout += '\n…（输出超过 512KB 上限，已截断）';
          }
        }
      });

      child.stderr.on('data', (buf: Buffer) => {
        const remaining = MAX_OUTPUT_BYTES - stderrBytes;
        if (remaining > 0) {
          const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
          stderr += slice.toString('utf8');
          stderrBytes += slice.length;
        }
      });

      child.on('error', (err) => {
        finishError(new Error(`无法启动 CLI: ${err.message}`));
      });

      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        if (cancelReason) {
          reject(cancelReason);
          return;
        }
        if (code === 0) {
          resolve(stdout);
        } else {
          const msg = stripAnsi(stderr).trim() || `退出码 ${code}`;
          const hintSuffix = loginHint && /auth|login|key|unauthorized|token|credential|未登录/i.test(msg)
            ? `（建议：${loginHint}）`
            : '';
          reject(
            new Error(
              `本地 CLI 执行失败 (${path.basename(binaryPath)}): ${msg.slice(0, 320)}${hintSuffix}`,
            ),
          );
        }
      });

      if (stdinPayload !== null) {
        child.stdin.write(stdinPayload, 'utf8');
      }
      child.stdin.end();
    });
  }

  async healthCheck(
    agent: AgentInternal,
    cliPathOverrides?: Record<string, string>,
    opts?: { liveProbe?: boolean },
  ): Promise<HealthCheckResult> {
    const start = Date.now();
    const preset = agent.config.cliPreset || 'custom';
    const driver = getCliDriverSpec(preset);
    let binaryPath: string;
    try {
      binaryPath = this.resolveBinary({
        preset,
        cliCommand: agent.config.cliCommand,
        cliPathOverrides,
      }).binaryPath;
    } catch (err) {
      return {
        ok: false,
        message: (err as Error).message,
        hint: driver?.loginHint,
      };
    }

    try {
      resolveValidatedWorkingDir(agent.config.workingDir);
    } catch (err) {
      return {
        ok: false,
        message: (err as Error).message,
        binaryPath,
      };
    }

    const version = await probeCliVersion(binaryPath, { forceRefresh: true, timeoutMs: 2500 });
    const fastLatency = Date.now() - start;

    if (!opts?.liveProbe) {
      return {
        ok: true,
        message: version ? `已就绪 (${version} · ${binaryPath})` : `已就绪 (${binaryPath})`,
        version,
        binaryPath,
        latencyMs: fastLatency,
      };
    }

    const probeStart = Date.now();
    try {
      const output = await this.runRawPrompt({
        preset,
        cliCommand: agent.config.cliCommand,
        cliArgs: agent.config.cliArgs,
        cliExtraArgs: agent.config.cliExtraArgs,
        cliInputMode: agent.config.cliInputMode,
        cliPermissionMode: agent.config.cliPermissionMode || 'chat_only',
        cliTimeoutSec: Math.min(25, Number(agent.config.cliTimeoutSec) || 20),
        cliEnv: agent.config.cliEnv,
        model: agent.config.model,
        prompt: '请只回复两个字：就绪',
        cliPathOverrides,
        workingDir: agent.config.workingDir,
      });
      const latencyMs = Date.now() - probeStart;
      return {
        ok: true,
        message: `真实对话测试通过 (${latencyMs}ms)`,
        version,
        binaryPath,
        latencyMs,
        sampleOutput: output.slice(0, 120) || '（无输出文本）',
      };
    } catch (err) {
      return {
        ok: false,
        message: (err as Error).message,
        version,
        binaryPath,
        latencyMs: Date.now() - probeStart,
        hint: driver?.loginHint,
      };
    }
  }
}
