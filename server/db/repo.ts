import type { DatabaseSync, StatementSync } from 'node:sqlite';
import crypto from 'node:crypto';
import type {
  AdapterType,
  AgentConfig,
  AgentPublic,
  AgentStatus,
  ApprovalCategory,
  ApprovalRequest,
  ApprovalStatus,
  CliSessionInfo,
  Department,
  Discussion,
  DiscussionStatus,
  MemoryCategory,
  MemoryItem,
  MemoryScope,
  Message,
  MessageKind,
  MessageMetadata,
  OfficeSettings,
  OfficeSnapshot,
  ProviderId,
  Room,
  RoomStatus,
  SenderType,
  CommissionDelivery,
  CommissionReviewAttempt,
  ImageReviewPin,
  AttachmentRef,
  TaskItem,
  TaskPriority,
  TaskStatus,
} from '../../shared/types.ts';
import { plainRow, plainRows } from './client.ts';
import { initSchemaAndSeed } from './schema.ts';
import { defaultBaseUrlForAdapter, inferProviderId, maskSecretKey, normalizeUrlOrigin, SecretsStore } from './secrets.ts';
import { DEFAULT_SETTINGS } from './settings.ts';

export interface AgentRow {
  id: string;
  name: string;
  department_id: string;
  avatar_seed: string;
  color: string;
  role_prompt: string;
  adapter_type: AdapterType;
  adapter_config_json: string;
  status: AgentStatus;
  quota_limit: number;
  quota_used: number;
  desk_slot: number;
  created_at: string;
}

export interface AgentInternal extends Omit<AgentRow, 'adapter_config_json'> {
  config: AgentConfig;
}

interface DiscussionRow {
  id: string;
  room_id: string;
  trigger_message_id: string;
  participant_agent_ids_json: string;
  summary: string;
  turn_count: number;
  status: DiscussionStatus;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  room_id: string;
  sender_type: SenderType;
  sender_id: string;
  reply_to_id: string | null;
  discussion_id: string | null;
  kind: MessageKind;
  content: string;
  mentions_json: string;
  metadata_json: string | null;
  created_at: string;
}

interface ApprovalRow {
  id: string;
  room_id: string;
  message_id: string;
  agent_id: string;
  action_name: string;
  category: ApprovalCategory;
  estimated_cost: number;
  title: string;
  summary: string;
  payload_json: string;
  status: ApprovalStatus;
  result_json: string | null;
  decided_at: string | null;
  created_at: string;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function maskApiKey(key?: string): string | undefined {
  return maskSecretKey(key);
}

export function stripApiKeyFromConfig(config?: AgentConfig): AgentConfig {
  if (!config) return {};
  const copy = { ...config };
  delete copy.apiKey;
  return copy;
}

export function toPublicAgent(row: AgentRow | AgentInternal, secrets?: SecretsStore): AgentPublic {
  const config: AgentConfig =
    'config' in row ? row.config : safeParseJson<AgentConfig>(row.adapter_config_json, {});
  const resolvedKey =
    secrets?.resolveAgentKey(row.id, row.adapter_type, config.baseUrl) ?? config.apiKey;
  return {
    id: row.id,
    name: row.name,
    department_id: row.department_id,
    avatar_seed: row.avatar_seed,
    color: row.color,
    role_prompt: row.role_prompt,
    adapter_type: row.adapter_type,
    config_summary: {
      baseUrl: config.baseUrl,
      model: config.model,
      apiMode: config.apiMode,
      reasoningEffort: config.reasoningEffort,
      cliPreset: config.cliPreset,
      cliCommand: config.cliCommand,
      cliArgs: config.cliArgs,
      cliExtraArgs: config.cliExtraArgs,
      cliInputMode: config.cliInputMode,
      cliPermissionMode: config.cliPermissionMode,
      cliTimeoutSec: config.cliTimeoutSec,
      cliIdleTimeoutSec: config.cliIdleTimeoutSec,
      workingDir: config.workingDir,
      cliSessionResume: config.cliSessionResume,
      cliEnvKeys: config.cliEnv
        ? Object.keys(config.cliEnv).filter((k) => Boolean(k.trim()))
        : undefined,
      hasApiKey: Boolean(resolvedKey && resolvedKey.trim()),
      apiKeyPreview: maskApiKey(resolvedKey),
      mcpEndpoint: config.mcpEndpoint,
      webhookUrl: config.webhookUrl,
    },
    status: row.status,
    quota_limit: row.quota_limit,
    quota_used: row.quota_used,
    desk_slot: row.desk_slot,
    created_at: row.created_at,
  };
}

function toInternalAgent(row: AgentRow, secrets?: SecretsStore): AgentInternal {
  const { adapter_config_json, ...rest } = row;
  const parsed = safeParseJson<AgentConfig>(adapter_config_json, {});
  const resolvedKey = secrets?.resolveAgentKey(row.id, row.adapter_type, parsed.baseUrl);
  return {
    ...rest,
    config: {
      ...parsed,
      ...(resolvedKey ? { apiKey: resolvedKey } : {}),
    },
  };
}

function toDiscussion(row: DiscussionRow): Discussion {
  return {
    id: row.id,
    room_id: row.room_id,
    trigger_message_id: row.trigger_message_id,
    participant_agent_ids: safeParseJson<string[]>(row.participant_agent_ids_json, []),
    summary: row.summary,
    turn_count: row.turn_count,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    room_id: row.room_id,
    sender_type: row.sender_type,
    sender_id: row.sender_id,
    reply_to_id: row.reply_to_id,
    discussion_id: row.discussion_id,
    kind: row.kind,
    content: row.content,
    mentions: safeParseJson<string[]>(row.mentions_json, []),
    metadata: row.metadata_json ? safeParseJson<MessageMetadata | null>(row.metadata_json, null) : null,
    created_at: row.created_at,
  };
}

function toApproval(row: ApprovalRow): ApprovalRequest {
  return {
    id: row.id,
    room_id: row.room_id,
    message_id: row.message_id,
    agent_id: row.agent_id,
    action_name: row.action_name,
    category: row.category,
    estimated_cost: row.estimated_cost,
    title: row.title,
    summary: row.summary,
    payload: safeParseJson<Record<string, unknown>>(row.payload_json, {}),
    status: row.status,
    result: row.result_json ? safeParseJson<Record<string, unknown> | null>(row.result_json, null) : null,
    decided_at: row.decided_at,
    created_at: row.created_at,
  };
}

export class OfficeRepo {
  private db: DatabaseSync;
  public readonly secrets: SecretsStore;
  private txDepth = 0;
  private stmtCache = new Map<string, StatementSync>();

  constructor(db: DatabaseSync, secrets?: SecretsStore) {
    this.db = db;
    this.secrets = secrets ?? new SecretsStore(':memory:');
  }

  private stmt(sql: string): StatementSync {
    let cached = this.stmtCache.get(sql);
    if (!cached) {
      cached = this.db.prepare(sql);
      this.stmtCache.set(sql, cached);
    }
    return cached;
  }

  getDb(): DatabaseSync {
    return this.db;
  }

  transaction<T>(fn: () => T): T {
    const isOuter = this.txDepth === 0;
    const spName = `sp_${this.txDepth}`;
    this.txDepth++;
    if (isOuter) {
      this.db.exec('BEGIN IMMEDIATE');
    } else {
      this.db.exec(`SAVEPOINT ${spName}`);
    }
    try {
      const result = fn();
      if (isOuter) {
        this.db.exec('COMMIT');
      } else {
        this.db.exec(`RELEASE SAVEPOINT ${spName}`);
      }
      return result;
    } catch (err) {
      try {
        if (isOuter) {
          this.db.exec('ROLLBACK');
        } else {
          this.db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
          this.db.exec(`RELEASE SAVEPOINT ${spName}`);
        }
      } catch {
        // ignore rollback error
      }
      throw err;
    } finally {
      this.txDepth--;
    }
  }

  rebindDatabase(newDb: DatabaseSync): void {
    this.stmtCache.clear();
    try {
      this.db.close();
    } catch {
      // ignore if already closed
    }
    this.txDepth = 0;
    this.db = newDb;
  }

  getSnapshot(): OfficeSnapshot {
    const mainPage = this.listMessagesPage({ roomId: 'room-main', limit: 150 });
    return {
      rooms: this.listRooms(),
      departments: this.listDepartments(),
      agents: this.listAgentsPublic(),
      discussions: this.listAllDiscussions(),
      messages: mainPage.messages,
      hasMoreMessages: mainPage.hasMore,
      approvals: this.listAllApprovals(),
      tasks: this.listTasks(),
      memories: this.listMemories(),
      settings: this.getSettings(),
    };
  }

  recoverStaleAgentStatuses(): number {
    const res = this.db
      .prepare("UPDATE agents SET status = 'idle' WHERE status IN ('thinking', 'working')")
      .run();
    this.transaction(() => {
      this.db.prepare(`UPDATE commission_review_attempts SET status='blocked',
        error='复核中断；请检查现场，只重试复核', finished_at=? WHERE status='running'`).run(new Date().toISOString());
      this.db.prepare(`UPDATE tasks SET active_run_id = NULL, relay_state = 'blocked',
        last_error = '复核中断；请检查现场，只重试复核' WHERE relay_state = 'running' AND active_run_id IS NOT NULL`).run();
      this.db.prepare(`UPDATE tasks SET active_run_id = NULL,
        status = CASE WHEN acceptance IS NOT NULL THEN 'todo' ELSE status END,
        last_error = CASE WHEN acceptance IS NOT NULL THEN '上次运行中断，未自动重试' ELSE last_error END
        WHERE active_run_id IS NOT NULL`).run();
    });
    return Number(res.changes ?? 0);
  }

  getSchemaVersion(): number {
    const row = plainRow<{ v: number | null }>(
      this.db.prepare('SELECT MAX(version) AS v FROM schema_version').get(),
    );
    return row?.v ?? 1;
  }

  getStats(): { agentCount: number; messageCount: number; pendingApprovals: number } {
    const a = plainRow<{ c: number }>(this.db.prepare('SELECT COUNT(*) AS c FROM agents').get());
    const m = plainRow<{ c: number }>(this.db.prepare('SELECT COUNT(*) AS c FROM messages').get());
    const p = plainRow<{ c: number }>(
      this.db.prepare("SELECT COUNT(*) AS c FROM approval_requests WHERE status = 'pending'").get(),
    );
    return {
      agentCount: a?.c ?? 0,
      messageCount: m?.c ?? 0,
      pendingApprovals: p?.c ?? 0,
    };
  }

  getSettings(): OfficeSettings {
    const rows = plainRows<{ key: string; value_json: string }>(
      this.db.prepare('SELECT key, value_json FROM settings').all(),
    );
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const r of rows) {
      try {
        merged[r.key] = JSON.parse(r.value_json);
      } catch {
        // ignore invalid row
      }
    }
    // Keep passwordEnabled strictly derived from the authoritative secrets store lock
    merged.passwordEnabled = Boolean(this.secrets.getPasswordHash()) || this.secrets.corrupted;
    return merged as unknown as OfficeSettings;
  }

  updateSettings(patch: Partial<OfficeSettings>): OfficeSettings {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      'INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
    );
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) {
        stmt.run(k, JSON.stringify(v), now);
      }
    }
    if (patch.roomName) {
      this.db.prepare("UPDATE rooms SET name = ? WHERE id = 'room-main'").run(patch.roomName);
    }
    return this.getSettings();
  }

  getMainRoom(): Room | undefined {
    return plainRow<Room>(this.db.prepare("SELECT * FROM rooms WHERE id = 'room-main'").get());
  }

  listAgentIdsForProvider(provider: ProviderId): string[] {
    const rows = plainRows<AgentRow>(this.db.prepare('SELECT * FROM agents').all());
    return rows
      .filter((r) => {
        const cfg = safeParseJson<AgentConfig>(r.adapter_config_json, {});
        return inferProviderId(r.adapter_type, cfg.baseUrl) === provider;
      })
      .map((r) => r.id);
  }

  removeDemoTeam(): string[] {
    const demoNames = ['林可', '程墨', '苏禾'];
    const rows = plainRows<{ id: string; name: string; adapter_type: AdapterType }>(
      this.db.prepare('SELECT id, name, adapter_type FROM agents').all(),
    );
    const toDelete = rows.filter(
      (r) => r.adapter_type === 'mock' && demoNames.includes(r.name),
    );
    const delStmt = this.db.prepare('DELETE FROM agents WHERE id = ?');
    for (const r of toDelete) {
      delStmt.run(r.id);
      this.secrets.deleteAgentKey(r.id);
    }
    return toDelete.map((r) => r.id);
  }

  wipeAndReset(): void {
    this.db.exec(`
      DELETE FROM extension_kv;
      DELETE FROM cli_sessions;
      DELETE FROM approval_requests;
      DELETE FROM tasks;
      DELETE FROM memories;
      DELETE FROM messages;
      DELETE FROM discussions;
      DELETE FROM room_members;
      DELETE FROM agents;
      DELETE FROM departments;
      DELETE FROM rooms;
      DELETE FROM settings;
    `);
    this.secrets.clearAllAgentAndProviderKeys();
    initSchemaAndSeed(this.db, this.secrets);
  }

  listRooms(): Room[] {
    const rooms = plainRows<Room>(this.db.prepare('SELECT * FROM rooms ORDER BY created_at ASC').all());
    const members = plainRows<{ room_id: string; agent_id: string }>(
      this.db.prepare('SELECT room_id, agent_id FROM room_members').all(),
    );
    const byRoom = new Map<string, string[]>();
    for (const m of members) {
      const list = byRoom.get(m.room_id) ?? [];
      list.push(m.agent_id);
      byRoom.set(m.room_id, list);
    }
    return rooms.map((r) => ({ ...r, member_agent_ids: byRoom.get(r.id) ?? [] }));
  }

  getRoom(id: string): Room | undefined {
    const row = plainRow<Room>(this.db.prepare('SELECT * FROM rooms WHERE id = ?').get(id));
    if (!row) return undefined;
    const members = plainRows<{ agent_id: string }>(
      this.db.prepare('SELECT agent_id FROM room_members WHERE room_id = ?').all(id),
    );
    return { ...row, member_agent_ids: members.map((m) => m.agent_id) };
  }

  createMeetingRoom(input: {
    name?: string;
    topic: string;
    memberAgentIds?: string[];
  }): Room {
    return this.transaction(() => {
      const id = `room-mtg-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const cleanTopic = input.topic.trim() || '专题讨论';
      const cleanName = (input.name || cleanTopic).trim().slice(0, 32) || '专题会议室';
      this.db
        .prepare(
          'INSERT INTO rooms (id, name, type, parent_room_id, topic, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, cleanName, 'meeting', 'room-main', cleanTopic, 'active', now);

      const insertMember = this.db.prepare(
        'INSERT OR IGNORE INTO room_members (room_id, agent_id, joined_at) VALUES (?, ?, ?)',
      );
      for (const agentId of input.memberAgentIds ?? []) {
        if (this.getAgentPublic(agentId)) {
          insertMember.run(id, agentId, now);
        }
      }
      return this.getRoom(id)!;
    });
  }

  updateRoom(
    id: string,
    patch: { name?: string; topic?: string; status?: RoomStatus; memberAgentIds?: string[] },
  ): Room | undefined {
    return this.transaction(() => {
      const existing = this.getRoom(id);
      if (!existing) return undefined;
      this.db
        .prepare('UPDATE rooms SET name = ?, topic = ?, status = ? WHERE id = ?')
        .run(
          patch.name?.trim() ?? existing.name,
          patch.topic !== undefined ? patch.topic : existing.topic,
          patch.status ?? existing.status,
          id,
        );
      if (patch.memberAgentIds) {
        this.db.prepare('DELETE FROM room_members WHERE room_id = ?').run(id);
        const now = new Date().toISOString();
        const ins = this.db.prepare(
          'INSERT OR IGNORE INTO room_members (room_id, agent_id, joined_at) VALUES (?, ?, ?)',
        );
        for (const agentId of patch.memberAgentIds) {
          if (this.getAgentPublic(agentId)) ins.run(id, agentId, now);
        }
      }
      return this.getRoom(id);
    });
  }

  deleteMeetingRoom(id: string): boolean {
    if (id === 'room-main' || id === 'room-meeting-a') return false;
    return this.transaction(() => {
      const res = this.db.prepare("DELETE FROM rooms WHERE id = ? AND type = 'meeting'").run(id);
      return Number(res.changes) > 0;
    });
  }

  listDepartments(): Department[] {
    return plainRows<Department>(
      this.db.prepare('SELECT * FROM departments ORDER BY floor_zone_order ASC, created_at ASC').all(),
    );
  }

  getDepartmentById(id: string): Department | undefined {
    return plainRow<Department>(this.db.prepare('SELECT * FROM departments WHERE id = ?').get(id));
  }

  createDepartment(input: { name: string; color: string; description?: string }): Department {
    const id = `dept-${crypto.randomUUID()}`;
    const maxOrder = plainRow<{ m: number | null }>(
      this.db.prepare('SELECT MAX(floor_zone_order) AS m FROM departments').get(),
    );
    const order = (maxOrder?.m ?? -1) + 1;
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO departments (id, name, color, floor_zone_order, description, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, input.name.trim(), input.color, order, input.description ?? null, now);
    return this.getDepartmentById(id)!;
  }

  updateDepartment(
    id: string,
    patch: { name?: string; color?: string; description?: string },
  ): Department | undefined {
    const existing = this.getDepartmentById(id);
    if (!existing) return undefined;
    this.db
      .prepare('UPDATE departments SET name = ?, color = ?, description = ? WHERE id = ?')
      .run(
        patch.name?.trim() ?? existing.name,
        patch.color ?? existing.color,
        patch.description !== undefined ? patch.description : existing.description,
        id,
      );
    return this.getDepartmentById(id);
  }

  deleteDepartment(id: string): { ok: boolean; reason?: string } {
    const cnt = plainRow<{ c: number }>(
      this.db.prepare('SELECT COUNT(*) AS c FROM agents WHERE department_id = ?').get(id),
    );
    if (cnt && cnt.c > 0) {
      return { ok: false, reason: '部门内仍有成员，请先转移或移除后再删除' };
    }
    const res = this.db.prepare('DELETE FROM departments WHERE id = ?').run(id);
    return { ok: Number(res.changes) > 0 };
  }

  listAgentsInternal(): AgentInternal[] {
    const rows = plainRows<AgentRow>(
      this.stmt('SELECT * FROM agents ORDER BY department_id ASC, desk_slot ASC, created_at ASC').all(),
    );
    return rows.map((r) => toInternalAgent(r, this.secrets));
  }

  listAgentsPublic(): AgentPublic[] {
    const rows = plainRows<AgentRow>(
      this.stmt('SELECT * FROM agents ORDER BY department_id ASC, desk_slot ASC, created_at ASC').all(),
    );
    return rows.map((r) => toPublicAgent(r, this.secrets));
  }

  getAgentInternal(id: string): AgentInternal | undefined {
    const row = plainRow<AgentRow>(this.stmt('SELECT * FROM agents WHERE id = ?').get(id));
    return row ? toInternalAgent(row, this.secrets) : undefined;
  }

  getAgentPublic(id: string): AgentPublic | undefined {
    const row = plainRow<AgentRow>(this.stmt('SELECT * FROM agents WHERE id = ?').get(id));
    return row ? toPublicAgent(row, this.secrets) : undefined;
  }

  createAgent(input: {
    name: string;
    department_id: string;
    color: string;
    role_prompt?: string;
    adapter_type: AdapterType;
    config?: AgentConfig;
    quota_limit?: number;
    avatar_seed?: string;
  }): AgentPublic {
    const id = `agent-${crypto.randomUUID()}`;
    const maxSlot = plainRow<{ m: number | null }>(
      this.db.prepare('SELECT MAX(desk_slot) AS m FROM agents WHERE department_id = ?').get(input.department_id),
    );
    const deskSlot = (maxSlot?.m ?? -1) + 1;
    const now = new Date().toISOString();
    const rawKey = input.config?.apiKey?.trim();
    if (rawKey) {
      const boundUrl =
        input.config?.baseUrl?.trim() || defaultBaseUrlForAdapter(input.adapter_type, input.config?.baseUrl);
      this.secrets.setAgentKey(id, rawKey, boundUrl);
    }
    const cleanConfig = stripApiKeyFromConfig(input.config);
    const defaultQuota = input.quota_limit ?? this.getSettings().defaultQuotaLimit;

    this.db
      .prepare(
        `INSERT INTO agents (
          id, name, department_id, avatar_seed, color, role_prompt,
          adapter_type, adapter_config_json, status, quota_limit, quota_used, desk_slot, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'idle', ?, 0.0, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        input.department_id,
        input.avatar_seed || input.name.trim(),
        input.color,
        input.role_prompt ?? '',
        input.adapter_type,
        JSON.stringify(cleanConfig),
        defaultQuota,
        deskSlot,
        now,
      );
    return this.getAgentPublic(id)!;
  }

  updateAgent(
    id: string,
    patch: {
      name?: string;
      department_id?: string;
      color?: string;
      role_prompt?: string;
      adapter_type?: AdapterType;
      config?: AgentConfig;
      status?: AgentStatus;
      quota_limit?: number;
      quota_used?: number;
    },
  ): AgentPublic | undefined {
    const existing = this.getAgentInternal(id);
    if (!existing) return undefined;
    let mergedConfig = stripApiKeyFromConfig(
      patch.config ? { ...existing.config, ...patch.config } : existing.config,
    );
    if (patch.config && 'cliEnv' in patch.config) {
      if (patch.config.cliEnv && typeof patch.config.cliEnv === 'object') {
        const cleanEnv: Record<string, string> = {};
        for (const [k, v] of Object.entries(patch.config.cliEnv)) {
          if (k.trim() && typeof v === 'string') cleanEnv[k.trim()] = v;
        }
        mergedConfig = {
          ...mergedConfig,
          cliEnv: Object.keys(cleanEnv).length > 0 ? cleanEnv : undefined,
        };
      } else {
        delete mergedConfig.cliEnv;
      }
    }
    if (patch.config && 'model' in patch.config && !patch.config.model?.trim()) {
      delete mergedConfig.model;
    }
    if (patch.config && 'workingDir' in patch.config && !patch.config.workingDir?.trim()) {
      delete mergedConfig.workingDir;
    }

    const nextAdapterType = patch.adapter_type ?? existing.adapter_type;
    const oldBoundUrl =
      existing.config.baseUrl?.trim() || defaultBaseUrlForAdapter(existing.adapter_type, existing.config.baseUrl);
    const newBoundUrl =
      mergedConfig.baseUrl?.trim() || defaultBaseUrlForAdapter(nextAdapterType, mergedConfig.baseUrl);
    const oldOrigin = normalizeUrlOrigin(oldBoundUrl);
    const newOrigin = normalizeUrlOrigin(newBoundUrl);

    if (patch.config?.apiKey && patch.config.apiKey.trim()) {
      this.secrets.setAgentKey(id, patch.config.apiKey.trim(), newBoundUrl);
    } else if (oldOrigin !== newOrigin || nextAdapterType !== existing.adapter_type) {
      this.secrets.deleteAgentKey(id);
    }
    const runtimeChanged =
      nextAdapterType !== existing.adapter_type ||
      (mergedConfig.cliPreset || 'custom') !== (existing.config.cliPreset || 'custom') ||
      (mergedConfig.cliCommand || '') !== (existing.config.cliCommand || '') ||
      (mergedConfig.model || '') !== (existing.config.model || '') ||
      (mergedConfig.workingDir || '') !== (existing.config.workingDir || '') ||
      (mergedConfig.cliPermissionMode || 'chat_only') !== (existing.config.cliPermissionMode || 'chat_only');

    this.db
      .prepare(
        `UPDATE agents
         SET name = ?, department_id = ?, color = ?, role_prompt = ?,
             adapter_type = ?, adapter_config_json = ?, status = ?,
             quota_limit = ?, quota_used = ?
         WHERE id = ?`,
      )
      .run(
        patch.name?.trim() ?? existing.name,
        patch.department_id ?? existing.department_id,
        patch.color ?? existing.color,
        patch.role_prompt ?? existing.role_prompt,
        nextAdapterType,
        JSON.stringify(mergedConfig),
        patch.status ?? existing.status,
        patch.quota_limit ?? existing.quota_limit,
        patch.quota_used ?? existing.quota_used,
        id,
      );
    if (runtimeChanged || mergedConfig.cliSessionResume === false) {
      this.clearAllCliSessionsForAgent(id);
    }
    return this.getAgentPublic(id);
  }

  setAgentStatus(id: string, status: AgentStatus): AgentPublic | undefined {
    this.db.prepare('UPDATE agents SET status = ? WHERE id = ?').run(status, id);
    return this.getAgentPublic(id);
  }

  addAgentQuotaUsed(id: string, delta: number): AgentPublic | undefined {
    if (delta <= 0) return this.getAgentPublic(id);
    this.db
      .prepare('UPDATE agents SET quota_used = ROUND(quota_used + ?, 4) WHERE id = ?')
      .run(delta, id);
    return this.getAgentPublic(id);
  }

  resetAgentQuotaUsed(id: string): AgentPublic | undefined {
    this.db.prepare('UPDATE agents SET quota_used = 0.0 WHERE id = ?').run(id);
    return this.getAgentPublic(id);
  }

  deleteAgent(id: string): boolean {
    const res = this.db.prepare('DELETE FROM agents WHERE id = ?').run(id);
    if (Number(res.changes) > 0) {
      this.secrets.deleteAgentKey(id);
      return true;
    }
    return false;
  }

  listAllDiscussions(): Discussion[] {
    const rows = plainRows<DiscussionRow>(
      this.db.prepare('SELECT * FROM discussions ORDER BY created_at ASC').all(),
    );
    return rows.map(toDiscussion);
  }

  listDiscussions(roomId: string): Discussion[] {
    const rows = plainRows<DiscussionRow>(
      this.db.prepare('SELECT * FROM discussions WHERE room_id = ? ORDER BY created_at ASC').all(roomId),
    );
    return rows.map(toDiscussion);
  }

  getDiscussion(id: string): Discussion | undefined {
    const row = plainRow<DiscussionRow>(this.db.prepare('SELECT * FROM discussions WHERE id = ?').get(id));
    return row ? toDiscussion(row) : undefined;
  }

  createDiscussion(input: {
    room_id: string;
    trigger_message_id: string;
    participant_agent_ids: string[];
    summary: string;
    turn_count?: number;
  }): Discussion {
    const id = `disc-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO discussions (
          id, room_id, trigger_message_id, participant_agent_ids_json, summary, turn_count, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      )
      .run(
        id,
        input.room_id,
        input.trigger_message_id,
        JSON.stringify(input.participant_agent_ids),
        input.summary,
        input.turn_count ?? 1,
        now,
        now,
      );
    return this.getDiscussion(id)!;
  }

  updateDiscussion(
    id: string,
    patch: {
      participant_agent_ids?: string[];
      summary?: string;
      turn_count?: number;
      status?: DiscussionStatus;
      expectedStatus?: DiscussionStatus;
    },
  ): Discussion | undefined {
    return this.transaction(() => {
      const existing = this.getDiscussion(id);
      if (!existing) return undefined;
      if (patch.expectedStatus && existing.status !== patch.expectedStatus) {
        return undefined;
      }
      const now = new Date().toISOString();
      const sql = patch.expectedStatus
        ? `UPDATE discussions
           SET participant_agent_ids_json = ?, summary = ?, turn_count = ?, status = ?, updated_at = ?
           WHERE id = ? AND status = ?`
        : `UPDATE discussions
           SET participant_agent_ids_json = ?, summary = ?, turn_count = ?, status = ?, updated_at = ?
           WHERE id = ?`;
      const args: Array<string | number> = [
        JSON.stringify(patch.participant_agent_ids ?? existing.participant_agent_ids),
        patch.summary ?? existing.summary,
        patch.turn_count ?? existing.turn_count,
        patch.status ?? existing.status,
        now,
        id,
      ];
      if (patch.expectedStatus) args.push(patch.expectedStatus);
      const res = this.db.prepare(sql).run(...args);
      if (Number(res.changes) === 0) return undefined;
      return this.getDiscussion(id);
    });
  }

  listMessages(roomId: string, limit = 150): Message[] {
    const safeLimit = Math.max(1, Math.min(limit, 100000));
    const rows = plainRows<MessageRow>(
      this.stmt('SELECT * FROM messages WHERE room_id = ? ORDER BY rowid DESC LIMIT ?').all(
        roomId,
        safeLimit,
      ),
    );
    return rows.reverse().map(toMessage);
  }

  listMessagesAfterRowId(afterRowId = 0, limit = 500): Array<{ rowid: number; message: Message }> {
    const safeLimit = Math.max(1, Math.min(limit, 5000));
    const rows = plainRows<MessageRow & { _rid: number }>(
      this.stmt('SELECT rowid AS _rid, * FROM messages WHERE rowid > ? ORDER BY rowid ASC LIMIT ?').all(
        afterRowId,
        safeLimit,
      ),
    );
    return rows.map((r) => ({ rowid: r._rid, message: toMessage(r) }));
  }

  listMessagesPage(opts: {
    roomId?: string;
    beforeRowId?: number | null;
    beforeId?: string | null;
    limit?: number;
    search?: string;
    senderId?: string;
  }): { messages: Message[]; hasMore: boolean; nextCursor: number | null } {
    const roomId = opts.roomId || 'room-main';
    const safeLimit = Math.max(1, Math.min(opts.limit ?? 50, 200));

    let cursorRowId = opts.beforeRowId ?? null;
    if (cursorRowId == null && opts.beforeId) {
      const ref =
        roomId === 'all'
          ? plainRow<{ rid: number }>(
              this.db.prepare('SELECT rowid AS rid FROM messages WHERE id = ?').get(opts.beforeId),
            )
          : plainRow<{ rid: number }>(
              this.db
                .prepare('SELECT rowid AS rid FROM messages WHERE id = ? AND room_id = ?')
                .get(opts.beforeId, roomId),
            );
      if (ref && typeof ref.rid === 'number') {
        cursorRowId = ref.rid;
      }
    }

    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (roomId !== 'all') {
      clauses.push('room_id = ?');
      params.push(roomId);
    }
    if (cursorRowId != null && Number.isFinite(cursorRowId)) {
      clauses.push('rowid < ?');
      params.push(cursorRowId);
    }
    if (opts.senderId && opts.senderId.trim()) {
      clauses.push('sender_id = ?');
      params.push(opts.senderId.trim());
    }
    if (opts.search && opts.search.trim()) {
      clauses.push('LOWER(content) LIKE ?');
      params.push(`%${opts.search.trim().toLowerCase()}%`);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `SELECT rowid AS _rid, * FROM messages ${whereSql} ORDER BY rowid DESC LIMIT ?`;
    params.push(safeLimit + 1);
    const rawRows = plainRows<MessageRow & { _rid: number }>(this.db.prepare(sql).all(...params));
    const hasMore = rawRows.length > safeLimit;
    const sliced = hasMore ? rawRows.slice(0, safeLimit) : rawRows;
    const nextCursor = hasMore && sliced.length > 0 ? sliced[sliced.length - 1]._rid : null;
    const messages = sliced.reverse().map((r) => toMessage(r));
    return { messages, hasMore, nextCursor };
  }

  getMessage(id: string): Message | undefined {
    const row = plainRow<MessageRow>(this.stmt('SELECT * FROM messages WHERE id = ?').get(id));
    return row ? toMessage(row) : undefined;
  }

  createMessage(input: {
    id?: string;
    room_id: string;
    sender_type: SenderType;
    sender_id: string;
    reply_to_id?: string | null;
    discussion_id?: string | null;
    kind?: MessageKind;
    content: string;
    mentions?: string[];
    metadata?: MessageMetadata | null;
  }): Message {
    const id = input.id || `msg-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.stmt(
      `INSERT INTO messages (
        id, room_id, sender_type, sender_id, reply_to_id, discussion_id, kind, content, mentions_json, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.room_id,
      input.sender_type,
      input.sender_id,
      input.reply_to_id ?? null,
      input.discussion_id ?? null,
      input.kind ?? 'text',
      input.content,
      JSON.stringify(input.mentions ?? []),
      input.metadata ? JSON.stringify(input.metadata) : null,
      now,
    );
    return this.getMessage(id)!;
  }

  updateMessageMetadata(id: string, metadata: MessageMetadata | null): Message | undefined {
    this.db
      .prepare('UPDATE messages SET metadata_json = ? WHERE id = ?')
      .run(metadata ? JSON.stringify(metadata) : null, id);
    return this.getMessage(id);
  }

  listAllApprovals(): ApprovalRequest[] {
    const rows = plainRows<ApprovalRow>(
      this.db.prepare('SELECT * FROM approval_requests ORDER BY created_at ASC').all(),
    );
    return rows.map(toApproval);
  }

  listAllPendingApprovals(): ApprovalRequest[] {
    const rows = plainRows<ApprovalRow>(
      this.db.prepare("SELECT * FROM approval_requests WHERE status = 'pending' ORDER BY created_at ASC").all(),
    );
    return rows.map(toApproval);
  }

  listApprovals(roomId: string): ApprovalRequest[] {
    const rows = plainRows<ApprovalRow>(
      this.db.prepare('SELECT * FROM approval_requests WHERE room_id = ? ORDER BY created_at ASC').all(roomId),
    );
    return rows.map(toApproval);
  }

  getApproval(id: string): ApprovalRequest | undefined {
    const row = plainRow<ApprovalRow>(
      this.db.prepare('SELECT * FROM approval_requests WHERE id = ?').get(id),
    );
    return row ? toApproval(row) : undefined;
  }

  countPendingApprovalsForAgent(agentId: string): number {
    const row = plainRow<{ c: number }>(
      this.db
        .prepare("SELECT COUNT(*) AS c FROM approval_requests WHERE agent_id = ? AND status = 'pending'")
        .get(agentId),
    );
    return row?.c ?? 0;
  }

  createApproval(input: {
    id?: string;
    room_id: string;
    message_id: string;
    agent_id: string;
    action_name: string;
    category: ApprovalCategory;
    estimated_cost: number;
    title: string;
    summary: string;
    payload: Record<string, unknown>;
  }): ApprovalRequest {
    const id = input.id || `appr-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO approval_requests (
          id, room_id, message_id, agent_id, action_name, category, estimated_cost,
          title, summary, payload_json, status, result_json, decided_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, ?)`,
      )
      .run(
        id,
        input.room_id,
        input.message_id,
        input.agent_id,
        input.action_name,
        input.category,
        input.estimated_cost,
        input.title,
        input.summary,
        JSON.stringify(input.payload),
        now,
      );
    return this.getApproval(id)!;
  }

  updateApprovalStatus(
    id: string,
    status: ApprovalStatus,
    result?: Record<string, unknown> | null,
    expectedCurrentStatus?: ApprovalStatus,
  ): ApprovalRequest | undefined {
    const now = new Date().toISOString();
    if (expectedCurrentStatus) {
      const res = this.db
        .prepare(
          'UPDATE approval_requests SET status = ?, result_json = ?, decided_at = ? WHERE id = ? AND status = ?',
        )
        .run(status, result ? JSON.stringify(result) : null, now, id, expectedCurrentStatus);
      if (Number(res.changes) === 0) return undefined;
    } else {
      this.db
        .prepare('UPDATE approval_requests SET status = ?, result_json = ?, decided_at = ? WHERE id = ?')
        .run(status, result ? JSON.stringify(result) : null, now, id);
    }
    return this.getApproval(id);
  }

  // Tasks CRUD
  listTasks(roomId?: string): TaskItem[] {
    if (roomId) {
      return plainRows<TaskItem>(
        this.stmt('SELECT * FROM tasks WHERE room_id = ? ORDER BY created_at DESC').all(roomId),
      );
    }
    return plainRows<TaskItem>(this.stmt('SELECT * FROM tasks ORDER BY created_at DESC').all());
  }

  listOpenTasksForAgent(agentId: string, limit = 6): TaskItem[] {
    const safeLimit = Math.max(1, Math.min(limit, 50));
    return plainRows<TaskItem>(
      this.stmt(
        "SELECT * FROM tasks WHERE assignee_agent_id = ? AND status != 'done' ORDER BY created_at DESC LIMIT ?",
      ).all(agentId, safeLimit),
    );
  }

  getTask(id: string): TaskItem | undefined {
    return plainRow<TaskItem>(this.stmt('SELECT * FROM tasks WHERE id = ?').get(id));
  }

  createTask(input: {
    room_id?: string;
    title: string;
    description?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    assignee_agent_id?: string | null;
    department_id?: string | null;
    source_message_id?: string | null;
    deliverable_summary?: string | null;
    acceptance?: string | null;
    requires_images?: boolean;
    reviewer_agent_id?: string | null;
    auto_review?: boolean;
  }): TaskItem {
    const id = `task-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO tasks (
          id, room_id, title, description, status, priority, assignee_agent_id,
          department_id, source_message_id, deliverable_summary, created_at, updated_at, acceptance, requires_images, reviewer_agent_id, auto_review
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.room_id || 'room-main',
        input.title.trim(),
        input.description?.trim() ?? '',
        input.status ?? 'todo',
        input.priority ?? 'medium',
        input.assignee_agent_id ?? null,
        input.department_id ?? null,
        input.source_message_id ?? null,
        input.deliverable_summary ?? null,
        now,
        now,
        input.acceptance?.trim() || null,
        input.requires_images ? 1 : 0,
        input.reviewer_agent_id ?? null,
        input.auto_review ? 1 : 0,
      );
    return this.getTask(id)!;
  }

  updateTask(
    id: string,
    patch: Partial<{
      title: string;
      description: string;
      status: TaskStatus;
      priority: TaskPriority;
      assignee_agent_id: string | null;
      department_id: string | null;
      deliverable_summary: string | null;
    }>,
  ): TaskItem | undefined {
    const existing = this.getTask(id);
    if (!existing) return undefined;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE tasks
         SET title = ?, description = ?, status = ?, priority = ?,
             assignee_agent_id = ?, department_id = ?, deliverable_summary = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.title?.trim() ?? existing.title,
        patch.description !== undefined ? patch.description : existing.description,
        patch.status ?? existing.status,
        patch.priority ?? existing.priority,
        patch.assignee_agent_id !== undefined ? patch.assignee_agent_id : existing.assignee_agent_id,
        patch.department_id !== undefined ? patch.department_id : existing.department_id,
        patch.deliverable_summary !== undefined
          ? patch.deliverable_summary
          : existing.deliverable_summary,
        now,
        id,
      );
    return this.getTask(id);
  }

  deleteTask(id: string): boolean {
    const res = this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  claimTaskForRun(taskId: string, runId: string): TaskItem | undefined {
    return this.transaction(() => {
      const now = new Date().toISOString();
      const res = this.db
        .prepare(
          `UPDATE tasks
           SET active_run_id = ?, status = 'in_progress', last_error = NULL, waiting_for = NULL, clarification_options = NULL, updated_at = ?
           WHERE id = ? AND active_run_id IS NULL`,
        )
        .run(runId, now, taskId);
      if (Number(res.changes) === 0) return undefined;
      return this.getTask(taskId);
    });
  }

  handoffCommission(id: string, from: string, to: string, note: string): TaskItem | undefined {
    const current = this.getTask(id);
    if (!current || current.reviewer_agent_id === to || !current.acceptance || current.status !== 'todo' || current.active_run_id || current.assignee_agent_id !== from || from === to) return undefined;
    const target = this.getAgentPublic(to);
    const room = this.getRoom(current.room_id);
    if (!target || target.status === 'offline' || !room || (room.type === 'meeting' && !room.member_agent_ids?.includes(to))) return undefined;
    const result = this.db.prepare(
      `UPDATE tasks SET assignee_agent_id = ?, department_id = ?, handoff_note = ?, waiting_for = NULL, clarification_options = NULL,
       last_error = NULL, updated_at = ? WHERE id = ? AND status = 'todo' AND active_run_id IS NULL AND assignee_agent_id = ?`,
    ).run(to, target.department_id, note.trim(), new Date().toISOString(), id, from);
    return Number(result.changes) ? this.getTask(id) : undefined;
  }

  setCommissionReferences(id: string, refs: AttachmentRef[]): void {
    this.transaction(() => {
      const stmt = this.db.prepare('INSERT OR IGNORE INTO commission_references VALUES (?, ?)');
      for (const ref of refs) stmt.run(id, ref.id);
    });
  }

  listCommissionReferenceIds(id: string): string[] {
    return plainRows<{ attachment_id: string }>(this.db.prepare(
      'SELECT attachment_id FROM commission_references WHERE task_id = ? ORDER BY rowid',
    ).all(id)).map((r) => r.attachment_id);
  }

  submitCommissionImages(id: string, images: AttachmentRef[], evidence: string): TaskItem | undefined {
    return this.transaction(() => {
      const prior = this.getTask(id);
      if (!prior?.acceptance || prior.status !== 'todo' || prior.active_run_id) return undefined;
      const receipt = 'manual-' + crypto.randomUUID();
      const now = new Date().toISOString();
      this.db.prepare(`INSERT INTO commission_deliveries
        (receipt_id, task_id, evidence, requested_changes, created_at, images_json, origin)
        VALUES (?, ?, ?, ?, ?, ?, 'manual')`)
        .run(receipt, id, evidence, prior.revision_feedback ?? null, now, JSON.stringify(images));
      this.db.prepare(`UPDATE tasks SET status = 'review', receipt_message_id = ?, deliverable_summary = ?,
        waiting_for = NULL, clarification_options = NULL, last_error = NULL, updated_at = ? WHERE id = ?`).run(receipt, evidence, now, id);
      if (prior.reviewer_agent_id) this.db.prepare(`UPDATE tasks SET relay_state='ready', relay_receipt_id=?, relay_report=NULL WHERE id=?`).run(receipt,id);
      return this.getTask(id);
    });
  }

  answerCommission(id: string, receiptId: string, answer: string): TaskItem | undefined {
    const task = this.getTask(id);
    if (!task?.waiting_for || !task.clarification_options) return undefined;
    const reply = [task.clarification_reply, 'Agent 问：' + task.waiting_for + '\n用户答：' + answer]
      .filter(Boolean).join('\n\n').slice(-6000);
    const result = this.db.prepare(`UPDATE tasks SET waiting_for = NULL, clarification_options = NULL,
      clarification_reply = ?, updated_at = ? WHERE id = ? AND status = 'todo' AND active_run_id IS NULL
      AND receipt_message_id = ? AND clarification_options IS NOT NULL`)
      .run(reply, new Date().toISOString(), id, receiptId);
    return Number(result.changes) ? this.getTask(id) : undefined;
  }

  listCommissionDeliveries(id: string): CommissionDelivery[] {
    const attempts = plainRows<CommissionReviewAttempt & { receipt_id: string }>(this.db.prepare(`
      SELECT run_id, receipt_id, reviewer_agent_id, status, report, error, created_at, finished_at
      FROM commission_review_attempts WHERE task_id=? ORDER BY rowid DESC`).all(id));
    const byVersion = new Map<string, CommissionReviewAttempt[]>();
    for (const { receipt_id, ...attempt } of attempts) {
      const list = byVersion.get(receipt_id) ?? [];
      if (list.length < 20) { list.push(attempt); byVersion.set(receipt_id, list); }
    }
    return plainRows<CommissionDelivery & { images_json: string | null; pins_json: string | null }>(this.db.prepare(
      `SELECT receipt_id, evidence, requested_changes, decision, review_note, created_at, images_json, origin, pins_json
       FROM commission_deliveries WHERE task_id = ? ORDER BY rowid DESC LIMIT 50`,
    ).all(id)).map(({ images_json, pins_json, ...row }) => ({ ...row, review_attempts: byVersion.get(row.receipt_id) ?? [], images: images_json ? JSON.parse(images_json) : [], pins: pins_json ? JSON.parse(pins_json) : [] }));
  }

  markRelayStartBlocked(id: string, receiptId: string, reason: string): TaskItem | undefined {
    const r = this.db.prepare(`UPDATE tasks SET relay_state='blocked', last_error=?, updated_at=?
      WHERE id=? AND status='review' AND relay_state='ready' AND active_run_id IS NULL
      AND receipt_message_id=? AND relay_receipt_id=?`)
      .run(reason, new Date().toISOString(), id, receiptId, receiptId);
    return Number(r.changes) ? this.getTask(id) : undefined;
  }

  replaceCommissionReviewer(id: string, receiptId: string, reviewerId: string): TaskItem | undefined {
    const r = this.db.prepare(`UPDATE tasks SET reviewer_agent_id=?, auto_review=0, relay_state='ready',
      relay_report=NULL, last_error=NULL, updated_at=? WHERE id=? AND status='review' AND active_run_id IS NULL
      AND reviewer_agent_id IS NOT NULL AND reviewer_agent_id<>? AND assignee_agent_id<>?
      AND receipt_message_id=? AND relay_receipt_id=?`)
      .run(reviewerId, new Date().toISOString(), id, reviewerId, reviewerId, receiptId, receiptId);
    return Number(r.changes) ? this.getTask(id) : undefined;
  }

  claimRelayReview(id: string, receiptId: string, runId: string): TaskItem | undefined {
    return this.transaction(() => {
      const now = new Date().toISOString();
      const r = this.db.prepare(`UPDATE tasks SET relay_state = 'running', active_run_id = ?, last_error = NULL, updated_at = ?
        WHERE id = ? AND status = 'review' AND active_run_id IS NULL AND reviewer_agent_id IS NOT NULL
        AND relay_state IN ('ready','blocked') AND receipt_message_id = ? AND relay_receipt_id = ?`)
        .run(runId, now, id, receiptId, receiptId);
      if (!Number(r.changes)) return undefined;
      const row = this.getTask(id)!;
      this.db.prepare(`INSERT INTO commission_review_attempts
        (run_id, task_id, receipt_id, reviewer_agent_id, status, created_at) VALUES (?,?,?,?,'running',?)`)
        .run(runId,id,receiptId,row.reviewer_agent_id!,now);
      return row;
    });
  }

  finishRelayReview(id: string, runId: string, receiptId: string, result: { report?: string; error?: string }): TaskItem | undefined {
    return this.transaction(() => {
      const now = new Date().toISOString();
      const state = result.report ? 'reported' : 'blocked';
      const r = this.db.prepare(`UPDATE tasks SET active_run_id = NULL, relay_state = ?, relay_report = ?, last_error = ?, updated_at = ?
        WHERE id = ? AND relay_state = 'running' AND active_run_id = ? AND receipt_message_id = ? AND relay_receipt_id = ?`)
        .run(state, result.report ?? null, result.error ?? null, now, id, runId, receiptId, receiptId);
      if (!Number(r.changes)) return undefined;
      this.db.prepare(`UPDATE commission_review_attempts SET status=?, report=?, error=?, finished_at=?
        WHERE run_id=? AND task_id=? AND receipt_id=? AND status='running'`)
        .run(state,result.report ?? null,result.error ?? null,now,runId,id,receiptId);
      return this.getTask(id);
    });
  }

  reviewCommission(id: string, receiptId: string, decision: 'accept' | 'revise', note?: string, pins: ImageReviewPin[] = []): TaskItem | undefined {
    return this.transaction(() => {
      const cleanNote = note?.trim() || null;
      const result = this.db.prepare(
        `UPDATE tasks SET status = ?, revision_feedback = ?, updated_at = ?
         WHERE id = ? AND acceptance IS NOT NULL AND status = 'review'
          AND (reviewer_agent_id IS NULL OR relay_state = 'reported')
          AND active_run_id IS NULL AND receipt_message_id = ?`,
      ).run(decision === 'accept' ? 'done' : 'todo', decision === 'revise' ? cleanNote : null,
        new Date().toISOString(), id, receiptId);
      if (!Number(result.changes)) return undefined;
      this.db.prepare(`UPDATE commission_deliveries SET decision = ?, review_note = ?, pins_json = ?
       WHERE task_id = ? AND receipt_id = ?`).run(decision, cleanNote, JSON.stringify(pins), id, receiptId);
      return this.getTask(id);
    });
  }

  finishCommissionRun(id: string, runId: string, outcome: { receiptId: string | null; summary?: string; wait?: string; options?: string[]; images?: AttachmentRef[] }): TaskItem | undefined {
    return this.transaction(() => {
      const prior = this.getTask(id);
      const delivered = Boolean(outcome.summary && outcome.receiptId);
      const now = new Date().toISOString();
      const result = this.db.prepare(
        `UPDATE tasks SET active_run_id = NULL, status = ?, deliverable_summary = ?,
         receipt_message_id = ?, waiting_for = ?, clarification_options = ?, updated_at = ?
         WHERE id = ? AND active_run_id = ?`,
      ).run(delivered ? 'review' : 'todo', delivered ? outcome.summary! : prior?.deliverable_summary ?? null,
        outcome.receiptId, outcome.wait ?? null, outcome.options ? JSON.stringify(outcome.options) : null, now, id, runId);
      if (!Number(result.changes)) return undefined;
      if (delivered) {
        if (prior?.reviewer_agent_id) this.db.prepare(`UPDATE tasks SET relay_state='ready', relay_receipt_id=?, relay_report=NULL WHERE id=?`).run(outcome.receiptId,id);
        this.db.prepare(`INSERT INTO commission_deliveries
          (receipt_id, task_id, evidence, requested_changes, created_at, images_json) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(outcome.receiptId, id, outcome.summary!, prior?.revision_feedback ?? null, now, JSON.stringify(outcome.images ?? []));
      }
      return this.getTask(id);
    });
  }

  finishTaskRun(
    taskId: string,
    runId: string,
    outcome: { ok: boolean; deliverableSummary?: string | null; error?: string | null },
  ): TaskItem | undefined {
    return this.transaction(() => {
      const now = new Date().toISOString();
      if (outcome.ok) {
        const res = this.db
          .prepare(
            `UPDATE tasks
             SET active_run_id = NULL,
                 status = 'review',
                 deliverable_summary = COALESCE(?, deliverable_summary),
                 last_error = NULL,
                 updated_at = ?
             WHERE id = ? AND active_run_id = ?`,
          )
          .run(outcome.deliverableSummary ?? null, now, taskId, runId);
        if (Number(res.changes) === 0) return undefined;
      } else {
        const res = this.db
          .prepare(
            `UPDATE tasks
             SET active_run_id = NULL,
                 status = 'todo',
                 last_error = ?,
                 updated_at = ?
             WHERE id = ? AND active_run_id = ?`,
          )
          .run(outcome.error ?? '任务执行失败', now, taskId, runId);
        if (Number(res.changes) === 0) return undefined;
      }
      return this.getTask(taskId);
    });
  }

  // Shared Company / Dept / Agent Memories CRUD
  listMemories(opts?: { scope?: MemoryScope; departmentId?: string; agentId?: string }): MemoryItem[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (opts?.scope) {
      clauses.push('scope = ?');
      params.push(opts.scope);
    }
    if (opts?.departmentId) {
      clauses.push('department_id = ?');
      params.push(opts.departmentId);
    }
    if (opts?.agentId) {
      clauses.push('agent_id = ?');
      params.push(opts.agentId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = plainRows<Omit<MemoryItem, 'pinned'> & { pinned: number }>(
      this.db.prepare(`SELECT * FROM memories ${where} ORDER BY pinned DESC, updated_at DESC`).all(...params),
    );
    return rows.map((r) => ({ ...r, pinned: Boolean(r.pinned) }));
  }

  getMemory(id: string): MemoryItem | undefined {
    const row = plainRow<Omit<MemoryItem, 'pinned'> & { pinned: number }>(
      this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id),
    );
    return row ? { ...row, pinned: Boolean(row.pinned) } : undefined;
  }

  getRelevantMemoriesForAgent(
    agentId: string,
    departmentId: string,
    limit = 12,
    opts?: { roomId?: string; maxChars?: number },
  ): MemoryItem[] {
    const clauses = [
      'pinned = 1',
      'superseded_by IS NULL',
      `(scope = 'company' OR (scope = 'department' AND department_id = ?) OR (scope = 'agent' AND agent_id = ?))`,
    ];
    const params: Array<string | number> = [departmentId, agentId];
    if (opts?.roomId) {
      clauses.push(`(source_room_id IS NULL OR source_room_id = 'room-main' OR source_room_id = ?)`);
      params.push(opts.roomId);
    }
    params.push(limit);

    const rows = plainRows<Omit<MemoryItem, 'pinned'> & { pinned: number }>(
      this.db
        .prepare(
          `SELECT * FROM memories
           WHERE ${clauses.join(' AND ')}
           ORDER BY updated_at DESC
           LIMIT ?`,
        )
        .all(...params),
    );
    const maxChars = opts?.maxChars ?? 2400;
    const selected: MemoryItem[] = [];
    let usedChars = 0;
    for (const row of rows) {
      const item: MemoryItem = { ...row, pinned: Boolean(row.pinned) };
      if (selected.length > 0 && usedChars + item.content.length > maxChars) {
        break;
      }
      usedChars += item.content.length;
      selected.push(item);
    }
    return selected;
  }

  createMemory(input: {
    scope?: MemoryScope;
    department_id?: string | null;
    agent_id?: string | null;
    category?: MemoryCategory;
    content: string;
    pinned?: boolean;
    source_message_id?: string | null;
    source_room_id?: string | null;
    superseded_by?: string | null;
  }): MemoryItem {
    const id = `mem-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO memories (
          id, scope, department_id, agent_id, category, content, pinned, source_message_id,
          source_room_id, superseded_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.scope ?? 'company',
        input.department_id ?? null,
        input.agent_id ?? null,
        input.category ?? 'fact',
        input.content.trim(),
        input.pinned === false ? 0 : 1,
        input.source_message_id ?? null,
        input.source_room_id ?? null,
        input.superseded_by ?? null,
        now,
        now,
      );
    return this.getMemory(id)!;
  }

  updateMemory(
    id: string,
    patch: Partial<{ content: string; category: MemoryCategory; pinned: boolean; superseded_by: string | null }>,
  ): MemoryItem | undefined {
    const existing = this.getMemory(id);
    if (!existing) return undefined;
    const now = new Date().toISOString();
    const nextSupersededBy =
      patch.superseded_by !== undefined ? patch.superseded_by : (existing.superseded_by ?? null);
    this.db
      .prepare(
        'UPDATE memories SET content = ?, category = ?, pinned = ?, superseded_by = ?, updated_at = ? WHERE id = ?',
      )
      .run(
        patch.content?.trim() ?? existing.content,
        patch.category ?? existing.category,
        patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.pinned ? 1 : 0,
        nextSupersededBy,
        now,
        id,
      );
    return this.getMemory(id);
  }

  deleteMemory(id: string): boolean {
    const res = this.db.prepare('DELETE FROM memories WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  getCliSession(roomId: string, agentId: string): CliSessionInfo | undefined {
    return plainRow<CliSessionInfo>(
      this.db
        .prepare(
          `SELECT room_id, agent_id, cli_preset, session_id, model, working_dir, turn_count, updated_at
           FROM cli_sessions WHERE room_id = ? AND agent_id = ?`,
        )
        .get(roomId, agentId),
    );
  }

  upsertCliSession(input: {
    roomId: string;
    agentId: string;
    cliPreset: string;
    sessionId: string;
    model?: string | null;
    workingDir?: string | null;
  }): CliSessionInfo {
    const now = new Date().toISOString();
    const existing = this.getCliSession(input.roomId, input.agentId);
    const nextTurnCount =
      existing && existing.session_id === input.sessionId ? existing.turn_count + 1 : 1;

    this.db
      .prepare(
        `INSERT INTO cli_sessions (room_id, agent_id, cli_preset, session_id, model, working_dir, turn_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(room_id, agent_id) DO UPDATE SET
           cli_preset = excluded.cli_preset,
           session_id = excluded.session_id,
           model = excluded.model,
           working_dir = excluded.working_dir,
           turn_count = excluded.turn_count,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.roomId,
        input.agentId,
        input.cliPreset,
        input.sessionId,
        input.model ?? null,
        input.workingDir ?? null,
        nextTurnCount,
        now,
        now,
      );

    return this.getCliSession(input.roomId, input.agentId)!;
  }

  clearCliSession(roomId: string, agentId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM cli_sessions WHERE room_id = ? AND agent_id = ?')
      .run(roomId, agentId);
    return Number(res.changes) > 0;
  }

  clearAllCliSessionsForAgent(agentId: string): number {
    const res = this.db.prepare('DELETE FROM cli_sessions WHERE agent_id = ?').run(agentId);
    return Number(res.changes);
  }

  clearAllCliSessionsForRoom(roomId: string): number {
    const res = this.db.prepare('DELETE FROM cli_sessions WHERE room_id = ?').run(roomId);
    return Number(res.changes);
  }

  getExtensionValue<T = unknown>(
    namespace: string,
    key: string,
  ): { key: string; value: T; updated_at: string } | undefined {
    const row = plainRow<{ key: string; value_json: string; updated_at: string }>(
      this.stmt('SELECT key, value_json, updated_at FROM extension_kv WHERE namespace = ? AND key = ?').get(
        namespace,
        key,
      ),
    );
    if (!row) return undefined;
    return {
      key: row.key,
      value: safeParseJson<T>(row.value_json, null as T),
      updated_at: row.updated_at,
    };
  }

  setExtensionValue<T = unknown>(
    namespace: string,
    key: string,
    value: T,
  ): { key: string; value: T; updated_at: string } {
    const now = new Date().toISOString();
    const serialized = JSON.stringify(value === undefined ? null : value);
    this.stmt(
      `INSERT INTO extension_kv (namespace, key, value_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(namespace, key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at = excluded.updated_at`,
    ).run(namespace, key, serialized, now);
    return { key, value, updated_at: now };
  }

  deleteExtensionValue(namespace: string, key: string): boolean {
    const res = this.stmt('DELETE FROM extension_kv WHERE namespace = ? AND key = ?').run(namespace, key);
    return Number(res.changes) > 0;
  }

  listExtensionValues(namespace: string): Array<{ key: string; value: unknown; updated_at: string }> {
    const rows = plainRows<{ key: string; value_json: string; updated_at: string }>(
      this.stmt(
        'SELECT key, value_json, updated_at FROM extension_kv WHERE namespace = ? ORDER BY updated_at DESC, key ASC',
      ).all(namespace),
    );
    return rows.map((r) => ({
      key: r.key,
      value: safeParseJson<unknown>(r.value_json, null),
      updated_at: r.updated_at,
    }));
  }
}
