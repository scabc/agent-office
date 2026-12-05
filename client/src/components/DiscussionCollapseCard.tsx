import React from 'react';
import type { AgentPublic, Department, Discussion, Message } from '@shared/types';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import { ChevronDownIcon, ChevronRightIcon, StopIcon, ZoneCollabIcon } from './icons';
import { MessageBubble } from './MessageBubble';
import { MessageTracePanel } from './MessageTracePanel';

interface DiscussionCollapseCardProps {
  discussion: Discussion;
  messages: Message[];
  agentsMap: Map<string, AgentPublic>;
  departmentsMap: Map<string, Department>;
  messagesMap: Map<string, Message>;
  defaultExpanded?: boolean;
}

const DiscussionStreams: React.FC<{
  discussionId: string;
  agentsMap: Map<string, AgentPublic>;
}> = React.memo(({ discussionId, agentsMap }) => {
  const streamingBuffers = useOfficeStore((s) => s.streamingBuffers);
  const streamingText = Object.values(streamingBuffers).filter(
    (sb) => sb.discussionId === discussionId,
  );
  if (streamingText.length === 0) return null;
  return (
    <>
      {streamingText.map((sb) => {
        const ag = agentsMap.get(sb.agentId);
        return (
          <div key={sb.tempId} className="flex items-start gap-2.5 opacity-90">
            <AvatarBadge name={ag?.name || 'A'} color={ag?.color || '#4A6CF7'} status="working" size="sm" />
            <div className="rounded-2xl rounded-tl-sm bg-white border border-gray-200 px-3 py-2 text-xs text-gray-700 whitespace-pre-wrap max-w-full">
              {sb.traceSteps.length > 0 && <MessageTracePanel steps={sb.traceSteps} live compact />}
              {sb.text || <span className="text-gray-400">正在执行工具…</span>}
              <span className="inline-block w-1.5 h-3.5 bg-indigo-500 ml-1 animate-pulse align-middle" />
            </div>
          </div>
        );
      })}
    </>
  );
});

export const DiscussionCollapseCard: React.FC<DiscussionCollapseCardProps> = React.memo(({
  discussion,
  messages,
  agentsMap,
  departmentsMap,
  messagesMap,
  defaultExpanded = false,
}) => {
  const explicit = useOfficeStore((s) => s.expandedDiscussionIds[discussion.id]);
  const hasHighlightedInside = useOfficeStore((s) =>
    messages.some((m) => m.id === s.highlightedMessageId),
  );
  const isExpanded = (explicit !== undefined ? explicit : defaultExpanded) || hasHighlightedInside;

  const participants = discussion.participant_agent_ids
    .map((id) => agentsMap.get(id))
    .filter((a): a is AgentPublic => Boolean(a));

  const handleStop = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.stopDiscussion(discussion.id);
    } catch (err) {
      useOfficeStore.getState().setError((err as Error).message);
    }
  };

  const isActive = discussion.status === 'active';

  return (
    <div className="ao-surface-card my-2 overflow-hidden transition-all border-indigo-200/75">
      {/* Calm clickable Swarm-style summary header */}
      <div
        onClick={() => useOfficeStore.getState().toggleDiscussionExpanded(discussion.id)}
        className="px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-indigo-50/45 transition-colors select-none"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="flex -space-x-2 shrink-0">
            {participants.slice(0, 4).map((p) => (
              <div key={p.id} className="ring-2 ring-white rounded-xl">
                <AvatarBadge name={p.name} color={p.color} size="sm" />
              </div>
            ))}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-950">
                <ZoneCollabIcon size={14} className="text-indigo-600" active />
                Agent 开放协作讨论
              </span>
              <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-white/85 text-indigo-700 border border-indigo-200/70 font-medium ao-tabular">
                {messages.length} 条接力
              </span>
              {isActive ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-blue-700 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                  讨论中
                </span>
              ) : discussion.status === 'stopped' ? (
                <span className="text-[11px] text-gray-500">已暂停</span>
              ) : (
                <span className="text-[11px] text-emerald-700">已收敛</span>
              )}
            </div>
            <p className="text-xs text-gray-600 truncate mt-0.5">{discussion.summary}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isActive && (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 text-[11px] font-medium transition-colors cursor-pointer"
            >
              <StopIcon size={11} />
              暂停
            </button>
          )}
          <span className="inline-flex items-center gap-0.5 text-xs font-medium text-indigo-700">
            {isExpanded ? (
              <>
                收起 <ChevronDownIcon size={14} />
              </>
            ) : (
              <>
                展开全文 <ChevronRightIcon size={14} />
              </>
            )}
          </span>
        </div>
      </div>

      {/* Expanded replay timeline */}
      {isExpanded && (
        <div className="border-t border-indigo-200/60 bg-white/60 px-4 py-3 space-y-3">
          {messages.map((msg) => {
            const agent = msg.sender_type === 'agent' ? agentsMap.get(msg.sender_id) : undefined;
            const dept = agent ? departmentsMap.get(agent.department_id) : undefined;
            const replyTarget = msg.reply_to_id ? messagesMap.get(msg.reply_to_id) : undefined;
            const replySenderName = replyTarget
              ? replyTarget.sender_type === 'user'
                ? '我'
                : agentsMap.get(replyTarget.sender_id)?.name || '系统'
              : null;
            return (
              <MessageBubble
                key={msg.id}
                message={msg}
                agent={agent}
                dept={dept}
                replyTarget={replyTarget}
                replySenderName={replySenderName}
                compact
              />
            );
          })}

          <DiscussionStreams discussionId={discussion.id} agentsMap={agentsMap} />
        </div>
      )}
    </div>
  );
});
