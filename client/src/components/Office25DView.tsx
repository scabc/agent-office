import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { DeliveryReview } from './DeliveryReview';
import type { AgentPublic, TaskItem } from '@shared/types';
import { api } from '../api/client';
import { OfficeAnimEngine, type AnimStateKind } from '../office/animStateMachine';
import { computeOfficeLayout } from '../office/layout';
import { renderOfficeScene } from '../office/renderer';
import { subscribeOfficeWsEvents, useOfficeStore } from '../store/useOfficeStore';
import {
  ApprovalsIcon,
  CloseIcon,
  MeetingRoomIcon,
  MentionIcon,
  ResetViewIcon,
  StopIcon,
  StudioAddIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './icons';

type DeskJob = { task: TaskItem; label: string; priority: number; delivery: boolean };

// The animation shows presence, not proof of a handoff. A reviewer becomes active
// only on a current delivery; returned work belongs to its maker again.
function projectJobs(tasks: TaskItem[]) {
  const jobs = new Map<string, DeskJob[]>();
  for (const task of tasks) {
    if (task.status === 'done') continue;
    const delivery = Boolean(task.status === 'review' && task.acceptance && task.receipt_message_id);
    function add(agentId: string | null | undefined, label: string, priority: number) {
      if (!agentId) return;
      const list = jobs.get(agentId) ?? [];
      list.push({ task, label, priority, delivery });
      jobs.set(agentId, list);
    }
    const maker = task.assignee_agent_id;
    if (delivery && task.reviewer_agent_id) {
      const reviewer = task.reviewer_agent_id;
      add(maker, '制作已交付', 4);
      switch (task.relay_state) {
        case 'blocked': add(reviewer, '复核受阻', 0); break;
        case 'running': add(reviewer, '复核中', 2); break;
        case 'reported': add(reviewer, '已复核 · 待验收', 1); break;
        default: add(reviewer, '待送复核', 1);
      }
    } else if (task.status === 'review') add(maker, delivery ? '待验收' : '待审查', 1);
    else if (task.active_run_id) add(maker, task.revision_feedback ? '返修中' : '制作中', 2);
    else if (task.waiting_for) add(maker, '待补充', 0);
    else if (task.last_error) add(maker, '执行受阻', 0);
    else add(maker, task.status === 'todo' ? '尚未派发' : '待继续', 3);
  }
  for (const list of jobs.values()) list.sort((a, b) => a.priority - b.priority);
  return jobs;
}

const ANIM_STATUS_LABEL: Record<AnimStateKind, string> = {
  idle: '休息区',
  sleeping: '小憩',
  task_assigned: '接单',
  thinking: '思考中',
  working: '干活中',
  awaiting_approval: '等批准',
  approval_approved: '已批准',
  approval_rejected: '已拒绝',
  task_completed: '已完成',
  error: '出错',
  walking_in: '上班中',
  walking_out: '下班中',
  offline: '离线',
  handoff_walk_to: '交接中',
  handoff_pass: '交接中',
  handoff_walk_back: '返回中',
  meeting_walk_in: '去开会',
  meeting_seated: '开会中',
  meeting_walk_out: '散会中',
};

const MIN_SCALE = 1;
const MAX_SCALE = 4;

function clamp(n: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, n));
}

export const Office25DView: React.FC = React.memo(() => {
  const {
    departments,
    agents,
    rooms,
    discussions,
    approvals,
    tasks,
    openTaskInBoard,
    animationsEnabled,
    reduceMotion,
    defaultOfficeZoom,
    selectedAgentId,
    agentLiveAction,
    selectAgent,
    switchRoom,
    setViewMode,
    focusMessage,
    appendMentionToComposer,
    openApprovalInGovernance,
    openAgentStudio,
    showMeetingPopover,
    setShowMeetingPopover,
    setError,
  } = useOfficeStore(
    useShallow((s) => ({
      departments: s.departments,
      agents: s.agents,
      rooms: s.rooms,
      discussions: s.discussions,
      approvals: s.approvals,
      tasks: s.tasks,
      openTaskInBoard: s.openTaskInBoard,
      animationsEnabled: s.settings.animationsEnabled,
      reduceMotion: s.settings.reduceMotion,
      defaultOfficeZoom: s.settings.defaultOfficeZoom,
      selectedAgentId: s.selectedAgentId,
      agentLiveAction: s.agentLiveAction,
      selectAgent: s.selectAgent,
      switchRoom: s.switchRoom,
      setViewMode: s.setViewMode,
      focusMessage: s.focusMessage,
      appendMentionToComposer: s.appendMentionToComposer,
      openApprovalInGovernance: s.openApprovalInGovernance,
      openAgentStudio: s.openAgentStudio,
      showMeetingPopover: s.showMeetingPopover,
      setShowMeetingPopover: s.setShowMeetingPopover,
      setError: s.setError,
    })),
  );

  const containerRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<OfficeAnimEngine>(new OfficeAnimEngine());
  const initialSyncedRef = useRef(false);

  const [scale, setScale] = useState<number>(defaultOfficeZoom || 2);
  const [userZoomed, setUserZoomed] = useState(false);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [overlayTick, setOverlayTick] = useState(0);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const meetingRoom = rooms.find((r) => r.type === 'meeting');
  const wakeLoopRef = useRef<(() => void) | null>(null);

  const layout = useMemo(
    () => computeOfficeLayout(departments, agents, meetingRoom),
    [departments, agents, meetingRoom],
  );
  const layoutInputsRef = useRef({ departments, agents, rooms });

  useEffect(() => {
    layoutInputsRef.current = { departments, agents, rooms };
    engineRef.current.syncSnapshot(layout, agents, discussions, approvals, {
      animateNewAgents: initialSyncedRef.current,
    });
    initialSyncedRef.current = true;
    setOverlayTick((t) => (t + 1) % 10000);
    wakeLoopRef.current?.();
  }, [layout, agents, rooms, discussions, approvals]);

  useEffect(() => {
    return subscribeOfficeWsEvents((ev) => {
      if (
        ev.type === 'message:trace' ||
        ev.type === 'message:updated' ||
        ev.type === 'memory:created' ||
        ev.type === 'memory:updated' ||
        ev.type === 'memory:deleted' ||
        ev.type === 'settings:updated'
      ) {
        return;
      }
      const store = useOfficeStore.getState();
      const prevInputs = layoutInputsRef.current;
      let currLayout = layoutRef.current;
      if (
        store.departments !== prevInputs.departments ||
        store.agents !== prevInputs.agents ||
        store.rooms !== prevInputs.rooms
      ) {
        layoutInputsRef.current = {
          departments: store.departments,
          agents: store.agents,
          rooms: store.rooms,
        };
        currLayout = computeOfficeLayout(
          store.departments,
          store.agents,
          store.rooms.find((r) => r.type === 'meeting'),
        );
        layoutRef.current = currLayout;
      }
      engineRef.current.handleEvent(ev, currLayout, {
        agents: store.agents,
        departments: store.departments,
        discussions: store.discussions,
        suppressVisualEffects: document.hidden || !animationsEnabledRef.current,
      });
      wakeLoopRef.current?.();
    });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || userZoomed) return;
    const updateAutoScale = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const fitW = Math.floor((rect.width + 20) / layout.logicalWidth);
      const fitH = Math.floor((rect.height + 16) / layout.logicalHeight);
      const cap = defaultOfficeZoom === 1 ? 1 : 3;
      const best = Math.max(MIN_SCALE, Math.min(cap, Math.min(fitW, fitH)));
      setScale(best);
      setPan({ x: 0, y: 0 });
    };
    updateAutoScale();
    const ro = new ResizeObserver(updateAutoScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [layout.logicalWidth, layout.logicalHeight, userZoomed, defaultOfficeZoom]);

  const openAgentConversation = useCallback(
    (agent: AgentPublic) => {
      selectAgent(agent.id);
      const latestAgentMsg = [...useOfficeStore.getState().messages]
        .reverse()
        .find((m) => m.sender_type === 'agent' && m.sender_id === agent.id);
      if (latestAgentMsg) {
        focusMessage(latestAgentMsg.id);
      } else {
        setViewMode('split');
      }
    },
    [selectAgent, focusMessage, setViewMode],
  );

  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const selectedAgentIdRef = useRef(selectedAgentId);
  selectedAgentIdRef.current = selectedAgentId;
  const animationsEnabledRef = useRef(animationsEnabled);
  animationsEnabledRef.current = animationsEnabled;
  const reduceMotionRef = useRef(reduceMotion);
  reduceMotionRef.current = reduceMotion;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let idleTimerId = 0;
    let lastTime = performance.now();
    let lastUiSync = lastTime;
    let lastOverlayDigest = engineRef.current.getOverlayDigest();

    const clearScheduled = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (idleTimerId) {
        window.clearTimeout(idleTimerId);
        idleTimerId = 0;
      }
    };

    const frameLoop = (now: number) => {
      rafId = 0;
      if (document.hidden) return;

      const rawElapsed = Math.max(0, now - lastTime);
      const dt = Math.min(80, rawElapsed);
      lastTime = now;
      const currLayout = layoutRef.current;
      const animOn = animationsEnabledRef.current;
      const redMotion = reduceMotionRef.current;

      if (animOn) {
        engineRef.current.step(
          redMotion ? dt * 0.45 : dt,
          currLayout,
          redMotion ? rawElapsed * 0.45 : rawElapsed,
        );
        renderOfficeScene(
          ctx,
          currLayout,
          engineRef.current,
          { selectedAgentId: selectedAgentIdRef.current },
          redMotion ? 0 : now,
        );
      } else {
        renderOfficeScene(
          ctx,
          currLayout,
          engineRef.current,
          { selectedAgentId: selectedAgentIdRef.current },
          0,
        );
      }

      if (now - lastUiSync >= 140) {
        lastUiSync = now;
        const digest = engineRef.current.getOverlayDigest();
        if (digest !== lastOverlayDigest) {
          lastOverlayDigest = digest;
          setOverlayTick((t) => (t + 1) % 10000);
        }
      }

      if (animOn) {
        if (engineRef.current.hasActiveMotion()) {
          rafId = requestAnimationFrame(frameLoop);
        } else {
          idleTimerId = window.setTimeout(() => {
            idleTimerId = 0;
            if (!document.hidden && !rafId && animationsEnabledRef.current) {
              rafId = requestAnimationFrame(frameLoop);
            }
          }, 1000);
        }
      }
    };

    wakeLoopRef.current = () => {
      if (document.hidden || !animationsEnabledRef.current) return;
      if (idleTimerId) {
        window.clearTimeout(idleTimerId);
        idleTimerId = 0;
      }
      if (!rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(frameLoop);
      }
    };

    if (!document.hidden) {
      renderOfficeScene(
        ctx,
        layoutRef.current,
        engineRef.current,
        { selectedAgentId: selectedAgentIdRef.current },
        animationsEnabledRef.current && !reduceMotionRef.current ? lastTime : 0,
      );
      if (animationsEnabledRef.current) {
        rafId = requestAnimationFrame(frameLoop);
      }
    }

    const onVisibilityChange = () => {
      if (document.hidden) {
        clearScheduled();
      } else {
        lastTime = performance.now();
        engineRef.current.pruneExpiredEffects();
        if (!rafId && animationsEnabledRef.current) rafId = requestAnimationFrame(frameLoop);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      wakeLoopRef.current = null;
      clearScheduled();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx && !document.hidden) {
      renderOfficeScene(
        ctx,
        layout,
        engineRef.current,
        { selectedAgentId },
        animationsEnabled && !reduceMotion ? performance.now() : 0,
      );
    }
    if (animationsEnabled) {
      wakeLoopRef.current?.();
    }
  }, [layout, selectedAgentId, animationsEnabled, reduceMotion]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    setPan({
      x: Math.round(dragRef.current.origX + dx),
      y: Math.round(dragRef.current.origY + dy),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    if (dragRef.current.moved) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const lx = (e.clientX - rect.left) / scale;
    const ly = (e.clientY - rect.top) / scale;

    const liveHit = [...layout.desks]
      .map((desk) => ({
        desk,
        info: engineRef.current.getAgentRenderInfo(desk, layout, 0),
      }))
      .sort((a, b) => b.info.depth - a.info.depth)
      .find(
        ({ info }) =>
          info.visible &&
          lx >= info.hitBox.x &&
          lx <= info.hitBox.x + info.hitBox.w &&
          ly >= info.hitBox.y &&
          ly <= info.hitBox.y + info.hitBox.h,
      );

    if (liveHit) {
      setShowMeetingPopover(false);
      selectAgent(liveHit.desk.agent.id);
      return;
    }

    const deskHit = [...layout.desks]
      .sort((a, b) => b.depth - a.depth)
      .find(
        (d) =>
          lx >= d.hitBox.x &&
          lx <= d.hitBox.x + d.hitBox.w &&
          ly >= d.hitBox.y &&
          ly <= d.hitBox.y + d.hitBox.h,
      );

    if (deskHit) {
      setShowMeetingPopover(false);
      selectAgent(deskHit.agent.id);
      return;
    }

    const mr = layout.meetingRoom.hitBox;
    if (lx >= mr.x && lx <= mr.x + mr.w && ly >= mr.y && ly <= mr.y + mr.h) {
      setShowMeetingPopover(!showMeetingPopover);
      return;
    }

    selectAgent(null);
    setShowMeetingPopover(false);
  };

  const scaledW = layout.logicalWidth * scale;
  const scaledH = layout.logicalHeight * scale;
  const meetingInUse = layout.meetingRoom.inUse || engineRef.current.isMeetingActive();
  const workingAgentsCount = agents.filter((a) => a.status === 'working' || a.status === 'thinking').length;
  const waitingAgentsCount = approvals.filter((a) => a.status === 'pending').length;
  const loungeAgentsCount = agents.filter((a) => a.status === 'idle').length;
  const onlineAgentsCount = agents.filter((a) => a.status !== 'offline').length;
  const selectedAgent = agents.find((a) => a.id === selectedAgentId);
  const jobs = useMemo(() => projectJobs(tasks), [tasks]);
  const selectedJobs = selectedAgent && jobs.get(selectedAgent.id);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const reviewTask = reviewId && tasks.find((task) => task.id === reviewId);
  void overlayTick;

  return (
    <section
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onClick={() => {
        if (!dragRef.current.moved) {
          selectAgent(null);
          setShowMeetingPopover(false);
        }
      }}
      className="relative h-full w-full bg-[var(--ao-office-bg)] overflow-hidden select-none flex items-center justify-center cursor-grab active:cursor-grabbing"
    >
      {/* Subtle architectural pixel dot grid */}
      <div
        className="absolute inset-0 opacity-40 pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(#ABA396 1px, transparent 1px)',
          backgroundSize: '16px 16px',
          maskImage: 'radial-gradient(ellipse 74% 72% at 50% 50%, rgba(0,0,0,0.92) 38%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 74% 72% at 50% 50%, rgba(0,0,0,0.92) 38%, transparent 100%)',
        }}
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 84% 82% at 50% 50%, transparent 56%, rgba(42, 32, 20, 0.085) 100%)',
        }}
      />

      {reviewTask && (
        <div onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
          <DeliveryReview task={reviewTask} close={() => setReviewId(null)} />
        </div>
      )}

      {/* Top-left Swarm Status Summary Chip */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="ao-surface-chip ao-tabular absolute top-3 left-3 h-8 px-3 flex items-center gap-3 text-[11px] font-medium text-gray-700 z-10 pointer-events-none"
      >
        <span className="inline-flex items-center gap-1.5 text-gray-900 font-semibold">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          在线 {onlineAgentsCount}/{agents.length}
        </span>
        {workingAgentsCount > 0 && (
          <span className="inline-flex items-center gap-1 text-blue-700">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
            工位执行 {workingAgentsCount}
          </span>
        )}
        {waitingAgentsCount > 0 && (
          <span className="inline-flex items-center gap-1 text-amber-700">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
            审批角 {waitingAgentsCount}
          </span>
        )}
        <span className="text-gray-400">·</span>
        <span className="text-gray-500">{meetingInUse ? '会议室启用中' : '会议室空闲'}</span>
      </div>

      {/* Selected Agent Quick Control Strip (pixel-agents control surface pattern) */}
      {selectedAgent && !showMeetingPopover && (
        <div
          onClick={(e) => e.stopPropagation()}
          onPointerDown={e => e.stopPropagation()}
          className="ao-surface-card ao-enter-modal absolute top-14 right-3 max-w-[calc(100%-1.5rem)] w-80 p-2 z-10 text-[11px] cursor-default"
        >
          <div className="flex items-center gap-1.5 flex-wrap"
        >
          <span
            className="w-2 h-2 rounded-full shrink-0 ml-1"
            style={{ backgroundColor: selectedAgent.color }}
          />
          <span className="font-semibold text-gray-900 pr-1">{selectedAgent.name}</span>
          <button type="button" className="h-6 px-2 rounded hover:bg-black/5"
            onClick={() => openAgentConversation(selectedAgent)}>对话</button>
          <button
            type="button"
            onClick={() => appendMentionToComposer(selectedAgent.name)}
            className="h-6 px-2 rounded-[6px] bg-black/[0.05] hover:bg-black/[0.1] text-gray-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <MentionIcon size={12} />
            <span>派单</span>
          </button>
          {(selectedAgent.status === 'thinking' || selectedAgent.status === 'working') && (
            <button
              type="button"
              onClick={() => {
                void api.abortAgentTurn(selectedAgent.id).catch((err) => setError((err as Error).message));
              }}
              className="h-6 px-2 rounded-[6px] bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center gap-1 cursor-pointer"
            >
              <StopIcon size={11} />
              <span>中断</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openAgentStudio('edit', selectedAgent.id)}
            className="h-6 px-2 rounded-[6px] bg-indigo-50 hover:bg-indigo-100 text-indigo-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <StudioAddIcon size={12} />
            <span>Studio</span>
          </button>
          <button type="button" className="p-1 ml-auto" aria-label="收起工位" onClick={() => selectAgent(null)}>
            <CloseIcon size={12}/>
          </button>
          </div>
          <div className="mt-2 border-t border-gray-200 overflow-y-auto max-h-44">
            {selectedJobs ? selectedJobs.map(({ task, label, priority, delivery }) => (
              <button key={task.id} type="button" title={task.title}
                onClick={() => delivery ? setReviewId(task.id) : openTaskInBoard(task.id)}
                className="w-full flex items-center gap-2 text-left py-2 px-1 rounded hover:bg-black/5">
                <span className={priority <= 1 ? 'text-amber-800' : 'text-emerald-800'}>{label}</span>
                <span className="flex-1 truncate font-medium">{task.title}</span>
                <span className="text-gray-500">{delivery ? '看交付' : '看任务'} ›</span>
              </button>
            )) : <p className="pt-2 px-1 text-gray-500">暂无未完成任务</p>}
          </div>
        </div>
      )}

      {/* Centered, integer-scaled & integer-panned pixel stage */}
      <div
        className="relative shrink-0"
        style={{
          width: `${scaledW}px`,
          height: `${scaledH}px`,
          transform: `translate3d(${Math.round(pan.x)}px, ${Math.round(pan.y)}px, 0)`,
        }}
      >
        <canvas
          ref={canvasRef}
          width={layout.logicalWidth}
          height={layout.logicalHeight}
          onClick={handleCanvasClick}
          className="block cursor-pointer"
          style={{
            width: `${scaledW}px`,
            height: `${scaledH}px`,
            imageRendering: 'pixelated',
          }}
        />

        {/* Crisp Vector / UI Overlay Layer */}
        <div className="absolute inset-0 pointer-events-none">
          {/* Department Zone Labels */}
          {layout.zones.map((zone) => {
            const safeX = clamp(Math.round(zone.labelAnchor.x * scale), 56, scaledW - 56);
            const safeY = clamp(Math.round(zone.labelAnchor.y * scale), 14, scaledH - 18);
            return (
              <div
                key={zone.dept.id}
                style={{
                  left: `${safeX}px`,
                  top: `${safeY}px`,
                  transform: 'translate(-50%, -50%)',
                }}
                className="ao-office-pill absolute font-semibold text-gray-800 ao-tabular"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: zone.accent }}
                />
                <span>
                  {zone.dept.name} ({zone.agentCount})
                </span>
              </div>
            );
          })}

          {/* Named Area: Lounge */}
          <div
            style={{
              left: `${clamp(Math.round(layout.lounge.labelAnchor.x * scale), 56, scaledW - 56)}px`,
              top: `${clamp(Math.round(layout.lounge.labelAnchor.y * scale), 14, scaledH - 18)}px`,
              transform: 'translate(-50%, -50%)',
              borderColor: 'rgba(101, 163, 138, 0.55)',
            }}
            className="ao-office-pill absolute font-semibold text-emerald-900 ao-tabular"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span>休息区 ({loungeAgentsCount})</span>
          </div>

          {/* Named Area: Approval Corner (clickable shortcut to Governance Queue) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const firstPending = approvals.find((a) => a.status === 'pending');
              openApprovalInGovernance(firstPending?.id ?? null);
            }}
            style={{
              left: `${clamp(Math.round(layout.approvalCorner.labelAnchor.x * scale), 62, scaledW - 62)}px`,
              top: `${clamp(Math.round(layout.approvalCorner.labelAnchor.y * scale), 14, scaledH - 18)}px`,
              transform: 'translate(-50%, -50%)',
              borderColor: waitingAgentsCount > 0 ? 'rgba(217, 119, 6, 0.65)' : 'rgba(217, 119, 6, 0.35)',
            }}
            className="ao-office-pill pointer-events-auto absolute font-semibold text-amber-900 ao-tabular cursor-pointer"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                waitingAgentsCount > 0 ? 'bg-amber-500 animate-pulse' : 'bg-amber-400'
              }`}
            />
            <span>审批角 ({waitingAgentsCount})</span>
          </button>

          {/* Named Area: Glass Meeting Room */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowMeetingPopover(!showMeetingPopover);
            }}
            style={{
              left: `${clamp(Math.round(layout.meetingRoom.labelAnchor.x * scale), 68, scaledW - 68)}px`,
              top: `${clamp(Math.round(layout.meetingRoom.labelAnchor.y * scale), 14, scaledH - 18)}px`,
              transform: 'translate(-50%, -50%)',
              borderColor: 'rgba(111, 179, 209, 0.72)',
            }}
            className="ao-office-pill pointer-events-auto absolute font-semibold text-sky-900 cursor-pointer"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                meetingInUse ? 'bg-sky-500 animate-pulse' : 'bg-sky-400'
              }`}
            />
            <span>
              {meetingRoom?.name || '玻璃会议室 A'} · {meetingInUse ? '讨论中' : '空闲'}
            </span>
          </button>

          {/* Per-agent Crisp Quota Bar, Nameplate & Interactive Approval Hotspot */}
          {layout.desks.map((desk) => {
            const { agent } = desk;
            const info = engineRef.current.getAgentRenderInfo(desk, layout, 0);
            const animState = info.state;
            const isOffline = animState === 'offline';
            const isWaiting = animState === 'awaiting_approval' || agent.status === 'waiting_approval';
            const isWorking =
              animState === 'working' || animState === 'thinking' || animState === 'task_assigned';
            const liveAction = isWorking ? agentLiveAction[agent.id] : undefined;
            const isError = animState === 'error';
            const isSelected = selectedAgentId === agent.id;
            const assignments = jobs.get(agent.id);
            const lead = assignments?.[0];

            const remainPct = Math.max(
              0,
              Math.min(
                100,
                ((agent.quota_limit - agent.quota_used) / Math.max(agent.quota_limit, 0.01)) * 100,
              ),
            );
            const barColor =
              remainPct >= 20 ? 'bg-emerald-500' : remainPct >= 10 ? 'bg-amber-500' : 'bg-rose-500';

            const pending = approvals.find(
              (ap) => ap.agent_id === agent.id && ap.status === 'pending',
            );

            const quotaAnchor = info.visible ? info.quotaBarAnchor : desk.quotaBarAnchor;
            const nameplateAnchor = info.visible ? info.nameplateAnchor : desk.nameplateAnchor;
            const iconAnchor = info.visible ? info.iconAnchor : desk.iconPos;

            return (
              <React.Fragment key={agent.id}>
                {/* Quota Bar anchored over live agent Area */}
                <div
                  title={`${agent.name} 额度：已用 $${agent.quota_used.toFixed(2)} / $${agent.quota_limit.toFixed(2)}（剩余 ${remainPct.toFixed(0)}%）`}
                  style={{
                    left: `${clamp(Math.round(quotaAnchor.x * scale), 30, scaledW - 30)}px`,
                    top: `${clamp(Math.round(quotaAnchor.y * scale), 10, scaledH - 12)}px`,
                    transform: 'translate(-50%, -100%)',
                  }}
                  className="pointer-events-auto absolute w-12 h-1.5 bg-white/95 border border-black/15 rounded-full overflow-hidden shadow-2xs"
                >
                  <div
                    className={`h-full ${barColor} transition-all`}
                    style={{ width: `${Math.max(4, remainPct)}%` }}
                  />
                </div>

                {/* Clickable hotspot over awaiting_approval badge in Approval Corner -> opens Governance */}
                {isWaiting && pending && (
                  <button
                    type="button"
                    aria-label="前往治理审批中心处理"
                    title="点击前往治理中心审批"
                    onClick={(e) => {
                      e.stopPropagation();
                      openApprovalInGovernance(pending.id);
                    }}
                    style={{
                      left: `${clamp(Math.round((iconAnchor.x + 8) * scale), 16, scaledW - 16)}px`,
                      top: `${clamp(Math.round((iconAnchor.y + 4) * scale), 16, scaledH - 16)}px`,
                      width: `${Math.max(22, 16 * scale)}px`,
                      height: `${Math.max(22, 16 * scale)}px`,
                      transform: 'translate(-50%, -50%)',
                    }}
                    className="pointer-events-auto absolute bg-transparent hover:bg-amber-400/15 rounded-full cursor-pointer"
                  />
                )}

                {/* Crisp Nameplate + Area/Status Pill */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMeetingPopover(false);
                    if (isWaiting && pending) {
                      openApprovalInGovernance(pending.id);
                    } else {
                      selectAgent(agent.id);
                    }
                  }}
                  style={{
                    left: `${clamp(Math.round(nameplateAnchor.x * scale), 56, scaledW - 56)}px`,
                    top: `${clamp(Math.round(nameplateAnchor.y * scale), 14, scaledH - 28)}px`,
                    transform: 'translate(-50%, 0)',
                    borderColor: isSelected ? desk.deptAccent : isWaiting ? '#D97706' : undefined,
                  }}
                  className={`ao-office-pill pointer-events-auto absolute font-medium cursor-pointer ${
                    isOffline ? 'opacity-75 text-gray-500' : 'text-gray-900'
                  } ${isSelected ? 'ring-2 ring-gray-900/15' : ''}`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isOffline
                        ? 'bg-gray-400'
                        : isError
                          ? 'bg-rose-500'
                          : isWaiting
                            ? 'bg-amber-500 animate-pulse'
                            : isWorking
                              ? 'bg-blue-600 animate-pulse'
                              : 'bg-emerald-500'
                    }`}
                  />
                  <span className="font-semibold">{agent.name}</span>
                  <span className="text-[10px] text-gray-500">
                    · {isWaiting || !lead ? liveAction || ANIM_STATUS_LABEL[animState] : lead.label}
                    {assignments && assignments.length > 1 && !isWaiting && ` +${assignments.length - 1}`}
                  </span>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Meeting room info popover */}
      {showMeetingPopover && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="ao-surface-card ao-enter-modal absolute top-4 right-4 w-76 p-4 z-20 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-900">
              <MeetingRoomIcon size={16} className="text-sky-600" active />
              <span>{meetingRoom?.name || '玻璃会议室 A'}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowMeetingPopover(false)}
              className="p-1 rounded-lg text-gray-400 hover:text-gray-700 cursor-pointer"
            >
              <CloseIcon size={14} />
            </button>
          </div>
          <p className="text-xs text-gray-600 leading-relaxed">
            当前状态：
            <span className="font-medium text-sky-700">
              {meetingInUse ? '正在进行跨部门协作讨论' : '空闲（跨部门讨论或分房开会时自动启用）'}
            </span>
            。
          </p>
          <div className="space-y-1.5 pt-1 border-t border-gray-100">
            <div className="text-[11px] font-medium text-gray-500">活跃分房会议室</div>
            {rooms
              .filter((r) => r.type === 'meeting' && r.status !== 'archived')
              .map((mr) => (
                <button
                  key={mr.id}
                  type="button"
                  onClick={() => {
                    void switchRoom(mr.id);
                    setViewMode('split');
                    setShowMeetingPopover(false);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-sky-50/70 hover:bg-sky-100 text-left flex items-center justify-between text-xs text-sky-900 cursor-pointer"
                >
                  <span className="truncate font-medium">{mr.name}</span>
                  <span className="text-[10px] text-sky-600 shrink-0 ml-2">进入聊天 →</span>
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Bottom bar: responsive non-overlapping Legend + Quick Approval Action + Pixel Zoom Controls */}
      <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-2 pointer-events-none z-10">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {[
            { label: '工位', dot: 'bg-blue-600' },
            { label: '会议室', dot: 'bg-sky-500' },
            { label: '审批角', dot: 'bg-amber-500' },
            { label: '休息区', dot: 'bg-emerald-500' },
            { label: '离线', dot: 'bg-gray-400' },
          ].map((item) => (
            <span
              key={item.label}
              className="ao-surface-chip h-7 px-2 inline-flex items-center gap-1.5 text-[10.5px] font-medium text-gray-700 whitespace-nowrap"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot}`} />
              <span>{item.label}</span>
            </span>
          ))}
        </div>

        <div
          onClick={(e) => e.stopPropagation()}
          className="flex items-center gap-1.5 shrink-0 pointer-events-auto"
        >
          {waitingAgentsCount > 0 && (
            <button
              type="button"
              onClick={() => {
                openApprovalInGovernance(approvals.find((a) => a.status === 'pending')?.id ?? null);
              }}
              className="ao-btn ao-btn-warning !h-7 px-2.5 text-[11px] shrink-0"
            >
              <ApprovalsIcon size={13} active />
              <span>审批 ({waitingAgentsCount})</span>
            </button>
          )}

          <div className="ao-surface-chip h-7 px-1 inline-flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setUserZoomed(true);
                setScale((s) => Math.max(MIN_SCALE, s - 1));
              }}
              disabled={scale <= MIN_SCALE}
              title="缩小（整数倍）"
              className="w-6 h-6 shrink-0 rounded-[6px] inline-flex items-center justify-center text-gray-600 hover:bg-[var(--ao-hover-wash)] disabled:opacity-40 cursor-pointer transition-colors"
            >
              <ZoomOutIcon size={13} />
            </button>
            <span className="px-1.5 text-[11px] font-mono font-semibold text-gray-800 ao-tabular select-none whitespace-nowrap">
              {scale}×
            </span>
            <button
              type="button"
              onClick={() => {
                setUserZoomed(false);
                setPan({ x: 0, y: 0 });
              }}
              title="自动适配窗口（居中整数倍）"
              className="w-6 h-6 shrink-0 rounded-[6px] inline-flex items-center justify-center text-gray-600 hover:bg-[var(--ao-hover-wash)] cursor-pointer transition-colors"
            >
              <ResetViewIcon size={13} />
            </button>
            <button
              type="button"
              onClick={() => {
                setUserZoomed(true);
                setScale((s) => Math.min(MAX_SCALE, s + 1));
              }}
              disabled={scale >= MAX_SCALE}
              title="放大（整数倍）"
              className="w-6 h-6 shrink-0 rounded-[6px] inline-flex items-center justify-center text-gray-600 hover:bg-[var(--ao-hover-wash)] disabled:opacity-40 cursor-pointer transition-colors"
            >
              <ZoomInIcon size={13} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
});
