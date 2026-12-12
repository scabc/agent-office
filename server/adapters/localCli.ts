import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type {
  AgentTraceStep,
  CliDiagnosticMeta,
  CliInputMode,
  CliPermissionMode,
} from '../../shared/types.ts';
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

export const DEFAULT_CLI_TOTAL_TIMEOUT_SEC = 600;
export const MAX_CLI_TOTAL_TIMEOUT_SEC = 3600;
export const DEFAULT_CLI_IDLE_TIMEOUT_SEC = 180;
export const MAX_CLI_IDLE_TIMEOUT_SEC = 1800;

export function resolveCliTimeoutPolicy(opts: {
  cliTimeoutSec?: number;
  cliIdleTimeoutSec?: number;
}): { totalMs: number; idleMs: number } {
  let totalMs: number;
  if (opts.cliTimeoutSec === 0) {
    totalMs = 0;
  } else if (
    typeof opts.cliTimeoutSec === 'number' &&
    Number.isFinite(opts.cliTimeoutSec) &&
    opts.cliTimeoutSec > 0
  ) {
    totalMs = Math.max(15, Math.min(MAX_CLI_TOTAL_TIMEOUT_SEC, Math.round(opts.cliTimeoutSec))) * 1000;
  } else {
    totalMs = DEFAULT_CLI_TOTAL_TIMEOUT_SEC * 1000;
  }

  let idleMs: number;
  if (opts.cliIdleTimeoutSec === 0) {
    idleMs = 0;
  } else if (
    typeof opts.cliIdleTimeoutSec === 'number' &&
    Number.isFinite(opts.cliIdleTimeoutSec) &&
    opts.cliIdleTimeoutSec > 0
  ) {
    idleMs = Math.max(15, Math.min(MAX_CLI_IDLE_TIMEOUT_SEC, Math.round(opts.cliIdleTimeoutSec))) * 1000;
  } else {
    idleMs = DEFAULT_CLI_IDLE_TIMEOUT_SEC * 1000;
  }

  return { totalMs, idleMs };
}

export class CliExecutionError extends Error {
  readonly diagnostic: CliDiagnosticMeta;

  constructor(message: string, diagnostic: CliDiagnosticMeta) {
    super(message);
    this.name = 'CliExecutionError';
    this.diagnostic = diagnostic;
  }
}

function stripAnsi(str: string): string {
  return str.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '');
}

function sanitizeArgsForDiagnostic(args: string[]): string {
  return args
    .map((a) => (a.length > 80 ? `<prompt:${a.length} chars>` : a))
    .join(' ')
    .slice(0, 260);
}

export function isCliInvalidSessionError(err: unknown): boolean {
  const parts: string[] = [];
  if (err instanceof Error) parts.push(err.message);
  if (err instanceof CliExecutionError && err.diagnostic.stderrSnippet) {
    parts.push(err.diagnostic.stderrSnippet);
  }
  const combined = parts.join('\n');
  if (!combined) return false;
  return /session[^\n]*(?:not found|invalid|expired|unknown|does not exist|missing|no longer)|(?:invalid|expired|unknown|missing)\s+session|could not find (?:session|conversation|thread)|no conversation found|thread[^\n]*(?:not found|missing|expired)|cannot resume|failed to resume/i.test(
    combined,
  );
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
    cliIdleTimeoutSec?: number;
    timeoutOverrideMs?: { totalMs?: number; idleMs?: number };
    cliEnv?: Record<string, string>;
    model?: string;
    prompt: string;
    cliPathOverrides?: Record<string, string>;
    workingDir?: string;
    streamJson?: boolean;
    sessionId?: string;
    persistSession?: boolean;
    imageFiles?: string[];
    signal?: AbortSignal;
    onChunk?: (text: string) => void;
    onTrace?: (step: AgentTraceStep) => void;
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
      sessionId: opts.sessionId,
      persistSession: opts.persistSession,
      imageFiles: opts.imageFiles,
    });

    const policy = resolveCliTimeoutPolicy(opts);
    const timeouts = {
      totalMs: opts.timeoutOverrideMs?.totalMs ?? policy.totalMs,
      idleMs: opts.timeoutOverrideMs?.idleMs ?? policy.idleMs,
    };
    const env = sanitizeCliEnv(opts.cliEnv);
    const parser = createCliOutputParser(plan.useStreamJsonParser, opts.onChunk, opts.onTrace);

    try {
      const stdout = await this.execProcess(
        binaryPath,
        plan.args,
        plan.stdinPayload,
        cwd,
        env,
        timeouts,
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
    cliIdleTimeoutSec?: number;
    timeoutOverrideMs?: { totalMs?: number; idleMs?: number };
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

  private buildIncrementalResumePrompt(ctx: TurnContext): string {
    const agentMap = new Map(ctx.allAgents.map((a) => [a.id, a.name]));
    let lastSelfIdx = -1;
    for (let i = ctx.recentMessages.length - 1; i >= 0; i -= 1) {
      const m = ctx.recentMessages[i];
      if (m.sender_type === 'agent' && m.sender_id === ctx.agent.id) {
        lastSelfIdx = i;
        break;
      }
    }
    const deltaMsgs =
      lastSelfIdx >= 0
        ? ctx.recentMessages.slice(lastSelfIdx + 1).slice(-6)
        : ctx.recentMessages.slice(-4);
    const recentDeltaText = deltaMsgs
      .map((m) => {
        const who =
          m.sender_type === 'user'
            ? '老板(用户)'
            : m.sender_type === 'system'
              ? '系统'
              : agentMap.get(m.sender_id) || m.sender_id;
        return `[${who}]: ${m.content}`;
      })
      .join('\n');
    const promptBody = formatTriggerWithAttachments(ctx);
    return [
      recentDeltaText ? `【群聊新增消息（自你上次发言以来）】\n${recentDeltaText}` : '',
      `【当前需要你回应（第 ${ctx.hop}/${ctx.maxHops} 轮）】\n${promptBody}`,
      '如需要协作可继续 @同事名；若涉及花钱或不可撤销动作，末尾另起一行输出 <<<OFFICE_ACTION {"actionName":"...","summary":"...","estimatedCost":0,"payload":{}}>>>',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  async runTurn(ctx: TurnContext): Promise<TurnResult> {
    const imageRefs = ctx.agent.config.cliPreset === 'codex' ? (ctx.attachments ?? []).filter(a => a.isImage) : [];
    if (!imageRefs.length) return this.runTurnWithImages(ctx, []);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-cli-input-'));
    try {
      const imageFiles = imageRefs.map((image, i) => {
        const extension = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' } as Record<string, string>)[image.mimeType];
        if (!extension || !image.base64Data) throw new Error('图片附件缺失或格式不受支持，未启动 Codex');
        const file = path.join(dir, `image-${i + 1}.${extension}`);
        fs.writeFileSync(file, Buffer.from(image.base64Data, 'base64'), { mode: 0o600, flag: 'wx' });
        return file;
      });
      return await this.runTurnWithImages(ctx, imageFiles);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  private async runTurnWithImages(ctx: TurnContext, imageFiles: string[]): Promise<TurnResult> {
    const turnStart = Date.now();
    const preset = ctx.agent.config.cliPreset || 'custom';
    const driver = getCliDriverSpec(preset);
    const allowSession = Boolean(
      driver?.supportsSessionResume && ctx.agent.config.cliSessionResume !== false,
    );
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

    const baseOpts = {
      preset,
      cliCommand: ctx.agent.config.cliCommand,
      cliArgs: ctx.agent.config.cliArgs,
      cliExtraArgs: ctx.agent.config.cliExtraArgs,
      cliInputMode: ctx.agent.config.cliInputMode,
      cliPermissionMode: ctx.agent.config.cliPermissionMode,
      cliTimeoutSec: ctx.agent.config.cliTimeoutSec,
      cliIdleTimeoutSec: ctx.agent.config.cliIdleTimeoutSec,
      cliEnv: ctx.agent.config.cliEnv,
      model: ctx.agent.config.model,
      cliPathOverrides: ctx.cliPathOverrides,
      workingDir: ctx.agent.config.workingDir,
      streamJson: true,
      persistSession: allowSession,
      imageFiles,
      signal: ctx.signal,
      onChunk: ctx.onDelta,
      onTrace: ctx.onTrace,
    };

    let res: ParsedCliOutput;
    let resumedOk = false;
    let sessionInvalidated = false;

    if (allowSession && ctx.resumeSessionId) {
      try {
        res = await this.runStructuredPrompt({
          ...baseOpts,
          sessionId: ctx.resumeSessionId,
          prompt: this.buildIncrementalResumePrompt(ctx),
        });
        resumedOk = true;
      } catch (err) {
        if (ctx.signal?.aborted || !isCliInvalidSessionError(err)) {
          throw err;
        }
        sessionInvalidated = true;
        ctx.onSessionInvalidated?.();
        ctx.onTrace?.({
          id: `session-reset-${Date.now()}`,
          kind: 'status',
          title: '会话已过期，自动开启新会话',
          detail: (err as Error).message.slice(0, 120),
          status: 'done',
          startedAt: Date.now(),
        });
        res = await this.runStructuredPrompt({
          ...baseOpts,
          sessionId: undefined,
          prompt: fullPrompt,
        });
      }
    } else {
      res = await this.runStructuredPrompt({
        ...baseOpts,
        prompt: fullPrompt,
      });
    }

    const parsed = extractActionAndTaskMarkers(res.text);
    const resolvedSessionId =
      res.sessionId || (resumedOk ? ctx.resumeSessionId : undefined);
    return {
      text:
        parsed.cleanText ||
        (parsed.proposedActions.length
          ? `我需要申请执行受控动作：${parsed.proposedActions[0].summary}`
          : '（CLI 未返回文本）'),
      proposedActions: parsed.proposedActions,
      taskCard: parsed.taskCard,
      usageCost: res.usageCost || 0,
      ...(res.traceSteps && res.traceSteps.length > 0 ? { traceSteps: res.traceSteps } : {}),
      ...(resolvedSessionId ? { cliSessionId: resolvedSessionId } : {}),
      ...(resumedOk ? { cliResumed: true } : {}),
      ...(sessionInvalidated ? { sessionInvalidated: true } : {}),
      durationMs: Math.max(1, Date.now() - turnStart),
    };
  }

  private execProcess(
    binaryPath: string,
    args: string[],
    stdinPayload: string | null,
    cwd: string,
    env: NodeJS.ProcessEnv,
    timeouts: { totalMs: number; idleMs: number },
    externalSignal?: AbortSignal,
    onChunk?: (text: string) => void,
    loginHint?: string,
  ): Promise<string> {
    const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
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
      const stdoutDecoder = new StringDecoder('utf8');
      const stderrDecoder = new StringDecoder('utf8');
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

      let totalTimer: ReturnType<typeof setTimeout> | null = null;
      let idleTimer: ReturnType<typeof setTimeout> | null = null;

      const cleanupTimers = () => {
        if (totalTimer) {
          clearTimeout(totalTimer);
          totalTimer = null;
        }
        if (idleTimer) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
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

      if (timeouts.totalMs > 0) {
        totalTimer = setTimeout(() => {
          const sec = Math.round(timeouts.totalMs / 1000);
          triggerTermination(new Error(`本地 CLI 总执行超时（>${sec}s）：${path.basename(binaryPath)}`));
        }, timeouts.totalMs);
        totalTimer.unref();
      }

      const resetIdleTimer = () => {
        if (timeouts.idleMs <= 0 || settled || suppressChunks) return;
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          const sec = Math.round(timeouts.idleMs / 1000);
          triggerTermination(
            new Error(`本地 CLI 长时间无输出超时（连续 ${sec}s 无响应）：${path.basename(binaryPath)}`),
          );
        }, timeouts.idleMs);
        idleTimer.unref();
      };

      resetIdleTimer();

      const onAbort = () => {
        triggerTermination(new Error('操作已取消'));
      };

      if (externalSignal) {
        externalSignal.addEventListener('abort', onAbort, { once: true });
      }

      child.stdout.on('data', (buf: Buffer) => {
        if (suppressChunks) return;
        if (buf.length > 0) resetIdleTimer();
        const remaining = MAX_OUTPUT_BYTES - stdoutBytes;
        if (remaining > 0) {
          const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
          stdoutBytes += slice.length;
          const str = stdoutDecoder.write(slice);
          if (str) {
            stdout += str;
            onChunk?.(str);
          }
          if (buf.length > remaining && !stdoutTruncated) {
            const tail = stdoutDecoder.end();
            if (tail) {
              stdout += tail;
              onChunk?.(tail);
            }
            stdoutTruncated = true;
            stdout += '\n…（输出超过 2MB 上限，已截断）';
          }
        }
      });

      child.stderr.on('data', (buf: Buffer) => {
        if (buf.length > 0 && !suppressChunks) resetIdleTimer();
        const remaining = MAX_OUTPUT_BYTES - stderrBytes;
        if (remaining > 0) {
          const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
          stderrBytes += slice.length;
          const str = stderrDecoder.write(slice);
          if (str) stderr += str;
        }
      });

      child.on('error', (err) => {
        finishError(
          new CliExecutionError(`无法启动 CLI: ${err.message}`, {
            command: path.basename(binaryPath),
            argsPreview: sanitizeArgsForDiagnostic(args),
            exitCode: null,
            stderrSnippet: err.message.slice(0, 240),
            workingDir: cwd,
            hint: loginHint,
          }),
        );
      });

      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        if (!stdoutTruncated) {
          const stdoutTail = stdoutDecoder.end();
          if (stdoutTail) {
            stdout += stdoutTail;
            if (!suppressChunks) onChunk?.(stdoutTail);
          }
        }
        const stderrTail = stderrDecoder.end();
        if (stderrTail) {
          stderr += stderrTail;
        }
        if (cancelReason) {
          reject(cancelReason);
          return;
        }
        if (code === 0) {
          resolve(stdout);
        } else {
          const cleanErr = stripAnsi(stderr).trim();
          const msg = cleanErr || `退出码 ${code}`;
          const hintSuffix = loginHint && /auth|login|key|unauthorized|token|credential|未登录/i.test(msg)
            ? `（建议：${loginHint}）`
            : '';
          reject(
            new CliExecutionError(
              `本地 CLI 执行失败 (${path.basename(binaryPath)}): ${msg.slice(0, 320)}${hintSuffix}`,
              {
                command: path.basename(binaryPath),
                argsPreview: sanitizeArgsForDiagnostic(args),
                exitCode: code,
                stderrSnippet: cleanErr ? cleanErr.slice(0, 420) : undefined,
                workingDir: cwd,
                hint: loginHint,
              },
            ),
          );
        }
      });

      child.stdin.on('error', () => {
        // Ignore EPIPE / premature stdin close from fast-exiting child
      });
      if (stdinPayload !== null) {
        child.stdin.end(stdinPayload, 'utf8');
      } else {
        child.stdin.end();
      }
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
        cliTimeoutSec:
          typeof agent.config.cliTimeoutSec === 'number' && agent.config.cliTimeoutSec > 0
            ? Math.min(25, agent.config.cliTimeoutSec)
            : 20,
        cliIdleTimeoutSec: 20,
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
