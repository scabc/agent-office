import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
import { findCliExecutable } from './discover.ts';

function stripAnsi(str: string): string {
  return str.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '');
}

export class LocalCliAdapter implements AgentAdapter {
  readonly type = 'local_cli' as const;

  async runRawPrompt(opts: {
    preset: string;
    cliCommand?: string;
    cliArgs?: string[];
    model?: string;
    prompt: string;
    cliPathOverrides?: Record<string, string>;
    workingDir?: string;
    signal?: AbortSignal;
    onChunk?: (text: string) => void;
  }): Promise<string> {
    const preset = opts.preset || 'custom';
    const overrideCmd = preset !== 'custom' ? opts.cliPathOverrides?.[preset]?.trim() : undefined;
    const rawCmd =
      overrideCmd || opts.cliCommand?.trim() || (preset !== 'custom' ? preset : '');
    const binaryPath = findCliExecutable(rawCmd, overrideCmd);
    if (!binaryPath) {
      throw new Error(`未找到可执行的本地 CLI 命令: ${rawCmd || '(空)'}`);
    }

    const fullPrompt = opts.prompt;
    let args: string[] = [];
    let stdinPayload: string | null = fullPrompt;
    let codexOutFile: string | null = null;
    const model = opts.model?.trim();

    if (preset === 'claude') {
      args = ['-p', '--output-format', 'text', '--no-session-persistence', '--tools', ''];
      if (model) args.push('--model', model);
    } else if (preset === 'codex') {
      codexOutFile = path.join(os.tmpdir(), `agent-office-codex-${crypto.randomUUID()}.txt`);
      args = ['exec', '--skip-git-repo-check', '-s', 'read-only', '-o', codexOutFile];
      if (model) args.push('-m', model);
      args.push('-');
    } else if (preset === 'gemini') {
      args = ['-p', fullPrompt, '-o', 'text', '--approval-mode', 'plan'];
      if (model) args.push('-m', model);
      stdinPayload = null;
    } else if (preset === 'opencode') {
      args = ['run', fullPrompt];
      stdinPayload = null;
    } else if (preset === 'qwen') {
      args = ['-p', fullPrompt];
      if (model) args.push('-m', model);
      stdinPayload = null;
    } else if (preset === 'aider') {
      args = ['--message', fullPrompt, '--no-auto-commits', '--yes-always', '--no-pretty'];
      if (model) args.push('--model', model);
      stdinPayload = null;
    } else if (preset === 'ollama') {
      args = ['run', model || 'qwen2.5:7b', fullPrompt];
      stdinPayload = null;
    } else {
      const configuredArgs = opts.cliArgs ?? [];
      let replaced = false;
      args = configuredArgs.map((arg) => {
        if (arg.includes('{{prompt}}')) {
          replaced = true;
          return arg.replace(/\{\{prompt\}\}/g, fullPrompt);
        }
        return arg;
      });
      if (replaced) stdinPayload = null;
    }

    const safeDefaultCwd =
      process.cwd() === '/' || process.cwd().includes('.app/Contents')
        ? os.homedir()
        : process.cwd();
    const cwd = opts.workingDir?.trim() || safeDefaultCwd;

    try {
      const stdout = await this.execProcess(binaryPath, args, stdinPayload, cwd, opts.signal, (chunk) => {
        if (!codexOutFile && opts.onChunk) {
          opts.onChunk(stripAnsi(chunk));
        }
      });

      let rawOutput = stdout;
      if (codexOutFile && fs.existsSync(codexOutFile)) {
        const fileText = fs.readFileSync(codexOutFile, 'utf8').trim();
        if (fileText) {
          rawOutput = fileText;
          opts.onChunk?.(fileText);
        }
      }

      return stripAnsi(rawOutput).trim();
    } finally {
      if (codexOutFile && fs.existsSync(codexOutFile)) {
        try {
          fs.unlinkSync(codexOutFile);
        } catch {
          // ignore cleanup failure
        }
      }
    }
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

    const cleaned = await this.runRawPrompt({
      preset,
      cliCommand: ctx.agent.config.cliCommand,
      cliArgs: ctx.agent.config.cliArgs,
      model: ctx.agent.config.model,
      prompt: fullPrompt,
      cliPathOverrides: ctx.cliPathOverrides,
      workingDir: ctx.agent.config.workingDir,
      signal: ctx.signal,
      onChunk: ctx.onDelta,
    });

    const parsed = extractActionAndTaskMarkers(cleaned);
    return {
      text:
        parsed.cleanText ||
        (parsed.proposedActions.length
          ? `我需要申请执行受控动作：${parsed.proposedActions[0].summary}`
          : '（CLI 未返回文本）'),
      proposedActions: parsed.proposedActions,
      taskCard: parsed.taskCard,
      usageCost: 0,
    };
  }

  private execProcess(
    binaryPath: string,
    args: string[],
    stdinPayload: string | null,
    cwd: string,
    externalSignal?: AbortSignal,
    onChunk?: (text: string) => void,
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
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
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
        triggerTermination(new Error(`本地 CLI 执行超时（>90s）：${path.basename(binaryPath)}`));
      }, 90_000);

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
          reject(new Error(`本地 CLI 执行失败 (${path.basename(binaryPath)}): ${msg.slice(0, 320)}`));
        }
      });

      if (stdinPayload !== null) {
        child.stdin.write(stdinPayload, 'utf8');
      }
      child.stdin.end();
    });
  }

  async healthCheck(agent: AgentInternal, cliPathOverrides?: Record<string, string>): Promise<HealthCheckResult> {
    const preset = agent.config.cliPreset || 'custom';
    const overrideCmd = preset !== 'custom' ? cliPathOverrides?.[preset]?.trim() : undefined;
    const rawCmd = overrideCmd || agent.config.cliCommand?.trim() || (preset !== 'custom' ? preset : '');
    const bin = findCliExecutable(rawCmd, overrideCmd);
    if (!bin) {
      return { ok: false, message: `未检测到可执行文件：${rawCmd || '(未指定)'}` };
    }
    return { ok: true, message: `已就绪 (${bin})` };
  }
}
