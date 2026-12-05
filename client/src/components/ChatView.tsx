import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { AgentPublic, AttachmentRef, Department, Discussion, Message } from '@shared/types';
import { api } from '../api/client';
import { getRegisteredUiSlashCommands } from '../extensions/registry';
import { useOfficeStore, type StreamingBuffer } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import { DiscussionCollapseCard } from './DiscussionCollapseCard';
import {
  AttachIcon,
  CheckIcon,
  CloseIcon,
  FileIcon,
  FilterIcon,
  HistoryIcon,
  ImageIcon,
  MeetingRoomIcon,
  MentionIcon,
  SendIcon,
  SlashCommandIcon,
  SparkleIcon,
  StopIcon,
} from './icons';
import { MessageBubble } from './MessageBubble';
import { MessageTracePanel } from './MessageTracePanel';

const SLASH_COMMANDS = [
  { cmd: '/plan ', title: '/plan <复杂需求>', desc: '由总控调度智能拆解任务并并行派发' },
  { cmd: '/task ', title: '/task <标题> [@成员]', desc: '创建任务板事项并可选直接派单' },
  { cmd: '/meeting ', title: '/meeting <主题> [@成员]', desc: '开启分房玻璃会议室开展专题讨论' },
  { cmd: '/remember ', title: '/remember <规范或决策>', desc: '写入长期团队共享记忆（全员生效）' },
  { cmd: '/new ', title: '/new [@成员]', desc: '重置本房间本地 CLI 会话上下文，开启全新续聊' },
];

type TimelineItem =
  | { kind: 'message'; message: Message }
  | { kind: 'discussion'; discussion: Discussion; messages: Message[] };

export function groupMessagesIntoTimeline(
  filteredMessages: Message[],
  isFiltering: boolean,
  discussionsMap: Map<string, Discussion>,
): TimelineItem[] {
  const items: TimelineItem[] = [];
  const discussionBuckets = new Map<string, Message[]>();

  for (const msg of filteredMessages) {
    if (!isFiltering && msg.discussion_id) {
      const disc = discussionsMap.get(msg.discussion_id);
      if (disc) {
        let bucket = discussionBuckets.get(disc.id);
        if (!bucket) {
          bucket = [msg];
          discussionBuckets.set(disc.id, bucket);
          items.push({ kind: 'discussion', discussion: disc, messages: bucket });
        } else {
          bucket.push(msg);
        }
        continue;
      }
    }
    items.push({ kind: 'message', message: msg });
  }
  return items;
}

const EMPTY_STREAM_BUFFERS: StreamingBuffer[] = [];

const StandaloneStreams: React.FC<{
  activeRoomId: string;
  agentsMap: Map<string, AgentPublic>;
  discussionsMap: Map<string, Discussion>;
  onStreamAppear: () => void;
}> = React.memo(({ activeRoomId, agentsMap, discussionsMap, onStreamAppear }) => {
  const roomStreams = useOfficeStore((s) => s.standaloneStreams[activeRoomId]);
  const allBuffers = useOfficeStore((s) => s.streamingBuffers);
  const standaloneStreams = useMemo(() => {
    const out: StreamingBuffer[] = [];
    if (roomStreams) {
      for (const sb of roomStreams) {
        out.push(sb);
      }
    }
    for (const sb of Object.values(allBuffers)) {
      if (sb.roomId === activeRoomId && sb.discussionId && !discussionsMap.has(sb.discussionId)) {
        out.push(sb);
      }
    }
    return out.length > 0 ? out : EMPTY_STREAM_BUFFERS;
  }, [roomStreams, allBuffers, activeRoomId, discussionsMap]);

  useEffect(() => {
    if (standaloneStreams.length > 0) {
      onStreamAppear();
    }
  }, [standaloneStreams.length, onStreamAppear]);

  if (standaloneStreams.length === 0) return null;

  return (
    <>
      {standaloneStreams.map((sb) => {
        const ag = agentsMap.get(sb.agentId);
        return (
          <div key={sb.tempId} className="flex items-start gap-2.5">
            <AvatarBadge
              name={ag?.name || 'A'}
              color={ag?.color || '#4A6CF7'}
              status="working"
              size="md"
            />
            <div className="max-w-[82%]">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-semibold" style={{ color: ag?.color || '#111827' }}>
                  {ag?.name || 'Agent'}
                </span>
                <span className="text-[11px] text-blue-600">正在输出…</span>
              </div>
              <div className="rounded-2xl rounded-tl-sm bg-white border border-gray-200/80 px-3.5 py-2.5 text-[13px] text-gray-800 leading-relaxed whitespace-pre-wrap max-w-full">
                {sb.traceSteps.length > 0 && <MessageTracePanel steps={sb.traceSteps} live />}
                {sb.text || (
                  <span className="text-xs text-gray-400">正在调用工具与分析上下文…</span>
                )}
                <span className="inline-block w-1.5 h-3.5 bg-indigo-500 ml-1 animate-pulse align-middle" />
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
});

const ChatComposer: React.FC<{
  agentsMap: Map<string, AgentPublic>;
  departmentsMap: Map<string, Department>;
  messagesMap: Map<string, Message>;
  attachments: AttachmentRef[];
  uploading: boolean;
  onUploadFiles: (fileList: FileList | File[]) => Promise<void>;
  onRemoveAttachment: (attId: string) => void;
  onClearAttachments: () => AttachmentRef[];
  onRestoreAttachments: (atts: AttachmentRef[]) => void;
}> = React.memo(({
  agentsMap,
  departmentsMap,
  messagesMap,
  attachments,
  uploading,
  onUploadFiles,
  onRemoveAttachment,
  onClearAttachments,
  onRestoreAttachments,
}) => {
  const {
    composerDraft,
    replyToMessageId,
    activeRoomId,
    departments,
    agents,
    setReplyToMessage,
    setComposerDraft,
    setError,
  } = useOfficeStore(
    useShallow((s) => ({
      composerDraft: s.composerDraft,
      replyToMessageId: s.replyToMessageId,
      activeRoomId: s.activeRoomId,
      departments: s.departments,
      agents: s.agents,
      setReplyToMessage: s.setReplyToMessage,
      setComposerDraft: s.setComposerDraft,
      setError: s.setError,
    })),
  );

  const [sending, setSending] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const slashMatches = useMemo(() => {
    if (!composerDraft.startsWith('/') || composerDraft.includes(' ')) return [];
    const q = composerDraft.toLowerCase();
    const extCmds = getRegisteredUiSlashCommands();
    const merged = extCmds.length > 0 ? [...SLASH_COMMANDS, ...extCmds] : SLASH_COMMANDS;
    return merged.filter((c) => c.cmd.toLowerCase().startsWith(q));
  }, [composerDraft]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    const list: { type: 'dept' | 'agent'; id: string; name: string; color: string; sub: string }[] = [
      ...departments.map((d) => ({
        type: 'dept' as const,
        id: d.id,
        name: d.name,
        color: d.color,
        sub: '部门派单',
      })),
      ...agents
        .filter((a) => a.status !== 'offline')
        .map((a) => ({
          type: 'agent' as const,
          id: a.id,
          name: a.name,
          color: a.color,
          sub: departmentsMap.get(a.department_id)?.name || '成员',
        })),
    ];
    return list.filter((item) => item.name.toLowerCase().includes(q));
  }, [mentionQuery, departments, agents, departmentsMap]);

  const handleDraftChange = (val: string) => {
    setComposerDraft(val);
    const match = val.match(/@([^\s@]*)$/);
    if (match) {
      setMentionQuery(match[1]);
      setMentionIdx(0);
    } else {
      setMentionQuery(null);
    }
  };

  const insertMention = (name: string) => {
    const replaced = composerDraft.replace(/@([^\s@]*)$/, `@${name} `);
    setComposerDraft(replaced);
    setMentionQuery(null);
    textareaRef.current?.focus();
  };

  const handleSend = async () => {
    const trimmed = composerDraft.trim();
    if ((!trimmed && attachments.length === 0) || sending) return;
    setSending(true);
    const pendingAttachments = onClearAttachments();
    setComposerDraft('');
    setMentionQuery(null);
    const replyId = replyToMessageId;
    setReplyToMessage(null);
    try {
      await api.sendMessage({
        room_id: activeRoomId,
        content: trimmed || '请结合附件内容协助处理',
        reply_to_id: replyId,
        attachments: pendingAttachments.length > 0 ? pendingAttachments : undefined,
      });
    } catch (err) {
      setError((err as Error).message);
      setComposerDraft(trimmed);
      onRestoreAttachments(pendingAttachments);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && mentionCandidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIdx((i) => (i + 1) % mentionCandidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIdx((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(mentionCandidates[mentionIdx].name);
        return;
      }
      if (e.key === 'Escape') {
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const replyTarget = replyToMessageId ? messagesMap.get(replyToMessageId) : undefined;
  const replyWho = replyTarget
    ? replyTarget.sender_type === 'user'
      ? '我'
      : agentsMap.get(replyTarget.sender_id)?.name || '系统'
    : '';

  return (
    <>
      {/* Slash commands autocomplete */}
      {slashMatches.length > 0 && (
        <div className="absolute bottom-full left-6 mb-2 w-80 bg-white rounded-2xl border border-gray-200 shadow-lg py-1.5 z-30">
          <div className="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase">快捷指令</div>
          {slashMatches.map((sc) => (
            <button
              key={sc.cmd}
              type="button"
              onClick={() => {
                setComposerDraft(sc.cmd);
                textareaRef.current?.focus();
              }}
              className="w-full px-3 py-2 text-left hover:bg-indigo-50/70 transition-colors cursor-pointer"
            >
              <div className="text-xs font-semibold text-gray-900 font-mono">{sc.title}</div>
              <div className="text-[11px] text-gray-500">{sc.desc}</div>
            </button>
          ))}
        </div>
      )}

      {/* @ mention autocomplete */}
      {mentionQuery !== null && mentionCandidates.length > 0 && (
        <div className="absolute bottom-full left-6 mb-2 w-64 bg-white rounded-2xl border border-gray-200 shadow-lg py-1.5 z-30 max-h-56 overflow-y-auto">
          <div className="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase">选择 @ 对象</div>
          {mentionCandidates.map((cand, idx) => (
            <button
              key={`${cand.type}-${cand.id}`}
              type="button"
              onClick={() => insertMention(cand.name)}
              className={`w-full px-3 py-1.5 flex items-center justify-between text-left text-xs transition-colors cursor-pointer ${
                idx === mentionIdx ? 'bg-indigo-50 text-indigo-950' : 'hover:bg-gray-50 text-gray-800'
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cand.color }} />
                {cand.name}
              </span>
              <span className="text-[11px] text-gray-400">{cand.sub}</span>
            </button>
          ))}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-gray-200/90 shadow-xs overflow-hidden focus-within:ring-2 focus-within:ring-gray-900/10 focus-within:border-gray-300 transition-all">
        {replyTarget && (
          <div className="px-3.5 py-2 bg-gray-50 border-b border-gray-100 flex items-center justify-between gap-2 text-xs text-gray-600">
            <span className="truncate">
              引用回复 <strong className="text-gray-800">{replyWho}</strong>：{replyTarget.content.slice(0, 72)}
            </span>
            <button
              type="button"
              onClick={() => setReplyToMessage(null)}
              className="p-0.5 text-gray-400 hover:text-gray-700 cursor-pointer"
            >
              <CloseIcon size={14} />
            </button>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="px-3 py-2 bg-gray-50/70 border-b border-gray-100 flex flex-wrap items-center gap-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white border border-gray-200 text-xs text-gray-700"
              >
                {att.isImage ? (
                  <ImageIcon size={14} className="text-indigo-500" />
                ) : (
                  <FileIcon size={14} className="text-emerald-600" />
                )}
                <span className="max-w-[140px] truncate">{att.name}</span>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  className="text-gray-400 hover:text-rose-600 cursor-pointer"
                >
                  <CloseIcon size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-1.5 p-2.5">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.txt,.md,.json,.csv,.yaml,.yml,.ts,.tsx,.js,.py,.html,.css,.log"
            onChange={(e) => {
              if (e.target.files?.length) void onUploadFiles(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            title="上传图片、文档或代码附件（也支持拖拽/粘贴图片）"
            className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <AttachIcon size={16} />
          </button>
          <button
            type="button"
            onClick={() => handleDraftChange(`${composerDraft}@`)}
            title="插入 @ 提及同事或部门"
            className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer shrink-0"
          >
            <MentionIcon size={16} />
          </button>
          <button
            type="button"
            onClick={() => {
              handleDraftChange('/');
              textareaRef.current?.focus();
            }}
            title="插入 / 快捷指令（/plan · /task · /meeting · /remember）"
            className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer shrink-0"
          >
            <SlashCommandIcon size={16} />
          </button>
          <textarea
            ref={textareaRef}
            rows={2}
            value={composerDraft}
            onChange={(e) => handleDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={(e) => {
              const files = e.clipboardData?.files;
              if (files && files.length > 0) {
                void onUploadFiles(files);
              }
            }}
            placeholder="发消息派活给同事… 输入 @ 提及成员，/ 呼出指令（/plan · /task · /meeting · /remember）"
            className="flex-1 resize-none bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none py-1.5 max-h-36"
          />
          <button
            type="button"
            disabled={(!composerDraft.trim() && attachments.length === 0) || sending || uploading}
            onClick={handleSend}
            className="ao-btn ao-btn-primary shrink-0"
          >
            <SendIcon size={14} />
            <span>发送</span>
          </button>
        </div>
      </div>
    </>
  );
});

export const ChatView: React.FC = React.memo(() => {
  const {
    rooms,
    activeRoomId,
    departments,
    agents,
    discussions,
    messages,
    hasMoreMessages,
    loadingOlderMessages,
    roomName,
    welcomeText,
    discussionFolding,
    switchRoom,
    loadOlderMessages,
    openAgentStudio,
    setError,
  } = useOfficeStore(
    useShallow((s) => ({
      rooms: s.rooms,
      activeRoomId: s.activeRoomId,
      departments: s.departments,
      agents: s.agents,
      discussions: s.discussions,
      messages: s.messages,
      hasMoreMessages: s.hasMoreMessages,
      loadingOlderMessages: s.loadingOlderMessages,
      roomName: s.settings.roomName,
      welcomeText: s.settings.welcomeText,
      discussionFolding: s.settings.discussionFolding,
      switchRoom: s.switchRoom,
      loadOlderMessages: s.loadOlderMessages,
      openAgentStudio: s.openAgentStudio,
      setError: s.setError,
    })),
  );

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [senderFilter, setSenderFilter] = useState<string>('all');
  const [attachments, setAttachments] = useState<AttachmentRef[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [concludingMeeting, setConcludingMeeting] = useState(false);
  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const [unreadBelow, setUnreadBelow] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(messages.length);
  const scrollRafRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const activeRoom = rooms.find((r) => r.id === activeRoomId);

  const agentsMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const departmentsMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const discussionsMap = useMemo(() => new Map(discussions.map((d) => [d.id, d])), [discussions]);
  const messagesMap = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  const isFiltering = Boolean(searchQuery.trim()) || senderFilter !== 'all';
  const filteredMessages = useMemo(() => {
    if (!isFiltering) return messages;
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((m) => {
      if (senderFilter === 'user' && m.sender_type !== 'user') return false;
      if (senderFilter !== 'all' && senderFilter !== 'user' && m.sender_id !== senderFilter) {
        return false;
      }
      if (q && !m.content.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [messages, isFiltering, searchQuery, senderFilter]);

  const timelineItems = useMemo<TimelineItem[]>(
    () => groupMessagesIntoTimeline(filteredMessages, isFiltering, discussionsMap),
    [filteredMessages, isFiltering, discussionsMap],
  );

  const activeAgents = agents.filter((a) => a.status === 'thinking' || a.status === 'working');

  const uploadFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setUploading(true);
    try {
      for (const file of files.slice(0, 4)) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error(`读取 ${file.name} 失败`));
          reader.readAsDataURL(file);
        });
        const res = await api.uploadAttachment({
          name: file.name || `paste-${Date.now()}.png`,
          mimeType: file.type || 'application/octet-stream',
          base64Data: dataUrl,
        });
        setAttachments((prev) => [...prev, res.attachment]);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }, [setError]);

  const handleRemoveAttachment = useCallback((attId: string) => {
    setAttachments((prev) => prev.filter((x) => x.id !== attId));
  }, []);

  const attachmentsRef = useRef<AttachmentRef[]>(attachments);
  attachmentsRef.current = attachments;
  const handleClearAttachments = useCallback(() => {
    const copy = [...attachmentsRef.current];
    setAttachments([]);
    return copy;
  }, []);

  const handleConcludeMeeting = async () => {
    if (!activeRoom || activeRoom.type !== 'meeting' || concludingMeeting) return;
    setConcludingMeeting(true);
    try {
      await api.concludeRoom(activeRoom.id);
      await switchRoom('room-main');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setConcludingMeeting(false);
    }
  };

  const scrollToBottom = useCallback((instant = false) => {
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
    }
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      bottomRef.current?.scrollIntoView({ behavior: instant ? 'auto' : 'smooth' });
      isNearBottomRef.current = true;
      setIsScrolledUp(false);
      setUnreadBelow(0);
    });
  }, []);

  const handleMessageScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distanceFromBottom < 120;
    isNearBottomRef.current = near;
    setIsScrolledUp(!near);
    if (near) {
      setUnreadBelow(0);
    }
  }, []);

  const handleStreamAppear = useCallback(() => {
    if (isNearBottomRef.current) {
      scrollToBottom(false);
    }
  }, [scrollToBottom]);

  useEffect(() => {
    prevMsgCountRef.current = 0;
    isNearBottomRef.current = true;
    setIsScrolledUp(false);
    setUnreadBelow(0);
    scrollToBottom(true);
  }, [activeRoomId, scrollToBottom]);

  useEffect(() => {
    const prev = prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;
    if (messages.length <= prev) return;
    const newest = messages[messages.length - 1];
    if (newest?.sender_type === 'user' || isNearBottomRef.current) {
      scrollToBottom(prev === 0);
    } else {
      setUnreadBelow((u) => u + (messages.length - prev));
    }
  }, [messages, scrollToBottom]);

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files?.length) {
          void uploadFiles(e.dataTransfer.files);
        }
      }}
      className="flex flex-col h-full bg-[#F4F5F7] min-w-0 relative"
    >
      {dragOver && (
        <div className="absolute inset-0 bg-indigo-500/10 border-2 border-dashed border-indigo-400 z-30 flex items-center justify-center pointer-events-none">
          <div className="px-4 py-2 rounded-xl bg-white shadow-md text-xs font-semibold text-indigo-700">
            松开即可上传图片或代码/文档作为对话附件
          </div>
        </div>
      )}

      {activeRoom?.type === 'meeting' && (
        <div className="px-4 sm:px-6 py-2.5 bg-sky-50/90 border-b border-sky-200/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <MeetingRoomIcon size={16} className="text-sky-600" active />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-sky-950 truncate">{activeRoom.name}</div>
              <div className="text-[11px] text-sky-700 truncate">
                议题：{activeRoom.topic || '专题讨论'}
                {activeRoom.member_agent_ids?.length
                  ? ` · 参会 ${activeRoom.member_agent_ids.length} 位成员`
                  : ''}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void switchRoom('room-main')}
              className="ao-btn ao-btn-ghost !h-7 px-2.5 text-[11px]"
            >
              返回主办公室
            </button>
            {activeRoom.status === 'archived' ? (
              <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[9px] bg-sky-100/80 text-sky-700 text-[11px] font-medium shrink-0">
                <CheckIcon size={12} />
                <span>已结会归档</span>
              </span>
            ) : (
              <button
                type="button"
                disabled={concludingMeeting}
                onClick={() => void handleConcludeMeeting()}
                className="inline-flex items-center gap-1 h-7 px-3 rounded-[9px] bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-medium cursor-pointer shrink-0 disabled:opacity-50"
              >
                <CheckIcon size={13} />
                <span>{concludingMeeting ? '总结汇报中…' : '结会并汇报主房间'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Compact room message filter bar */}
      <div className="px-4 sm:px-6 pt-2.5 pb-1 flex items-center justify-between gap-2">
        {searchOpen ? (
          <div className="flex-1 flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 shadow-2xs">
            <FilterIcon size={14} className="text-gray-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="筛选本房间历史消息…"
              className="flex-1 min-w-0 text-xs bg-transparent text-gray-900 focus:outline-none"
            />
            <select
              value={senderFilter}
              onChange={(e) => setSenderFilter(e.target.value)}
              className="text-[11px] text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-1.5 py-0.5"
            >
              <option value="all">全部成员</option>
              <option value="user">仅我</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {isFiltering && (
              <span className="text-[11px] text-gray-400 shrink-0 ao-tabular">{filteredMessages.length} 条</span>
            )}
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery('');
                setSenderFilter('all');
              }}
              className="p-0.5 text-gray-400 hover:text-gray-700 cursor-pointer"
            >
              <CloseIcon size={14} />
            </button>
          </div>
        ) : (
          <div className="w-full flex justify-end">
            <button
              type="button"
              onClick={() => {
                setSearchOpen(true);
                setTimeout(() => searchInputRef.current?.focus(), 20);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] text-gray-500 hover:text-gray-800 hover:bg-white/80 transition-colors cursor-pointer"
            >
              <FilterIcon size={12} />
              <span>筛选本房消息</span>
            </button>
          </div>
        )}
      </div>

      {/* Message stream */}
      <div
        ref={scrollContainerRef}
        onScroll={handleMessageScroll}
        className="flex-1 overflow-y-auto px-4 sm:px-6 py-3 space-y-3.5"
      >
        {hasMoreMessages && !isFiltering && (
          <div className="flex justify-center">
            <button
              type="button"
              disabled={loadingOlderMessages}
              onClick={() => void loadOlderMessages()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-gray-200 hover:bg-gray-50 text-[11px] text-gray-600 shadow-2xs cursor-pointer disabled:opacity-50"
            >
              <HistoryIcon size={12} />
              <span>{loadingOlderMessages ? '正在加载…' : '加载更早消息'}</span>
            </button>
          </div>
        )}

        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12">
            <div className="w-12 h-12 rounded-2xl bg-white border border-gray-200 flex items-center justify-center shadow-xs mb-3">
              <SparkleIcon size={20} className="text-indigo-600" />
            </div>
            <h3 className="text-sm font-semibold text-gray-900">欢迎来到 {roomName}</h3>
            <p className="text-xs text-gray-500 max-w-md mt-1.5 leading-relaxed">
              {welcomeText}
            </p>
            {agents.length === 0 && (
              <button
                type="button"
                onClick={() => openAgentStudio('create')}
                className="ao-btn ao-btn-primary mt-4"
              >
                前往 Agent Studio 添加第一位成员
              </button>
            )}
          </div>
        )}

        {timelineItems.map((item) => {
          if (item.kind === 'discussion') {
            return (
              <DiscussionCollapseCard
                key={item.discussion.id}
                discussion={item.discussion}
                messages={item.messages}
                agentsMap={agentsMap}
                departmentsMap={departmentsMap}
                messagesMap={messagesMap}
                defaultExpanded={!discussionFolding}
              />
            );
          }

          const msg = item.message;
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
            />
          );
        })}

        {/* Active standalone streaming bubbles */}
        <StandaloneStreams
          activeRoomId={activeRoomId}
          agentsMap={agentsMap}
          discussionsMap={discussionsMap}
          onStreamAppear={handleStreamAppear}
        />

        <div ref={bottomRef} />
      </div>

      {/* Floating Scroll-to-Bottom / Unread Pill */}
      {(isScrolledUp || unreadBelow > 0) && (
        <div className="absolute right-6 bottom-[112px] z-20">
          <button
            type="button"
            onClick={() => scrollToBottom(false)}
            className="ao-surface-chip h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:text-indigo-900 cursor-pointer"
          >
            <span>↓</span>
            <span>{unreadBelow > 0 ? `${unreadBelow} 条新消息 · 回到底部` : '回到底部'}</span>
          </button>
        </div>
      )}

      {/* Quiet status strip + Composer */}
      <div className="px-4 sm:px-6 pb-4 pt-2 bg-gradient-to-t from-[#F4F5F7] via-[#F4F5F7] to-transparent relative">
        {activeAgents.length > 0 && (
          <div className="mb-1.5 px-2 flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
            <span>
              {activeAgents.map((a) => `${a.name}（${a.status === 'thinking' ? '思考中' : '干活中'}）`).join(' · ')}
            </span>
            <div className="flex items-center gap-1">
              {activeAgents.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => void api.abortAgentTurn(a.id)}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-medium cursor-pointer"
                >
                  <StopIcon size={10} />
                  <span>停止 {a.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <ChatComposer
          agentsMap={agentsMap}
          departmentsMap={departmentsMap}
          messagesMap={messagesMap}
          attachments={attachments}
          uploading={uploading}
          onUploadFiles={uploadFiles}
          onRemoveAttachment={handleRemoveAttachment}
          onClearAttachments={handleClearAttachments}
          onRestoreAttachments={setAttachments}
        />
      </div>
    </section>
  );
});
