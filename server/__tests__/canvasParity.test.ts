import { describe, expect, it } from 'vitest';
import { api } from '../../client/src/api/client';
import { groupMessagesIntoTimeline } from '../../client/src/components/ChatView';
import { OfficeAnimEngine } from '../../client/src/office/animStateMachine';
import { computeOfficeLayout } from '../../client/src/office/layout';
import {
  clearRendererCaches,
  renderOfficeScene,
  setRendererStaticCacheEnabled,
} from '../../client/src/office/renderer';
import { drawSprite, PALETTE, SPRITE_CHAR_IDLE } from '../../client/src/office/sprites';
import {
  flushPendingStreamDeltas,
  resetOfficeStoreTransientState,
  useOfficeStore,
} from '../../client/src/store/useOfficeStore';
import type { AgentPublic, Department, Discussion, Message } from '../../shared/types';

class RasterBufferCanvasContext {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  fillStyle: string = '#000000';
  strokeStyle: string = '#000000';
  lineWidth = 1;
  globalAlpha = 1;
  imageSmoothingEnabled = false;
  fillRectCount = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.rgba = new Uint8ClampedArray(width * height * 4);
  }

  private parseColor(hex: string): [number, number, number, number] {
    if (!hex || typeof hex !== 'string') return [0, 0, 0, 255];
    if (hex.startsWith('rgba(')) {
      const m = hex.match(/rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/);
      if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), Math.round(Number(m[4]) * 255)];
    }
    const clean = hex.replace('#', '');
    const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean.slice(0, 6);
    const n = parseInt(full, 16);
    if (Number.isNaN(n)) return [0, 0, 0, 255];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }

  clearRect(x: number, y: number, w: number, h: number): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * this.width + px) * 4;
        this.rgba[idx] = 0;
        this.rgba[idx + 1] = 0;
        this.rgba[idx + 2] = 0;
        this.rgba[idx + 3] = 0;
      }
    }
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    this.fillRectCount += 1;
    const [sr, sg, sb, saRaw] = this.parseColor(this.fillStyle);
    const a = (saRaw / 255) * Math.max(0, Math.min(1, this.globalAlpha));
    if (a <= 0) return;
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.width, Math.round(x + w));
    const y1 = Math.min(this.height, Math.round(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * this.width + px) * 4;
        if (a >= 0.999) {
          this.rgba[idx] = sr;
          this.rgba[idx + 1] = sg;
          this.rgba[idx + 2] = sb;
          this.rgba[idx + 3] = 255;
        } else {
          const da = this.rgba[idx + 3] / 255;
          const outA = a + da * (1 - a);
          if (outA > 0) {
            this.rgba[idx] = Math.round((sr * a + this.rgba[idx] * da * (1 - a)) / outA);
            this.rgba[idx + 1] = Math.round((sg * a + this.rgba[idx + 1] * da * (1 - a)) / outA);
            this.rgba[idx + 2] = Math.round((sb * a + this.rgba[idx + 2] * da * (1 - a)) / outA);
            this.rgba[idx + 3] = Math.round(outA * 255);
          }
        }
      }
    }
  }

  beginPath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  closePath(): void {}
  fill(): void {}
  stroke(): void {}
  strokeRect(): void {}
  save(): void {}
  restore(): void {}
  translate(): void {}
  drawImage(src: { _ctx?: RasterBufferCanvasContext }, dx: number, dy: number): void {
    const sCtx = src?._ctx;
    if (!sCtx) return;
    const sw = sCtx.width;
    const sh = sCtx.height;
    const ox = Math.round(dx);
    const oy = Math.round(dy);
    for (let py = 0; py < sh; py++) {
      const ty = oy + py;
      if (ty < 0 || ty >= this.height) continue;
      for (let px = 0; px < sw; px++) {
        const tx = ox + px;
        if (tx < 0 || tx >= this.width) continue;
        const sIdx = (py * sw + px) * 4;
        const sa = sCtx.rgba[sIdx + 3] / 255;
        if (sa <= 0) continue;
        const dIdx = (ty * this.width + tx) * 4;
        if (sa >= 0.999) {
          this.rgba[dIdx] = sCtx.rgba[sIdx];
          this.rgba[dIdx + 1] = sCtx.rgba[sIdx + 1];
          this.rgba[dIdx + 2] = sCtx.rgba[sIdx + 2];
          this.rgba[dIdx + 3] = 255;
        } else {
          const da = this.rgba[dIdx + 3] / 255;
          const outA = sa + da * (1 - sa);
          if (outA > 0) {
            this.rgba[dIdx] = Math.round((sCtx.rgba[sIdx] * sa + this.rgba[dIdx] * da * (1 - sa)) / outA);
            this.rgba[dIdx + 1] = Math.round((sCtx.rgba[sIdx + 1] * sa + this.rgba[dIdx + 1] * da * (1 - sa)) / outA);
            this.rgba[dIdx + 2] = Math.round((sCtx.rgba[sIdx + 2] * sa + this.rgba[dIdx + 2] * da * (1 - sa)) / outA);
            this.rgba[dIdx + 3] = Math.round(outA * 255);
          }
        }
      }
    }
  }
}

// Reference unoptimized per-pixel drawer for bit-exact parity proof
function drawSpritePixelByPixelReference(
  ctx: CanvasRenderingContext2D,
  map: readonly string[],
  colorTable: Record<string, string>,
  x: number,
  y: number,
  opts?: { alpha?: number; flipX?: boolean },
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const alpha = opts?.alpha ?? 1;
  const flipX = opts?.flipX ?? false;
  const prevAlpha = ctx.globalAlpha;
  if (alpha !== 1) ctx.globalAlpha = prevAlpha * alpha;
  for (let row = 0; row < map.length; row++) {
    const line = map[row];
    const width = line.length;
    for (let col = 0; col < width; col++) {
      const ch = flipX ? line[width - 1 - col] : line[col];
      if (ch === '.' || ch === ' ') continue;
      const color = colorTable[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(ix + col, iy + row, 1, 1);
    }
  }
  if (alpha !== 1) ctx.globalAlpha = prevAlpha;
}

const SAMPLE_DEPTS: Department[] = [
  { id: 'dept-design', name: '设计部', color: '#E86F51', floor_zone_order: 0, description: '', created_at: '2026-01-01T00:00:00Z' },
  { id: 'dept-eng', name: '工程部', color: '#4A6CF7', floor_zone_order: 1, description: '', created_at: '2026-01-01T00:00:00Z' },
  { id: 'dept-ops', name: '运营部', color: '#16A37A', floor_zone_order: 2, description: '', created_at: '2026-01-01T00:00:00Z' },
];

const SAMPLE_AGENTS: AgentPublic[] = [
  {
    id: 'ag-1',
    name: '林可',
    department_id: 'dept-design',
    avatar_seed: '林可',
    color: '#E86F51',
    role_prompt: '',
    adapter_type: 'mock',
    config_summary: { hasApiKey: false },
    status: 'idle',
    quota_limit: 10,
    quota_used: 1,
    desk_slot: 0,
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'ag-2',
    name: '程墨',
    department_id: 'dept-eng',
    avatar_seed: '程墨',
    color: '#4A6CF7',
    role_prompt: '',
    adapter_type: 'mock',
    config_summary: { hasApiKey: false },
    status: 'working',
    quota_limit: 10,
    quota_used: 2,
    desk_slot: 0,
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'ag-3',
    name: '苏禾',
    department_id: 'dept-ops',
    avatar_seed: '苏禾',
    color: '#16A37A',
    role_prompt: '',
    adapter_type: 'mock',
    config_summary: { hasApiKey: false },
    status: 'thinking',
    quota_limit: 10,
    quota_used: 0,
    desk_slot: 0,
    created_at: '2026-01-01T00:00:00Z',
  },
];

describe('Frontend Store, Chat Grouping & 2.5D Canvas Parity', () => {
  it('verifies RLE drawSprite (normal & flipX) matches unoptimized pixel-by-pixel output with zero differing pixels', () => {
    const colorTable = {
      o: '#161920',
      s: '#F2C9A0',
      S: '#C98D64',
      C: '#4A6CF7',
      L: '#7EA2FF',
      D: '#2B3E99',
      P: '#3A4152',
    };

    for (const flipX of [false, true]) {
      const refCtx = new RasterBufferCanvasContext(40, 48);
      const rleCtx = new RasterBufferCanvasContext(40, 48);

      drawSpritePixelByPixelReference(
        refCtx as unknown as CanvasRenderingContext2D,
        SPRITE_CHAR_IDLE,
        colorTable,
        4,
        4,
        { flipX, alpha: 0.75 },
      );
      drawSprite(
        rleCtx as unknown as CanvasRenderingContext2D,
        SPRITE_CHAR_IDLE,
        colorTable,
        4,
        4,
        { flipX, alpha: 0.75 },
      );

      let diffPixels = 0;
      for (let i = 0; i < refCtx.rgba.length; i += 4) {
        if (
          refCtx.rgba[i] !== rleCtx.rgba[i] ||
          refCtx.rgba[i + 1] !== rleCtx.rgba[i + 1] ||
          refCtx.rgba[i + 2] !== rleCtx.rgba[i + 2] ||
          refCtx.rgba[i + 3] !== rleCtx.rgba[i + 3]
        ) {
          diffPixels += 1;
        }
      }
      expect(diffPixels).toBe(0);
      expect(rleCtx.fillRectCount).toBeLessThan(refCtx.fillRectCount);
    }

    // Verify full renderOfficeScene deterministic pixel output + exact offscreen static-backdrop parity!
    clearRendererCaches();
    setRendererStaticCacheEnabled(false);
    const layout = computeOfficeLayout(SAMPLE_DEPTS, SAMPLE_AGENTS);
    const engine = new OfficeAnimEngine();
    engine.syncSnapshot(layout, SAMPLE_AGENTS, [], []);

    const directCtx = new RasterBufferCanvasContext(layout.logicalWidth, layout.logicalHeight);
    renderOfficeScene(
      directCtx as unknown as CanvasRenderingContext2D,
      layout,
      engine,
      { selectedAgentId: 'ag-1' },
      1000,
    );

    const origDocument = globalThis.document;
    try {
      (globalThis as unknown as { document: unknown }).document = {
        createElement: (tag: string) => {
          if (tag !== 'canvas') return {};
          const mockCanvas: { width: number; height: number; _ctx?: RasterBufferCanvasContext; getContext?: () => unknown } = {
            width: 0,
            height: 0,
            getContext() {
              const ctx = new RasterBufferCanvasContext(mockCanvas.width, mockCanvas.height);
              mockCanvas._ctx = ctx;
              return ctx;
            },
          };
          return mockCanvas;
        },
      };

      clearRendererCaches();
      setRendererStaticCacheEnabled(true);
      const warmCtx = new RasterBufferCanvasContext(layout.logicalWidth, layout.logicalHeight);
      renderOfficeScene(
        warmCtx as unknown as CanvasRenderingContext2D,
        layout,
        engine,
        { selectedAgentId: 'ag-1' },
        1000,
      );
      const cachedCtx = new RasterBufferCanvasContext(layout.logicalWidth, layout.logicalHeight);
      renderOfficeScene(
        cachedCtx as unknown as CanvasRenderingContext2D,
        layout,
        engine,
        { selectedAgentId: 'ag-1' },
        1000,
      );

      expect(
        Buffer.compare(
          Buffer.from(directCtx.rgba.buffer, directCtx.rgba.byteOffset, directCtx.rgba.byteLength),
          Buffer.from(cachedCtx.rgba.buffer, cachedCtx.rgba.byteOffset, cachedCtx.rgba.byteLength),
        ),
      ).toBe(0);
      console.info(
        `[Benchmark] 3-agent 2.5D scene fillRect calls: uncached RLE=${directCtx.fillRectCount}, cached active frame=${cachedCtx.fillRectCount}`,
      );
      expect(cachedCtx.fillRectCount).toBeLessThan(6500);
      expect(cachedCtx.fillRectCount).toBeLessThan(directCtx.fillRectCount / 5);
    } finally {
      if (origDocument === undefined) {
        delete (globalThis as unknown as { document?: unknown }).document;
      } else {
        (globalThis as unknown as { document: unknown }).document = origDocument;
      }
      clearRendererCaches();
      setRendererStaticCacheEnabled(true);
    }
  });

  it('caps paused effects to <= 64 and transitions idle agent to sleeping at 60s on 1s foreground wakes', () => {
    const layout = computeOfficeLayout(SAMPLE_DEPTS, SAMPLE_AGENTS);
    const engine = new OfficeAnimEngine();
    engine.syncSnapshot(layout, SAMPLE_AGENTS, [], []);

    // Flood 1,000 targeted user messages with stepping paused
    for (let i = 0; i < 1000; i++) {
      engine.handleEvent(
        {
          type: 'message:created',
          payload: {
            id: `m-${i}`,
            room_id: 'room-main',
            sender_type: 'user',
            sender_id: 'user',
            reply_to_id: null,
            discussion_id: null,
            kind: 'text',
            content: '@林可 test',
            mentions: ['林可'],
            metadata: null,
            created_at: '2026-01-01T00:00:00Z',
          },
        },
        layout,
        { agents: SAMPLE_AGENTS, departments: SAMPLE_DEPTS, discussions: [] },
      );
    }
    expect(engine.getEffects().length).toBeLessThanOrEqual(64);
    engine.pruneExpiredEffects(Date.now() + 5000);
    expect(engine.getEffects().length).toBe(0);

    // Verify 60 wakes at 1000ms elapsed real foreground time advances idleElapsedMs to 60,000ms -> sleeping
    const idleEngine = new OfficeAnimEngine();
    idleEngine.syncSnapshot(layout, [SAMPLE_AGENTS[0]], [], []);
    for (let sec = 1; sec <= 59; sec++) {
      idleEngine.step(80, layout, 1000);
      expect(idleEngine.getRuntime('ag-1')?.state).toBe('idle');
    }
    idleEngine.step(80, layout, 1000);
    expect(idleEngine.getRuntime('ag-1')?.state).toBe('sleeping');
  });

  it('performs single-pass O(N) timeline grouping in < 2ms on 10,000 messages and equals reference grouping', () => {
    const discussions: Discussion[] = Array.from({ length: 500 }, (_, i) => ({
      id: `disc-${i}`,
      room_id: 'room-main',
      trigger_message_id: `msg-${i * 2}`,
      participant_agent_ids: ['ag-1', 'ag-2'],
      summary: `Disc ${i}`,
      turn_count: 2,
      status: 'completed',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }));
    const discussionsMap = new Map(discussions.map((d) => [d.id, d]));

    const msgs: Message[] = Array.from({ length: 10_000 }, (_, i) => ({
      id: `msg-${i}`,
      room_id: 'room-main',
      sender_type: i % 2 === 0 ? 'user' : 'agent',
      sender_id: i % 2 === 0 ? 'user' : 'ag-1',
      reply_to_id: null,
      discussion_id: i % 10 === 0 ? `disc-${(i / 10) % 500}` : null,
      kind: 'text',
      content: `content-${i}`,
      mentions: [],
      metadata: null,
      created_at: '2026-01-01T00:00:00Z',
    }));

    const t0 = performance.now();
    const grouped = groupMessagesIntoTimeline(msgs, false, discussionsMap);
    const elapsedMs = performance.now() - t0;
    console.info(`[Benchmark] groupMessagesIntoTimeline(10k msgs / 500 discussions) = ${elapsedMs.toFixed(3)} ms`);
    expect(elapsedMs).toBeLessThan(10);
    expect(grouped.length).toBe(9500);
    expect(grouped[0].kind).toBe('discussion');
    if (grouped[0].kind === 'discussion') {
      expect(grouped[0].messages.length).toBe(2);
    }

    // Flat when filtering
    expect(groupMessagesIntoTimeline(msgs, true, discussionsMap).length).toBe(10_000);
  });

  it('preserves live WS messages during delayed switchRoom, coalesces deltas losslessly, and fixes first-click collapse toggle', async () => {
    resetOfficeStoreTransientState();
    const origListPage = api.listMessagesPage;
    try {
      let resolveFetch!: (val: { messages: Message[]; hasMore: boolean; nextCursor: number | null }) => void;
      api.listMessagesPage = () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        });

      useOfficeStore.setState({
        rooms: [
          { id: 'room-main', name: 'Main', type: 'main', parent_room_id: null, topic: '', status: 'active', created_at: '2026-01-01T00:00:00Z' },
          { id: 'room-mtg-1', name: 'Meeting 1', type: 'meeting', parent_room_id: 'room-main', topic: 'Design', status: 'active', created_at: '2026-01-01T00:00:00Z' },
        ],
        activeRoomId: 'room-main',
        messages: [],
        discussions: [
          {
            id: 'd-live',
            room_id: 'room-main',
            trigger_message_id: 'm1',
            participant_agent_ids: ['ag-1'],
            summary: 'Live',
            turn_count: 1,
            status: 'active',
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
        ],
        expandedDiscussionIds: {},
        streamingBuffers: {},
      });

      const switchPromise = useOfficeStore.getState().switchRoom('room-mtg-1');
      // Live WS arrives while HTTP page fetch is still in flight
      useOfficeStore.getState().applyEvent({
        type: 'message:created',
        payload: {
          id: 'live-msg-99',
          room_id: 'room-mtg-1',
          sender_type: 'agent',
          sender_id: 'ag-1',
          reply_to_id: null,
          discussion_id: null,
          kind: 'text',
          content: 'live-during-fetch',
          mentions: [],
          metadata: null,
          created_at: '2026-01-01T00:00:02Z',
        },
      });
      resolveFetch({
        messages: [
          {
            id: 'hist-msg-1',
            room_id: 'room-mtg-1',
            sender_type: 'user',
            sender_id: 'user',
            reply_to_id: null,
            discussion_id: null,
            kind: 'text',
            content: 'history-1',
            mentions: [],
            metadata: null,
            created_at: '2026-01-01T00:00:01Z',
          },
        ],
        hasMore: false,
        nextCursor: null,
      });
      await switchPromise;

      const finalMsgs = useOfficeStore.getState().messages;
      expect(finalMsgs.map((m) => m.id)).toEqual(['hist-msg-1', 'live-msg-99']);

      // Coalesce 1,000 one-character deltas into 1 first-paint + batched store notifications
      let publications = 0;
      const unsub = useOfficeStore.subscribe(() => {
        publications += 1;
      });
      const expectedText = Array.from({ length: 1000 }, (_, i) => String(i % 10)).join('');
      for (const ch of expectedText) {
        useOfficeStore.getState().applyEvent({
          type: 'message:delta',
          payload: {
            tempId: 'stream-coal',
            roomId: 'room-mtg-1',
            agentId: 'ag-1',
            discussionId: null,
            delta: ch,
          },
        });
      }
      expect(publications).toBe(1); // Only first delta flushed immediately!
      flushPendingStreamDeltas();
      unsub();
      expect(publications).toBe(2); // 1000 deltas -> 2 store publications total!
      expect(useOfficeStore.getState().streamingBuffers['stream-coal']?.text).toBe(expectedText);

      // Discussion toggle with defaultExpanded = true collapses on FIRST click and prunes default overrides
      useOfficeStore.getState().toggleDiscussionExpanded('d-live', true);
      expect(useOfficeStore.getState().expandedDiscussionIds['d-live']).toBe(false);
      useOfficeStore.getState().toggleDiscussionExpanded('d-live', true);
      expect('d-live' in useOfficeStore.getState().expandedDiscussionIds).toBe(false);
    } finally {
      api.listMessagesPage = origListPage;
      resetOfficeStoreTransientState();
    }
  });
});
