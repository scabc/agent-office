import React, { useState } from 'react';
import type { AgentPublic, Department, Message } from '@shared/types';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { ApprovalCard } from './ApprovalCard';
import { AvatarBadge } from './AvatarBadge';
import {
  BookmarkIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  FileIcon,
  MentionIcon,
  ReplyIcon,
  RetryIcon,
  TaskBoardIcon,
  TerminalIcon,
} from './icons';
import { MarkdownContent } from './MarkdownContent';
import { MessageTracePanel } from './MessageTracePanel';
import { TaskCard } from './TaskCard';

interface MessageBubbleProps {
  message: Message;
  agent?: AgentPublic;
  dept?: Department;
  replyTarget?: Message;
  replySenderName?: string | null;
  compact?: boolean;
}

const TIME_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
});

function formatTime(iso: string): string {
  try {
    return TIME_FORMATTER.format(new Date(iso));
  } catch {
    return '';
  }
}

export const MessageBubble: React.FC<MessageBubbleProps> = React.memo(({
  message,
  agent,
  dept,
  replyTarget,
  replySenderName = null,
  compact = false,
}) => {
  const showMessageCost = useOfficeStore((s) => s.settings.showMessageCost);
  const isHighlighted = useOfficeStore((s) => s.highlightedMessageId === message.id);

  const [copied, setCopied] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState<'memory' | 'task' | null>(null);

  const handleSaveToMemory = async () => {
    try {
      await api.createMemory({
        scope: 'company',
        category: 'decision',
        content: message.content.slice(0, 320),
        pinned: true,
        source_message_id: message.id,
      });
      setSavedNotice('memory');
      setTimeout(() => setSavedNotice(null), 1600);
    } catch (err) {
      useOfficeStore.getState().setError((err as Error).message);
    }
  };

  const handleConvertToTask = async () => {
    try {
      const cleanLine = message.content.split('\n')[0].replace(/[#*`]/g, '').trim().slice(0, 60);
      await api.createTask({
        room_id: message.room_id,
        title: cleanLine || '来自对话的跟进任务',
        description: message.content.slice(0, 400),
        assignee_agent_id: message.sender_type === 'agent' ? message.sender_id : null,
        source_message_id: message.id,
      });
      setSavedNotice('task');
      setTimeout(() => setSavedNotice(null), 1600);
    } catch (err) {
      useOfficeStore.getState().setError((err as Error).message);
    }
  };

  const openCommission = () => useOfficeStore.getState().openCommissionDraft({
    id: message.id, roomId: message.room_id, text: message.content,
    agentId: message.sender_type === 'agent' ? message.sender_id : undefined,
  });
  const handleCopy = () => {
    void navigator.clipboard?.writeText(message.content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await api.retryMessage(message.id);
    } catch (err) {
      useOfficeStore.getState().setError((err as Error).message);
    } finally {
      setRetrying(false);
    }
  };

  const isErrorReply =
    message.sender_type === 'agent' &&
    (message.content.startsWith('（执行出错：') || message.content.startsWith('（配额已用尽：'));

  if (message.sender_type === 'system') {
    return (
      <div id={`msg-${message.id}`} className="flex justify-center my-1.5">
        <div className="max-w-xl px-3.5 py-1.5 rounded-full bg-gray-200/70 text-gray-600 text-xs text-center">
          {message.content}
        </div>
      </div>
    );
  }

  if (message.kind === 'approval_card' && message.metadata?.approvalCard) {
    return (
      <div className={compact ? 'my-1.5' : 'my-2 max-w-2xl'}>
        <ApprovalCard
          message={message}
          meta={message.metadata.approvalCard}
          agent={agent}
          highlighted={isHighlighted}
        />
      </div>
    );
  }

  const isUser = message.sender_type === 'user';

  if (isUser) {
    return (
      <div
        id={`msg-${message.id}`}
        className={`flex justify-end group transition-all ${
          isHighlighted ? 'ring-2 ring-indigo-400 rounded-2xl p-1' : ''
        }`}
      >
        <div className="max-w-[78%] flex flex-col items-end gap-1">
          <div className="flex items-center gap-2 text-[11px] text-gray-400 px-1">
            <button
              type="button"
              onClick={handleCopy}
              className="opacity-0 group-hover:opacity-100 hover:text-gray-700 transition-opacity inline-flex items-center gap-0.5 cursor-pointer"
            >
              {copied ? <CheckIcon size={12} className="text-emerald-600" /> : <CopyIcon size={12} />}
              <span>{copied ? '已复制' : '复制'}</span>
            </button>
            <button
              type="button"
              onClick={() => useOfficeStore.getState().setReplyToMessage(message.id)}
              className="opacity-0 group-hover:opacity-100 hover:text-gray-700 transition-opacity inline-flex items-center gap-0.5 cursor-pointer"
            >
              <ReplyIcon size={12} /> 引用
            </button>
            <span>{formatTime(message.created_at)}</span>
            <span className="font-medium text-gray-600">我</span>
          </div>

          {replyTarget && (
            <button
              type="button"
              onClick={() => useOfficeStore.getState().focusMessage(replyTarget.id)}
              className="text-left text-[11px] bg-gray-200/70 hover:bg-gray-200 text-gray-600 px-2.5 py-1 rounded-lg max-w-full truncate cursor-pointer"
            >
              回复 {replySenderName}：{replyTarget.content.slice(0, 48)}
            </button>
          )}

          <div className="rounded-2xl rounded-tr-sm bg-gray-900 text-white px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs whitespace-pre-wrap break-words">
            {message.content}
            {message.metadata?.attachments && message.metadata.attachments.length > 0 && (
              <div className="mt-2 pt-2 border-t border-white/15 flex flex-wrap gap-2">
                {message.metadata.attachments.map((att) =>
                  att.isImage ? (
                    <a
                      key={att.id}
                      href={att.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block rounded-lg overflow-hidden border border-white/20"
                    >
                      <img
                        src={att.url}
                        alt={att.name}
                        className="max-h-36 max-w-[200px] object-cover"
                      />
                    </a>
                  ) : (
                    <a
                      key={att.id}
                      href={att.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px]"
                    >
                      <FileIcon size={12} />
                      <span className="truncate max-w-[150px]">{att.name}</span>
                    </a>
                  ),
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      id={`msg-${message.id}`}
      className={`flex items-start gap-2.5 group transition-all ${
        isHighlighted ? 'bg-amber-50/70 ring-2 ring-amber-300 rounded-2xl p-1.5 -mx-1.5' : ''
      }`}
    >
      <button
        type="button"
        onClick={() => agent && useOfficeStore.getState().selectAgent(agent.id)}
        className="mt-0.5 cursor-pointer"
        title="查看 Agent 资料"
      >
        <AvatarBadge
          name={agent?.name || 'A'}
          color={agent?.color || '#4A6CF7'}
          status={agent?.status}
          size={compact ? 'sm' : 'md'}
        />
      </button>

      <div className="flex-1 min-w-0 max-w-[85%]">
        <div className="flex items-center gap-2 flex-wrap mb-1">
          <span
            className="text-xs font-semibold cursor-pointer hover:underline"
            style={{ color: agent?.color || '#111827' }}
            onClick={() => agent && useOfficeStore.getState().selectAgent(agent.id)}
          >
            {agent?.name || 'Agent'}
          </span>
          {dept && (
            <span
              className="text-[10px] px-1.5 py-0.5 rounded-md font-medium"
              style={{
                backgroundColor: `${dept.color}18`,
                color: dept.color,
              }}
            >
              {dept.name}
            </span>
          )}
          <span className="text-[11px] text-gray-400">{formatTime(message.created_at)}</span>
          {showMessageCost &&
            typeof message.metadata?.cost === 'number' &&
            message.metadata.cost > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 font-mono">
                ${message.metadata.cost.toFixed(4)}
              </span>
            )}

          <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1.5 ml-1 transition-opacity">
            <button
              type="button"
              onClick={handleCopy}
              className="text-[11px] text-gray-400 hover:text-gray-700 inline-flex items-center gap-0.5 cursor-pointer"
            >
              {copied ? <CheckIcon size={12} className="text-emerald-600" /> : <CopyIcon size={12} />}
              <span>{copied ? '已复制' : '复制'}</span>
            </button>
            <button
              type="button"
              onClick={() => useOfficeStore.getState().setReplyToMessage(message.id)}
              className="text-[11px] text-gray-400 hover:text-gray-700 inline-flex items-center gap-0.5 cursor-pointer"
            >
              <ReplyIcon size={12} /> 引用
            </button>
            <button
              type="button"
              onClick={() => void handleSaveToMemory()}
              className="text-[11px] text-gray-400 hover:text-indigo-600 inline-flex items-center gap-0.5 cursor-pointer"
            >
              <BookmarkIcon size={12} active={savedNotice === 'memory'} />
              <span>{savedNotice === 'memory' ? '已记入' : '记入记忆'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleConvertToTask()}
              className="text-[11px] text-gray-400 hover:text-indigo-600 inline-flex items-center gap-0.5 cursor-pointer"
            >
              <TaskBoardIcon size={12} active={savedNotice === 'task'} />
              <span>{savedNotice === 'task' ? '已建任务' : '转任务'}</span>
            </button>
            <button type="button" onClick={openCommission} className="ao-btn ao-btn-ghost">写委托单</button>
            {agent && (
              <button
                type="button"
                onClick={() => useOfficeStore.getState().appendMentionToComposer(agent.name)}
                className="text-[11px] text-gray-400 hover:text-gray-700 inline-flex items-center gap-0.5 cursor-pointer"
              >
                <MentionIcon size={12} /> @TA
              </button>
            )}
          </div>
        </div>

        {replyTarget && (
          <button
            type="button"
            onClick={() => useOfficeStore.getState().focusMessage(replyTarget.id)}
            className="mb-1.5 block text-left text-[11px] bg-gray-100 hover:bg-gray-200/80 text-gray-600 px-2.5 py-1 rounded-lg border-l-2 border-gray-300 max-w-full truncate cursor-pointer"
          >
            引用 {replySenderName}：{replyTarget.content.slice(0, 60)}
          </button>
        )}

        {message.kind === 'task_card' && message.metadata?.taskCard ? (
          <TaskCard meta={message.metadata.taskCard} />
        ) : (
          <div className="inline-block rounded-2xl rounded-tl-sm bg-white border border-gray-200/80 px-3.5 py-2.5 text-[13px] text-gray-800 leading-relaxed shadow-2xs max-w-full">
            <MessageTracePanel
              steps={message.metadata?.traceSteps}
              cliResumed={message.metadata?.cliResumed}
              cliSessionId={message.metadata?.cliSessionId}
              durationMs={message.metadata?.durationMs}
              compact={compact}
            />
            <MarkdownContent content={message.content} />
            {isErrorReply && (
              <div className="mt-2 pt-2 border-t border-rose-100 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  {message.metadata?.cliDiagnostic ? (
                    <button
                      type="button"
                      onClick={() => setDiagOpen((v) => !v)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 text-[11px] font-medium cursor-pointer"
                    >
                      <TerminalIcon size={11} />
                      <span>查看 CLI 诊断详情</span>
                      {diagOpen ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />}
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    disabled={retrying}
                    onClick={() => void handleRetry()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                  >
                    <RetryIcon size={12} />
                    <span>{retrying ? '重试中…' : '重试本次任务'}</span>
                  </button>
                </div>
                {diagOpen && message.metadata?.cliDiagnostic && (
                  <div className="rounded-xl bg-[#151821] text-slate-200 p-2.5 text-[11px] font-mono space-y-1 overflow-x-auto">
                    <div>
                      <span className="text-slate-400">命令: </span>
                      <span className="text-indigo-300">
                        {message.metadata.cliDiagnostic.command}{' '}
                        {message.metadata.cliDiagnostic.argsPreview}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-3 text-[10.5px]">
                      <span>
                        <span className="text-slate-400">退出码: </span>
                        <span className="text-rose-300">
                          {message.metadata.cliDiagnostic.exitCode ?? '未启动'}
                        </span>
                      </span>
                      {message.metadata.cliDiagnostic.workingDir && (
                        <span className="truncate max-w-full">
                          <span className="text-slate-400">目录: </span>
                          {message.metadata.cliDiagnostic.workingDir}
                        </span>
                      )}
                    </div>
                    {message.metadata.cliDiagnostic.stderrSnippet && (
                      <pre className="whitespace-pre-wrap text-[10.5px] text-rose-200/95 bg-black/30 rounded-lg p-2 m-0">
                        {message.metadata.cliDiagnostic.stderrSnippet}
                      </pre>
                    )}
                    {message.metadata.cliDiagnostic.hint && (
                      <div className="text-amber-300 text-[10.5px]">
                        建议: {message.metadata.cliDiagnostic.hint}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
