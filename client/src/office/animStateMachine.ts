import type {
  AgentPublic,
  AgentStatus,
  ApprovalRequest,
  Department,
  Discussion,
  WSEvent,
} from '@shared/types';
import { gridToIso, type DeskLayout, type IsoPoint, type OfficeLayout } from './layout';
import { findTilePath, getWalkFacing, type TileCoord } from './pathfinding';

export const WALK_SPEED_TILES_PER_SEC = 2.1;
export const MAX_CONCURRENT_WALKERS = 4;
export const IDLE_SLEEP_THRESHOLD_MS = 60_000;

export type AnimStateKind =
  | 'idle'
  | 'sleeping'
  | 'task_assigned'
  | 'thinking'
  | 'working'
  | 'awaiting_approval'
  | 'approval_approved'
  | 'approval_rejected'
  | 'task_completed'
  | 'error'
  | 'walking_in'
  | 'walking_out'
  | 'offline'
  | 'handoff_walk_to'
  | 'handoff_pass'
  | 'handoff_walk_back'
  | 'meeting_walk_in'
  | 'meeting_seated'
  | 'meeting_walk_out';

export type CharacterPose =
  | 'idle'
  | 'look_up'
  | 'think'
  | 'work'
  | 'raise_hand'
  | 'stretch'
  | 'droop'
  | 'scratch'
  | 'sleep'
  | 'walk_front'
  | 'walk_back';

export interface WalkState {
  path: TileCoord[];
  segmentIndex: number;
  segmentProgress: number; // 0..1
  currentTile: TileCoord;
  goalTile: TileCoord;
  facing: 'front' | 'back';
  flipX: boolean;
  onArriveState: AnimStateKind;
}

export interface AgentAnimRuntime {
  agentId: string;
  state: AnimStateKind;
  stateElapsedMs: number;
  idleElapsedMs: number;
  backendStatus: AgentStatus;
  queuedTargetStatus: AgentStatus | null;
  walk: WalkState | null;
  pendingWalk: {
    goalTile: TileCoord;
    onArriveState: AnimStateKind;
    kind: AnimStateKind;
  } | null;
  fadeAlpha: number;
  handoffTargetId: string | null;
  meetingSeatIndex: number | null;
  quotaRatio: number; // 0..1 remaining
  monitorFlashRedMs: number;
  visualPos?: IsoPoint;
}

export interface FlyingEffect {
  id: string;
  kind: 'envelope_in' | 'card_out' | 'doc_pass' | 'check_burst' | 'reject_x' | 'smoke_puff';
  from: IsoPoint;
  to: IsoPoint;
  elapsedMs: number;
  durationMs: number;
  createdAtMs: number;
  agentId?: string;
}

const MAX_FLOATING_EFFECTS = 64;

export interface MeetingAnimation {
  discussionId: string;
  participantIds: string[];
  seatByAgent: Map<string, number>;
  speakerQueue: Array<{ agentId: string; remainingMs: number }>;
  endingRequested: boolean;
}

export type OfficeAreaKind =
  | 'work_desk'
  | 'meeting_room'
  | 'approval_corner'
  | 'lounge'
  | 'corridor'
  | 'offline';

export interface AgentRenderInfo {
  agentId: string;
  area: OfficeAreaKind;
  visible: boolean;
  isAtDesk: boolean;
  isWalking: boolean;
  isInMeeting: boolean;
  pos: IsoPoint;
  nameplateAnchor: IsoPoint;
  quotaBarAnchor: IsoPoint;
  iconAnchor: IsoPoint;
  depth: number;
  pose: CharacterPose;
  flipX: boolean;
  alpha: number;
  state: AnimStateKind;
  quotaRatio: number;
  monitorMode: 'normal' | 'working' | 'error_flash' | 'off';
  hitBox: { x: number; y: number; w: number; h: number };
}

function isWalkKind(k: AnimStateKind): boolean {
  return (
    k === 'walking_in' ||
    k === 'walking_out' ||
    k === 'handoff_walk_to' ||
    k === 'handoff_walk_back' ||
    k === 'meeting_walk_in' ||
    k === 'meeting_walk_out'
  );
}

export class OfficeAnimEngine {
  private runtimes = new Map<string, AgentAnimRuntime>();
  private effects: FlyingEffect[] = [];
  private activeMeeting: MeetingAnimation | null = null;
  private effectSeq = 0;

  getRuntime(agentId: string): AgentAnimRuntime | undefined {
    return this.runtimes.get(agentId);
  }

  getEffects(): readonly FlyingEffect[] {
    return this.effects;
  }

  getActiveMeeting(): MeetingAnimation | null {
    return this.activeMeeting;
  }

  isMeetingActive(): boolean {
    return this.activeMeeting !== null;
  }

  getCurrentSpeakerId(): string | null {
    return this.activeMeeting?.speakerQueue[0]?.agentId ?? null;
  }

  countActiveWalkers(): number {
    let count = 0;
    for (const rt of this.runtimes.values()) {
      if (rt.walk !== null) count++;
    }
    return count;
  }

  hasActiveMotion(): boolean {
    if (this.effects.length > 0 || this.activeMeeting !== null) {
      return true;
    }
    for (const rt of this.runtimes.values()) {
      if (
        rt.walk !== null ||
        rt.monitorFlashRedMs > 0 ||
        (rt.state !== 'idle' && rt.state !== 'offline' && rt.state !== 'sleeping')
      ) {
        return true;
      }
    }
    return false;
  }

  getOverlayDigest(): string {
    const meetingPart = this.activeMeeting
      ? `${this.activeMeeting.discussionId}:${this.activeMeeting.speakerQueue[0]?.agentId ?? ''}`
      : '';
    const parts: string[] = [meetingPart];
    for (const rt of this.runtimes.values()) {
      const wu = rt.walk
        ? `${rt.walk.currentTile.u.toFixed(1)},${rt.walk.segmentProgress.toFixed(1)}`
        : '';
      const wv = rt.walk ? rt.walk.currentTile.v.toFixed(1) : '';
      const vp = rt.visualPos ? `${Math.round(rt.visualPos.x)},${Math.round(rt.visualPos.y)}` : '';
      parts.push(`${rt.agentId}:${rt.state}:${wu}:${wv}:${vp}:${rt.meetingSeatIndex ?? ''}`);
    }
    return parts.join('|');
  }

  syncSnapshot(
    layout: OfficeLayout,
    agents: AgentPublic[],
    discussions: Discussion[],
    approvals: ApprovalRequest[],
    opts?: { animateNewAgents?: boolean },
  ): void {
    const aliveIds = new Set(agents.map((a) => a.id));
    for (const id of this.runtimes.keys()) {
      if (!aliveIds.has(id)) {
        this.runtimes.delete(id);
      }
    }

    for (const ag of agents) {
      const quotaRatio = Math.max(
        0,
        Math.min(1, (ag.quota_limit - ag.quota_used) / Math.max(ag.quota_limit, 0.01)),
      );
      const existing = this.runtimes.get(ag.id);
      if (!existing) {
        const hasPendingApproval = approvals.some(
          (ap) => ap.agent_id === ag.id && ap.status === 'pending',
        );
        const initialState: AnimStateKind =
          ag.status === 'offline'
            ? 'offline'
            : hasPendingApproval || ag.status === 'waiting_approval'
              ? 'awaiting_approval'
              : ag.status === 'thinking'
                ? 'thinking'
                : ag.status === 'working'
                  ? 'working'
                  : 'idle';

        const rt: AgentAnimRuntime = {
          agentId: ag.id,
          state: initialState,
          stateElapsedMs: 0,
          idleElapsedMs: 0,
          backendStatus: ag.status,
          queuedTargetStatus: null,
          walk: null,
          pendingWalk: null,
          fadeAlpha: ag.status === 'offline' ? 0 : 1,
          handoffTargetId: null,
          meetingSeatIndex: null,
          quotaRatio,
          monitorFlashRedMs: 0,
        };
        this.runtimes.set(ag.id, rt);

        if (opts?.animateNewAgents && ag.status !== 'offline') {
          this.startWalkIn(ag.id, layout);
        }
      } else {
        existing.quotaRatio = quotaRatio;
        existing.backendStatus = ag.status;
      }
    }

    // Sync active meeting from snapshot if none running
    if (!this.activeMeeting) {
      const liveDisc = discussions.find(
        (d) => d.status === 'active' && d.participant_agent_ids.length >= 2,
      );
      if (liveDisc) {
        this.startMeeting(liveDisc, layout);
      }
    }
  }

  private suppressEffects = false;

  handleEvent(
    ev: WSEvent,
    layout: OfficeLayout,
    ctx: { agents: AgentPublic[]; departments: Department[]; discussions: Discussion[]; suppressVisualEffects?: boolean },
  ): void {
    this.pruneExpiredEffects();
    const prevSuppress = this.suppressEffects;
    if (ctx.suppressVisualEffects) {
      this.suppressEffects = true;
    }
    try {
      this.handleEventInner(ev, layout, ctx);
    } finally {
      this.suppressEffects = prevSuppress;
    }
  }

  private handleEventInner(
    ev: WSEvent,
    layout: OfficeLayout,
    ctx: { agents: AgentPublic[]; departments: Department[]; discussions: Discussion[] },
  ): void {
    switch (ev.type) {
      case 'agent:created': {
        const ag = ev.payload;
        if (!this.runtimes.has(ag.id)) {
          this.runtimes.set(ag.id, {
            agentId: ag.id,
            state: 'walking_in',
            stateElapsedMs: 0,
            idleElapsedMs: 0,
            backendStatus: ag.status,
            queuedTargetStatus: null,
            walk: null,
            pendingWalk: null,
            fadeAlpha: 0.15,
            handoffTargetId: null,
            meetingSeatIndex: null,
            quotaRatio: 1,
            monitorFlashRedMs: 0,
          });
          this.startWalkIn(ag.id, layout);
        }
        break;
      }

      case 'agent:deleted': {
        this.runtimes.delete(ev.payload.id);
        break;
      }

      case 'agent:quota_updated': {
        const rt = this.runtimes.get(ev.payload.agentId);
        if (rt) {
          rt.quotaRatio = Math.max(
            0,
            Math.min(
              1,
              (ev.payload.quota_limit - ev.payload.quota_used) /
                Math.max(ev.payload.quota_limit, 0.01),
            ),
          );
        }
        break;
      }

      case 'agent:status_changed': {
        const { agentId, status } = ev.payload;
        const rt = this.runtimes.get(agentId);
        if (!rt) break;
        const prevBackend = rt.backendStatus;
        rt.backendStatus = status;

        if (status === 'offline') {
          this.startWalkOut(agentId, layout);
          break;
        }
        if (prevBackend === 'offline') {
          this.startWalkIn(agentId, layout);
          break;
        }

        // Priority preemption for waiting_approval
        if (status === 'waiting_approval') {
          this.preemptToState(rt, 'awaiting_approval');
          break;
        }

        // Keep brief beat for task_assigned / approval_approved / approval_rejected / error
        if (
          rt.state === 'task_assigned' ||
          rt.state === 'approval_approved' ||
          rt.state === 'approval_rejected'
        ) {
          rt.queuedTargetStatus = status;
          break;
        }

        if (rt.state === 'error' && status === 'idle') {
          // Error pose stays visible briefly until next task or manual settle
          break;
        }

        if (status === 'thinking') {
          if (rt.state !== 'meeting_walk_in' && rt.state !== 'meeting_seated') {
            this.setDeskState(rt, 'thinking');
          }
        } else if (status === 'working') {
          if (rt.state !== 'meeting_walk_in' && rt.state !== 'meeting_seated') {
            this.setDeskState(rt, 'working');
          }
        } else if (status === 'idle') {
          if (prevBackend === 'working' && rt.state === 'working') {
            this.triggerTaskCompleted(rt, layout);
          } else if (
            rt.state === 'thinking' ||
            rt.state === 'working' ||
            rt.state === 'awaiting_approval'
          ) {
            this.setDeskState(rt, 'idle');
          }
        }
        break;
      }

      case 'message:delta': {
        const { agentId, discussionId } = ev.payload;
        const rt = this.runtimes.get(agentId);
        if (rt && rt.state !== 'error' && rt.state !== 'awaiting_approval') {
          if (
            rt.state !== 'task_assigned' &&
            rt.state !== 'meeting_walk_in' &&
            rt.state !== 'meeting_seated' &&
            rt.state !== 'handoff_walk_to' &&
            rt.state !== 'handoff_pass'
          ) {
            this.setDeskState(rt, 'working');
          }
        }
        if (discussionId && this.activeMeeting?.discussionId === discussionId) {
          this.enqueueSpeaker(agentId, 1100);
        }
        break;
      }

      case 'message:created': {
        const msg = ev.payload;
        if (msg.sender_type === 'user') {
          // Determine target agents mentioned (or department / default)
          const targets = this.resolveUserTargets(msg.content, ctx.agents, ctx.departments);
          for (const target of targets) {
            const rt = this.runtimes.get(target.id);
            const desk = layout.desks.find((d) => d.agent.id === target.id);
            if (!rt || !desk || rt.backendStatus === 'offline') continue;

            // Spawn envelope flying from top of office to target desk
            this.spawnEffect({
              kind: 'envelope_in',
              from: { x: desk.deskPos.x + 24, y: 8 },
              to: { x: desk.deskPos.x + 24, y: desk.deskPos.y + 8 },
              durationMs: 420,
              agentId: target.id,
            });
            this.setDeskState(rt, 'task_assigned');
            rt.queuedTargetStatus = 'thinking';
          }
        } else if (msg.sender_type === 'agent') {
          const rt = this.runtimes.get(msg.sender_id);
          if (rt && msg.content.startsWith('（执行出错：')) {
            this.triggerError(rt, layout);
            break;
          }
          if (rt && msg.kind === 'task_card' && msg.metadata?.taskCard?.status === 'done') {
            this.triggerTaskCompleted(rt, layout);
          }
          if (msg.discussion_id && this.activeMeeting?.discussionId === msg.discussion_id) {
            this.enqueueSpeaker(msg.sender_id, 1300);
          } else if (!msg.discussion_id && msg.mentions.length > 0 && rt) {
            // Check same-department handoff walk
            const senderAgent = ctx.agents.find((a) => a.id === msg.sender_id);
            const peer = ctx.agents.find(
              (a) =>
                a.id !== msg.sender_id &&
                a.status !== 'offline' &&
                msg.mentions.includes(a.name) &&
                a.department_id === senderAgent?.department_id,
            );
            if (peer) {
              this.triggerHandoff(msg.sender_id, peer.id, layout);
            }
          }
        }
        break;
      }

      case 'approval:created': {
        const rt = this.runtimes.get(ev.payload.agent_id);
        if (rt) {
          this.preemptToState(rt, 'awaiting_approval');
        }
        break;
      }

      case 'approval:updated': {
        const ap = ev.payload;
        const rt = this.runtimes.get(ap.agent_id);
        const desk = layout.desks.find((d) => d.agent.id === ap.agent_id);
        if (!rt) break;

        if (ap.status === 'approved' || ap.status === 'executed') {
          if (desk) {
            this.spawnEffect({
              kind: 'check_burst',
              from: { x: desk.iconPos.x, y: desk.iconPos.y },
              to: { x: desk.iconPos.x, y: desk.iconPos.y - 6 },
              durationMs: 750,
              agentId: ap.agent_id,
            });
          }
          this.setDeskState(rt, 'approval_approved');
          rt.queuedTargetStatus = ap.status === 'approved' ? 'working' : 'idle';
        } else if (ap.status === 'rejected') {
          if (desk) {
            this.spawnEffect({
              kind: 'reject_x',
              from: { x: desk.iconPos.x + 2, y: desk.iconPos.y },
              to: { x: desk.iconPos.x + 2, y: desk.iconPos.y - 4 },
              durationMs: 750,
              agentId: ap.agent_id,
            });
          }
          this.setDeskState(rt, 'approval_rejected');
          rt.queuedTargetStatus = 'idle';
        } else if (ap.status === 'failed') {
          this.triggerError(rt, layout);
        }
        break;
      }

      case 'discussion:created': {
        const disc = ev.payload;
        if (disc.status === 'active' && disc.participant_agent_ids.length >= 2) {
          const depts = new Set(
            disc.participant_agent_ids
              .map((id) => ctx.agents.find((a) => a.id === id)?.department_id)
              .filter(Boolean),
          );
          if (depts.size >= 2 || disc.participant_agent_ids.length >= 3) {
            this.startMeeting(disc, layout);
          }
        }
        break;
      }

      case 'discussion:updated': {
        const disc = ev.payload;
        if (disc.status === 'active' && disc.participant_agent_ids.length >= 2) {
          if (!this.activeMeeting) {
            const depts = new Set(
              disc.participant_agent_ids
                .map((id) => ctx.agents.find((a) => a.id === id)?.department_id)
                .filter(Boolean),
            );
            if (depts.size >= 2 || disc.participant_agent_ids.length >= 3) {
              this.startMeeting(disc, layout);
            }
          } else if (this.activeMeeting.discussionId === disc.id) {
            for (const pid of disc.participant_agent_ids) {
              if (!this.activeMeeting.seatByAgent.has(pid) && this.activeMeeting.seatByAgent.size < layout.meetingRoom.seats.length) {
                const idx = this.activeMeeting.seatByAgent.size;
                this.activeMeeting.seatByAgent.set(pid, idx);
                this.activeMeeting.participantIds.push(pid);
                this.walkAgentToTile(pid, layout.meetingRoom.seats[idx].tile, 'meeting_walk_in', 'meeting_seated', layout);
              }
            }
          }
        } else if (
          this.activeMeeting &&
          this.activeMeeting.discussionId === disc.id &&
          (disc.status === 'completed' || disc.status === 'stopped')
        ) {
          this.activeMeeting.endingRequested = true;
        }
        break;
      }
    }
  }

  triggerError(rt: AgentAnimRuntime, layout: OfficeLayout): void {
    this.preemptToState(rt, 'error');
    rt.monitorFlashRedMs = 480;
    const desk = layout.desks.find((d) => d.agent.id === rt.agentId);
    if (desk) {
      this.spawnEffect({
        kind: 'smoke_puff',
        from: { x: desk.monitorAnchor.x - 6, y: desk.monitorAnchor.y - 8 },
        to: { x: desk.monitorAnchor.x - 6, y: desk.monitorAnchor.y - 22 },
        durationMs: 1200,
        agentId: rt.agentId,
      });
    }
  }

  triggerTaskCompleted(rt: AgentAnimRuntime, layout: OfficeLayout): void {
    const desk = layout.desks.find((d) => d.agent.id === rt.agentId);
    if (desk) {
      this.spawnEffect({
        kind: 'check_burst',
        from: { x: desk.iconPos.x, y: desk.iconPos.y },
        to: { x: desk.iconPos.x, y: desk.iconPos.y - 8 },
        durationMs: 900,
        agentId: rt.agentId,
      });
      this.spawnEffect({
        kind: 'card_out',
        from: { x: desk.deskPos.x + 28, y: desk.deskPos.y + 4 },
        to: { x: layout.logicalWidth - 16, y: 10 },
        durationMs: 750,
        agentId: rt.agentId,
      });
    }
    this.setDeskState(rt, 'task_completed');
    rt.queuedTargetStatus = 'idle';
  }

  triggerHandoff(fromAgentId: string, toAgentId: string, layout: OfficeLayout): void {
    const fromRt = this.runtimes.get(fromAgentId);
    const toDesk = layout.desks.find((d) => d.agent.id === toAgentId);
    if (!fromRt || !toDesk) return;
    if (fromRt.state === 'error' || fromRt.state === 'awaiting_approval' || fromRt.backendStatus === 'offline') {
      return;
    }
    fromRt.handoffTargetId = toAgentId;
    this.walkAgentToTile(
      fromAgentId,
      toDesk.handoffTile,
      'handoff_walk_to',
      'handoff_pass',
      layout,
    );
  }

  startWalkIn(agentId: string, layout: OfficeLayout): void {
    const rt = this.runtimes.get(agentId);
    const desk = layout.desks.find((d) => d.agent.id === agentId);
    if (!rt || !desk) return;
    rt.fadeAlpha = 0.2;
    this.walkAgentToTile(
      agentId,
      desk.standTile,
      'walking_in',
      'idle',
      layout,
      layout.door.entryTile,
    );
  }

  startWalkOut(agentId: string, layout: OfficeLayout): void {
    const rt = this.runtimes.get(agentId);
    if (!rt) return;
    this.walkAgentToTile(
      agentId,
      layout.door.entryTile,
      'walking_out',
      'offline',
      layout,
    );
  }

  startMeeting(disc: Discussion, layout: OfficeLayout): void {
    const participants = disc.participant_agent_ids.slice(0, layout.meetingRoom.seats.length);
    const seatByAgent = new Map<string, number>();
    participants.forEach((pid, idx) => seatByAgent.set(pid, idx));

    this.activeMeeting = {
      discussionId: disc.id,
      participantIds: participants,
      seatByAgent,
      speakerQueue: [],
      endingRequested: false,
    };

    participants.forEach((pid, idx) => {
      const rt = this.runtimes.get(pid);
      if (!rt || rt.backendStatus === 'offline') return;
      rt.meetingSeatIndex = idx;
      this.walkAgentToTile(
        pid,
        layout.meetingRoom.seats[idx].tile,
        'meeting_walk_in',
        'meeting_seated',
        layout,
      );
    });
  }

  private endMeeting(layout: OfficeLayout): void {
    const meeting = this.activeMeeting;
    if (!meeting) return;
    this.activeMeeting = null;

    for (const pid of meeting.participantIds) {
      const rt = this.runtimes.get(pid);
      const desk = layout.desks.find((d) => d.agent.id === pid);
      if (!rt || !desk) continue;
      rt.meetingSeatIndex = null;
      if (rt.backendStatus === 'offline') continue;
      if (rt.state === 'error' || rt.state === 'awaiting_approval') continue;
      this.walkAgentToTile(pid, desk.standTile, 'meeting_walk_out', 'idle', layout);
    }
  }

  private enqueueSpeaker(agentId: string, durationMs: number): void {
    if (!this.activeMeeting) return;
    const q = this.activeMeeting.speakerQueue;
    const last = q[q.length - 1];
    if (last && last.agentId === agentId) {
      last.remainingMs = Math.max(last.remainingMs, durationMs);
    } else {
      q.push({ agentId, remainingMs: durationMs });
    }
  }

  private walkAgentToTile(
    agentId: string,
    goalTile: TileCoord,
    walkKind: AnimStateKind,
    onArriveState: AnimStateKind,
    layout: OfficeLayout,
    explicitStartTile?: TileCoord,
  ): void {
    const rt = this.runtimes.get(agentId);
    const desk = layout.desks.find((d) => d.agent.id === agentId);
    if (!rt) return;

    const startTile =
      explicitStartTile ||
      rt.walk?.currentTile ||
      (rt.state === 'meeting_seated' &&
        rt.meetingSeatIndex !== null &&
        layout.meetingRoom.seats[rt.meetingSeatIndex]?.tile) ||
      desk?.standTile ||
      layout.door.entryTile;

    if (this.countActiveWalkers() >= MAX_CONCURRENT_WALKERS && rt.walk === null) {
      // Cap reached: queue cleanly while waiting at own desk / current spot
      rt.pendingWalk = { goalTile, onArriveState, kind: walkKind };
      if (!isWalkKind(rt.state)) {
        // stay in current seated/desk pose until slot frees
      }
      return;
    }

    const path = findTilePath(
      startTile,
      goalTile,
      layout.gridW,
      layout.gridD,
      layout.obstacles,
    );

    if (path.length === 0) {
      rt.walk = null;
      rt.pendingWalk = null;
      rt.state = onArriveState;
      rt.stateElapsedMs = 0;
      rt.fadeAlpha = onArriveState === 'offline' ? 0 : 1;
      return;
    }

    const facing = getWalkFacing(startTile, path[0]);
    rt.state = walkKind;
    rt.stateElapsedMs = 0;
    rt.idleElapsedMs = 0;
    rt.pendingWalk = null;
    rt.walk = {
      path,
      segmentIndex: 0,
      segmentProgress: 0,
      currentTile: startTile,
      goalTile,
      facing: facing.facing,
      flipX: facing.flipX,
      onArriveState,
    };
  }

  private preemptToState(rt: AgentAnimRuntime, state: AnimStateKind): void {
    rt.walk = null;
    rt.pendingWalk = null;
    rt.handoffTargetId = null;
    rt.state = state;
    rt.stateElapsedMs = 0;
    rt.idleElapsedMs = 0;
    rt.fadeAlpha = state === 'offline' ? 0 : 1;
  }

  private setDeskState(rt: AgentAnimRuntime, state: AnimStateKind): void {
    if (isWalkKind(rt.state) && (state === 'idle' || state === 'thinking' || state === 'working')) {
      rt.queuedTargetStatus = state === 'idle' ? 'idle' : state === 'thinking' ? 'thinking' : 'working';
      return;
    }
    rt.state = state;
    rt.stateElapsedMs = 0;
    rt.idleElapsedMs = 0;
    rt.fadeAlpha = state === 'offline' ? 0 : 1;
  }

  step(dtMs: number, layout: OfficeLayout, idleElapsedDtMs?: number): void {
    const dt = Math.max(0, Math.min(dtMs, 100));
    const idleDt = Math.max(0, Math.min(idleElapsedDtMs ?? dt, 60_000));
    this.pruneExpiredEffects();

    // Advance floating effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      this.effects[i].elapsedMs += dt;
      if (this.effects[i].elapsedMs >= this.effects[i].durationMs) {
        this.effects.splice(i, 1);
      }
    }

    // Advance meeting speaker queue and check completion
    if (this.activeMeeting) {
      if (this.activeMeeting.speakerQueue.length > 0) {
        this.activeMeeting.speakerQueue[0].remainingMs -= dt;
        if (this.activeMeeting.speakerQueue[0].remainingMs <= 0) {
          this.activeMeeting.speakerQueue.shift();
        }
      }
      if (
        this.activeMeeting.endingRequested &&
        this.activeMeeting.speakerQueue.length === 0
      ) {
        const anyStillWalkingIn = this.activeMeeting.participantIds.some(
          (id) => this.runtimes.get(id)?.state === 'meeting_walk_in',
        );
        if (!anyStillWalkingIn) {
          this.endMeeting(layout);
        }
      }
    }

    // Periodic ambient smoke while in error state
    for (const rt of this.runtimes.values()) {
      rt.stateElapsedMs += dt;
      if (rt.monitorFlashRedMs > 0) {
        rt.monitorFlashRedMs = Math.max(0, rt.monitorFlashRedMs - dt);
      }

      if (rt.state === 'error' && Math.floor((rt.stateElapsedMs - dt) / 1400) < Math.floor(rt.stateElapsedMs / 1400)) {
        const desk = layout.desks.find((d) => d.agent.id === rt.agentId);
        if (desk) {
          this.spawnEffect({
            kind: 'smoke_puff',
            from: { x: desk.monitorAnchor.x - 6, y: desk.monitorAnchor.y - 8 },
            to: { x: desk.monitorAnchor.x - 6, y: desk.monitorAnchor.y - 22 },
            durationMs: 1100,
            agentId: rt.agentId,
          });
        }
      }

      // Timed state transitions
      if (rt.state === 'task_assigned' && rt.stateElapsedMs >= 420) {
        const next = rt.queuedTargetStatus === 'working' ? 'working' : 'thinking';
        rt.queuedTargetStatus = null;
        this.setDeskState(rt, next);
      } else if (rt.state === 'approval_approved' && rt.stateElapsedMs >= 750) {
        const next = rt.queuedTargetStatus === 'working' ? 'working' : 'idle';
        rt.queuedTargetStatus = null;
        this.setDeskState(rt, next);
      } else if (rt.state === 'approval_rejected' && rt.stateElapsedMs >= 1000) {
        rt.queuedTargetStatus = null;
        this.setDeskState(rt, 'idle');
      } else if (rt.state === 'task_completed' && rt.stateElapsedMs >= 1100) {
        rt.queuedTargetStatus = null;
        this.setDeskState(rt, 'idle');
      } else if (rt.state === 'handoff_pass' && rt.stateElapsedMs >= 700) {
        const desk = layout.desks.find((d) => d.agent.id === rt.agentId);
        rt.handoffTargetId = null;
        if (desk) {
          this.walkAgentToTile(rt.agentId, desk.standTile, 'handoff_walk_back', 'idle', layout);
        } else {
          this.setDeskState(rt, 'idle');
        }
      }

      // Continuous idle -> sleeping after 60s
      if (rt.state === 'idle') {
        rt.idleElapsedMs += idleDt;
        if (rt.idleElapsedMs >= IDLE_SLEEP_THRESHOLD_MS) {
          rt.state = 'sleeping';
          rt.stateElapsedMs = 0;
        }
      }

      // Advance active walk
      if (rt.walk) {
        if (rt.state === 'walking_in') {
          rt.fadeAlpha = Math.min(1, rt.fadeAlpha + dt / 380);
        } else if (rt.state === 'walking_out' && rt.walk.segmentIndex >= rt.walk.path.length - 1) {
          rt.fadeAlpha = Math.max(0.15, 1 - rt.walk.segmentProgress * 0.85);
        }

        const stepDist = (WALK_SPEED_TILES_PER_SEC * dt) / 1000;
        let remaining = stepDist;
        while (remaining > 0 && rt.walk) {
          const nextTile = rt.walk.path[rt.walk.segmentIndex];
          if (!nextTile) {
            this.finishWalk(rt, layout);
            break;
          }
          const needed = 1 - rt.walk.segmentProgress;
          if (remaining < needed) {
            rt.walk.segmentProgress += remaining;
            remaining = 0;
          } else {
            remaining -= needed;
            rt.walk.currentTile = nextTile;
            rt.walk.segmentIndex++;
            rt.walk.segmentProgress = 0;
            const upcoming = rt.walk.path[rt.walk.segmentIndex];
            if (!upcoming) {
              this.finishWalk(rt, layout);
              break;
            }
            const facing = getWalkFacing(rt.walk.currentTile, upcoming);
            rt.walk.facing = facing.facing;
            rt.walk.flipX = facing.flipX;
          }
        }
      // Advance smooth visual glide across named office Areas
      const desk = layout.desks.find((d) => d.agent.id === rt.agentId);
      if (desk) {
        const target = this.resolveTargetAreaPoint(rt, desk, layout);
        if (!rt.walk) {
          if (!rt.visualPos) {
            rt.visualPos = { x: target.pos.x, y: target.pos.y };
          } else {
            const dx = target.pos.x - rt.visualPos.x;
            const dy = target.pos.y - rt.visualPos.y;
            if (Math.abs(dx) < 0.7 && Math.abs(dy) < 0.7) {
              rt.visualPos = { x: target.pos.x, y: target.pos.y };
            } else {
              const t = 1 - Math.exp(-dt / 120);
              rt.visualPos = {
                x: rt.visualPos.x + dx * t,
                y: rt.visualPos.y + dy * t,
              };
            }
          }
        }
      }
      }
    }

    // Wake queued walkers whenever active walker slots open (< 4)
    if (this.countActiveWalkers() < MAX_CONCURRENT_WALKERS) {
      for (const rt of this.runtimes.values()) {
        if (this.countActiveWalkers() >= MAX_CONCURRENT_WALKERS) break;
        if (rt.pendingWalk && rt.walk === null) {
          const pw = rt.pendingWalk;
          rt.pendingWalk = null;
          this.walkAgentToTile(rt.agentId, pw.goalTile, pw.kind, pw.onArriveState, layout);
        }
      }
    }
  }

  private finishWalk(rt: AgentAnimRuntime, layout: OfficeLayout): void {
    const arriveState = rt.walk?.onArriveState ?? 'idle';
    rt.walk = null;
    rt.state = arriveState;
    rt.stateElapsedMs = 0;
    rt.fadeAlpha = arriveState === 'offline' ? 0 : 1;

    if (arriveState === 'handoff_pass' && rt.handoffTargetId) {
      const fromDesk = layout.desks.find((d) => d.agent.id === rt.agentId);
      const toDesk = layout.desks.find((d) => d.agent.id === rt.handoffTargetId);
      if (toDesk) {
        const startPt = fromDesk
          ? gridToIso(toDesk.handoffTile.u, toDesk.handoffTile.v, layout.originX, layout.originY)
          : { x: toDesk.deskPos.x + 12, y: toDesk.deskPos.y };
        this.spawnEffect({
          kind: 'doc_pass',
          from: { x: startPt.x - 6, y: startPt.y - 12 },
          to: { x: toDesk.deskPos.x + 24, y: toDesk.deskPos.y + 4 },
          durationMs: 650,
          agentId: rt.agentId,
        });
      }
    }

    if (
      rt.queuedTargetStatus &&
      (arriveState === 'idle' || arriveState === 'walking_in')
    ) {
      const target = rt.queuedTargetStatus;
      rt.queuedTargetStatus = null;
      if (target === 'thinking' || target === 'working') {
        rt.state = target;
      }
    }
    if (rt.state === 'meeting_seated' && rt.meetingSeatIndex !== null && layout.meetingRoom.seats[rt.meetingSeatIndex]) {
      rt.visualPos = { ...layout.meetingRoom.seats[rt.meetingSeatIndex].agentPos };
    }
  }

  private resolveTargetAreaPoint(
    rt: AgentAnimRuntime,
    desk: DeskLayout,
    layout: OfficeLayout,
  ): {
    area: OfficeAreaKind;
    isAtDesk: boolean;
    pos: IsoPoint;
    nameplateAnchor: IsoPoint;
    quotaBarAnchor: IsoPoint;
    iconAnchor: IsoPoint;
    depth: number;
  } {
    const deskIdx = Math.max(0, layout.desks.findIndex((d) => d.agent.id === desk.agent.id));
    if (rt.state === 'awaiting_approval') {
      const slot = layout.approvalCorner.slots[deskIdx % layout.approvalCorner.slots.length];
      if (slot) {
        return {
          area: 'approval_corner',
          isAtDesk: false,
          pos: slot.agentPos,
          nameplateAnchor: slot.nameplateAnchor,
          quotaBarAnchor: { x: slot.iconPos.x + 1, y: slot.iconPos.y - 3 },
          iconAnchor: slot.iconPos,
          depth: slot.depth,
        };
      }
    }
    if (rt.state === 'idle' || rt.state === 'sleeping') {
      const slot = layout.lounge.slots[deskIdx % layout.lounge.slots.length];
      if (slot) {
        return {
          area: 'lounge',
          isAtDesk: false,
          pos: slot.agentPos,
          nameplateAnchor: slot.nameplateAnchor,
          quotaBarAnchor: { x: slot.iconPos.x + 1, y: slot.iconPos.y - 3 },
          iconAnchor: slot.iconPos,
          depth: slot.depth,
        };
      }
    }
    return {
      area: 'work_desk',
      isAtDesk: true,
      pos: desk.agentPos,
      nameplateAnchor: desk.nameplateAnchor,
      quotaBarAnchor: desk.quotaBarAnchor,
      iconAnchor: desk.iconPos,
      depth: desk.depth,
    };
  }

  isDoorOpen(layout: OfficeLayout): boolean {
    for (const rt of this.runtimes.values()) {
      if (!rt.walk) continue;
      const dist =
        Math.abs(rt.walk.currentTile.u - layout.door.entryTile.u) +
        Math.abs(rt.walk.currentTile.v - layout.door.entryTile.v);
      if (dist <= 2) return true;
    }
    return false;
  }

  getAgentRenderInfo(desk: DeskLayout, layout: OfficeLayout, animFrame: 0 | 1): AgentRenderInfo {
    const rt = this.runtimes.get(desk.agent.id);
    if (!rt) {
      const offline = desk.agent.status === 'offline';
      const loungeSlot = layout.lounge.slots[Math.max(0, layout.desks.indexOf(desk)) % layout.lounge.slots.length];
      const idlePos = loungeSlot ? loungeSlot.agentPos : desk.agentPos;
      return {
        agentId: desk.agent.id,
        area: offline ? 'offline' : 'lounge',
        visible: !offline,
        isAtDesk: false,
        isWalking: false,
        isInMeeting: false,
        pos: idlePos,
        nameplateAnchor: loungeSlot ? loungeSlot.nameplateAnchor : desk.nameplateAnchor,
        quotaBarAnchor: loungeSlot ? { x: loungeSlot.iconPos.x + 1, y: loungeSlot.iconPos.y - 3 } : desk.quotaBarAnchor,
        iconAnchor: loungeSlot ? loungeSlot.iconPos : desk.iconPos,
        depth: loungeSlot ? loungeSlot.depth : desk.depth,
        pose: 'idle',
        flipX: false,
        alpha: offline ? 0 : 1,
        state: offline ? 'offline' : 'idle',
        quotaRatio: 1,
        monitorMode: offline ? 'off' : 'normal',
        hitBox: offline ? desk.hitBox : { x: idlePos.x, y: idlePos.y, w: 24, h: 36 },
      };
    }

    if (rt.state === 'offline') {
      return {
        agentId: desk.agent.id,
        area: 'offline',
        visible: false,
        isAtDesk: false,
        isWalking: false,
        isInMeeting: false,
        pos: desk.agentPos,
        nameplateAnchor: desk.nameplateAnchor,
        quotaBarAnchor: desk.quotaBarAnchor,
        iconAnchor: desk.iconPos,
        depth: desk.depth,
        pose: 'idle',
        flipX: false,
        alpha: 0,
        state: 'offline',
        quotaRatio: rt.quotaRatio,
        monitorMode: 'off',
        hitBox: desk.hitBox,
      };
    }

    // Walking state
    if (rt.walk) {
      const curr = rt.walk.currentTile;
      const next = rt.walk.path[rt.walk.segmentIndex] || curr;
      const t = rt.walk.segmentProgress;
      const u = curr.u + (next.u - curr.u) * t;
      const v = curr.v + (next.v - curr.v) * t;
      const isoPt = gridToIso(u, v, layout.originX, layout.originY);
      const pos = { x: isoPt.x - 12, y: isoPt.y - 22 };
      rt.visualPos = pos;
      return {
        agentId: desk.agent.id,
        area: 'corridor',
        visible: true,
        isAtDesk: false,
        isWalking: true,
        isInMeeting: false,
        pos,
        nameplateAnchor: { x: pos.x + 12, y: pos.y + 39 },
        quotaBarAnchor: { x: pos.x + 12, y: pos.y - 17 },
        iconAnchor: { x: pos.x + 3, y: pos.y - 14 },
        depth: u + v + 1.1,
        pose: rt.walk.facing === 'back' ? 'walk_back' : 'walk_front',
        flipX: rt.walk.flipX,
        alpha: rt.fadeAlpha,
        state: rt.state,
        quotaRatio: rt.quotaRatio,
        monitorMode: 'normal',
        hitBox: { x: pos.x, y: pos.y, w: 24, h: 36 },
      };
    }

    // Handoff pass standing next to target desk
    if (rt.state === 'handoff_pass' && rt.handoffTargetId) {
      const targetDesk = layout.desks.find((d) => d.agent.id === rt.handoffTargetId);
      const tile = targetDesk?.handoffTile ?? desk.standTile;
      const isoPt = gridToIso(tile.u, tile.v, layout.originX, layout.originY);
      const pos = { x: isoPt.x - 12, y: isoPt.y - 22 };
      return {
        agentId: desk.agent.id,
        area: 'corridor',
        visible: true,
        isAtDesk: false,
        isWalking: false,
        isInMeeting: false,
        pos,
        nameplateAnchor: { x: pos.x + 12, y: pos.y + 39 },
        quotaBarAnchor: { x: pos.x + 12, y: pos.y - 17 },
        iconAnchor: { x: pos.x + 3, y: pos.y - 14 },
        depth: tile.u + tile.v + 1.1,
        pose: 'idle',
        flipX: true,
        alpha: 1,
        state: 'handoff_pass',
        quotaRatio: rt.quotaRatio,
        monitorMode: 'normal',
        hitBox: { x: pos.x, y: pos.y, w: 24, h: 36 },
      };
    }

    // Seated inside glass meeting room
    if (rt.state === 'meeting_seated' && rt.meetingSeatIndex !== null) {
      const seat = layout.meetingRoom.seats[rt.meetingSeatIndex];
      if (seat) {
        return {
          agentId: desk.agent.id,
          area: 'meeting_room',
          visible: true,
          isAtDesk: false,
          isWalking: false,
          isInMeeting: true,
          pos: seat.agentPos,
          nameplateAnchor: { x: seat.agentPos.x + 12, y: seat.agentPos.y + 39 },
          quotaBarAnchor: { x: seat.agentPos.x + 12, y: seat.agentPos.y - 17 },
          iconAnchor: seat.iconPos,
          depth: seat.depth + 0.1,
          pose: this.getCurrentSpeakerId() === desk.agent.id && animFrame === 1 ? 'look_up' : 'idle',
          flipX: rt.meetingSeatIndex >= 2,
          alpha: 1,
          state: 'meeting_seated',
          quotaRatio: rt.quotaRatio,
          monitorMode: 'normal',
          hitBox: { x: seat.agentPos.x, y: seat.agentPos.y, w: 24, h: 36 },
        };
      }
    }

    // Named office Area positioning (State-as-Location: Work Desk / Approval Corner / Lounge)
    const poseMap: Record<AnimStateKind, CharacterPose> = {
      idle: 'idle',
      sleeping: 'sleep',
      task_assigned: 'look_up',
      thinking: 'think',
      working: 'work',
      awaiting_approval: 'raise_hand',
      approval_approved: 'stretch',
      approval_rejected: 'droop',
      task_completed: 'stretch',
      error: 'scratch',
      walking_in: 'idle',
      walking_out: 'idle',
      offline: 'idle',
      handoff_walk_to: 'idle',
      handoff_pass: 'idle',
      handoff_walk_back: 'idle',
      meeting_walk_in: 'idle',
      meeting_seated: 'idle',
      meeting_walk_out: 'idle',
    };

    const target = this.resolveTargetAreaPoint(rt, desk, layout);
    const visual = rt.visualPos ?? target.pos;
    const drawPos = { x: Math.round(visual.x), y: Math.round(visual.y) };
    const isGliding = Math.abs(visual.x - target.pos.x) > 1.5 || Math.abs(visual.y - target.pos.y) > 1.5;

    const monitorMode: AgentRenderInfo['monitorMode'] =
      rt.monitorFlashRedMs > 0
        ? 'error_flash'
        : rt.state === 'working' && target.isAtDesk
          ? 'working'
          : target.isAtDesk
            ? 'normal'
            : 'off';

    return {
      agentId: desk.agent.id,
      area: target.area,
      visible: true,
      isAtDesk: target.isAtDesk && !isGliding,
      isWalking: false,
      isInMeeting: false,
      pos: drawPos,
      nameplateAnchor: target.isAtDesk && !isGliding
        ? target.nameplateAnchor
        : { x: drawPos.x + 12, y: drawPos.y + 39 },
      quotaBarAnchor: target.isAtDesk && !isGliding
        ? target.quotaBarAnchor
        : { x: drawPos.x + 12, y: drawPos.y - 17 },
      iconAnchor: target.isAtDesk && !isGliding
        ? target.iconAnchor
        : { x: drawPos.x + 3, y: drawPos.y - 14 },
      depth: target.depth,
      pose: poseMap[rt.state],
      flipX: false,
      alpha: rt.fadeAlpha,
      state: rt.state,
      quotaRatio: rt.quotaRatio,
      monitorMode,
      hitBox: target.isAtDesk && !isGliding ? desk.hitBox : { x: drawPos.x, y: drawPos.y, w: 24, h: 36 },
    };
  }

  private resolveUserTargets(
    content: string,
    agents: AgentPublic[],
    departments: Department[],
  ): AgentPublic[] {
    const online = agents.filter((a) => a.status !== 'offline');
    if (online.length === 0) return [];

    const matched = new Map<string, AgentPublic>();
    for (const ag of online) {
      if (content.includes(`@${ag.name}`)) matched.set(ag.id, ag);
    }
    for (const d of departments) {
      if (content.includes(`@${d.name}`)) {
        const first = online.find((a) => a.department_id === d.id);
        if (first) matched.set(first.id, first);
      }
    }
    if (matched.size > 0) return Array.from(matched.values());
    return [online[0]];
  }

  pruneExpiredEffects(nowMs = Date.now()): void {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      if (fx.elapsedMs >= fx.durationMs || nowMs - fx.createdAtMs >= fx.durationMs) {
        this.effects.splice(i, 1);
      }
    }
  }

  private spawnEffect(effect: Omit<FlyingEffect, 'id' | 'elapsedMs' | 'createdAtMs'>): void {
    if (this.suppressEffects) return;
    const nowMs = Date.now();
    this.pruneExpiredEffects(nowMs);
    if (this.effects.length >= MAX_FLOATING_EFFECTS) {
      this.effects.shift();
    }
    this.effects.push({
      ...effect,
      id: `fx-${++this.effectSeq}`,
      elapsedMs: 0,
      createdAtMs: nowMs,
    });
  }
}
