import React, { useState } from 'react';
import type { AgentTraceStep } from '@shared/types';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  HistoryIcon,
  SparkleIcon,
  SpinnerIcon,
  TerminalIcon,
  WarningIcon,
} from './icons';

interface MessageTracePanelProps {
  steps?: AgentTraceStep[];
  live?: boolean;
  cliResumed?: boolean;
  cliSessionId?: string;
  durationMs?: number;
  compact?: boolean;
  defaultExpanded?: boolean;
}

function formatDuration(ms?: number): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export const MessageTracePanel: React.FC<MessageTracePanelProps> = ({
  steps = [],
  live = false,
  cliResumed = false,
  cliSessionId,
  durationMs,
  compact = false,
  defaultExpanded,
}) => {
  const [expanded, setExpanded] = useState(Boolean(defaultExpanded ?? live));

  if (steps.length === 0 && !cliResumed) {
    return null;
  }

  const runningStep = [...steps].reverse().find((s) => s.status === 'running');
  const errorCount = steps.filter((s) => s.status === 'error').length;
  const formattedTotal = formatDuration(durationMs);

  // Compact badge-only strip when resumed without explicit tool/thinking steps
  if (steps.length === 0 && cliResumed) {
    return (
      <div className={`${compact ? 'mb-1.5' : 'mb-2'} flex flex-wrap items-center gap-1.5`}>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50/90 text-indigo-700 border border-indigo-200/70 text-[10px] font-medium">
          <HistoryIcon size={11} />
          <span>原生会话续聊</span>
          {cliSessionId && (
            <span className="font-mono text-[9.5px] text-indigo-500">
              #{cliSessionId.slice(0, 6)}
            </span>
          )}
        </span>
        {formattedTotal && (
          <span className="inline-flex items-center gap-0.5 text-[10px] text-gray-400 font-mono">
            <ClockIcon size={10} />
            {formattedTotal}
          </span>
        )}
      </div>
    );
  }

  const headerTitle = live && runningStep
    ? `${runningStep.title}${runningStep.detail ? ` · ${runningStep.detail}` : ''}`
    : `执行轨迹 · ${steps.length} 步`;

  return (
    <div
      className={`${compact ? 'mb-1.5' : 'mb-2.5'} rounded-xl border ${
        live
          ? 'border-indigo-200/80 bg-indigo-50/55'
          : 'border-slate-200/85 bg-slate-50/80'
      } overflow-hidden`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-black/[0.025] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {live || runningStep ? (
            <SpinnerIcon size={12} className="text-indigo-600 shrink-0" />
          ) : errorCount > 0 ? (
            <WarningIcon size={12} className="text-amber-600 shrink-0" />
          ) : (
            <CheckIcon size={12} className="text-emerald-600 shrink-0" />
          )}
          <span className="text-[11px] font-medium text-slate-700 truncate">{headerTitle}</span>
          {cliResumed && (
            <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-indigo-100/85 text-indigo-700 text-[10px] font-medium">
              续聊
            </span>
          )}
          {errorCount > 0 && (
            <span className="shrink-0 px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-medium">
              {errorCount} 异常
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-[10px] text-slate-400">
          {formattedTotal && <span className="font-mono ao-tabular">{formattedTotal}</span>}
          {expanded ? <ChevronDownIcon size={13} /> : <ChevronRightIcon size={13} />}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-slate-200/70 bg-white/75 px-2.5 py-2 space-y-1.5 max-h-56 overflow-y-auto">
          {steps.map((step) => {
            const stepDuration = formatDuration(step.durationMs);
            return (
              <div
                key={step.id}
                className="flex items-start justify-between gap-2 text-[11px] leading-snug"
              >
                <div className="flex items-start gap-1.5 min-w-0 flex-1">
                  <span className="mt-0.5 shrink-0">
                    {step.status === 'running' ? (
                      <SpinnerIcon size={11} className="text-indigo-600" />
                    ) : step.status === 'error' ? (
                      <WarningIcon size={11} className="text-rose-600" />
                    ) : step.kind === 'thinking' ? (
                      <SparkleIcon size={11} className="text-violet-600" />
                    ) : step.kind === 'status' ? (
                      <HistoryIcon size={11} className="text-amber-600" />
                    ) : (
                      <TerminalIcon size={11} className="text-emerald-600" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-medium text-slate-800">{step.title}</span>
                      {step.toolName && step.toolName !== step.title && (
                        <span className="font-mono text-[10px] px-1 py-0.2 rounded bg-slate-100 text-slate-500">
                          {step.toolName}
                        </span>
                      )}
                    </div>
                    {step.detail && (
                      <div className="text-[10.5px] font-mono text-slate-500 truncate mt-0.5">
                        {step.detail}
                      </div>
                    )}
                  </div>
                </div>
                {stepDuration && (
                  <span className="shrink-0 font-mono text-[10px] text-slate-400 ao-tabular mt-0.5">
                    {stepDuration}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
