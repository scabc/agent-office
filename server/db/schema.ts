import type { DatabaseSync } from 'node:sqlite';
import type { AdapterType, AgentConfig } from '../../shared/types.ts';
import { plainRow, plainRows } from './client.ts';
import { defaultBaseUrlForAdapter, isSafeStoredKeyTargetUrl, type SecretsStore } from './secrets.ts';
import { DEFAULT_SETTINGS } from './settings.ts';

export const CURRENT_SCHEMA_VERSION = 8;

function ensureColumn(db: DatabaseSync, table: string, column: string, ddlType: string): void {
  const cols = plainRows<{ name: string }>(db.prepare(`PRAGMA table_info(${table})`).all());
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddlType}`);
  }
}

export function initSchemaAndSeed(db: DatabaseSync, secrets?: SecretsStore): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('main', 'meeting')),
      parent_room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
      topic TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'idle', 'archived')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL,
      floor_zone_order INTEGER NOT NULL DEFAULT 0,
      description TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
      avatar_seed TEXT NOT NULL,
      color TEXT NOT NULL,
      role_prompt TEXT NOT NULL DEFAULT '',
      adapter_type TEXT NOT NULL,
      adapter_config_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'thinking', 'working', 'waiting_approval', 'offline')),
      quota_limit REAL NOT NULL DEFAULT 10.0,
      quota_used REAL NOT NULL DEFAULT 0.0,
      desk_slot INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- Reserved for v2 sub-room (meeting room) collaboration
    CREATE TABLE IF NOT EXISTS room_members (
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (room_id, agent_id)
    );

    CREATE TABLE IF NOT EXISTS discussions (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      trigger_message_id TEXT NOT NULL,
      participant_agent_ids_json TEXT NOT NULL DEFAULT '[]',
      summary TEXT NOT NULL DEFAULT '',
      turn_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'stopped')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      sender_type TEXT NOT NULL CHECK (sender_type IN ('user', 'agent', 'system')),
      sender_id TEXT NOT NULL,
      reply_to_id TEXT,
      discussion_id TEXT REFERENCES discussions(id) ON DELETE SET NULL,
      kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'task_card', 'approval_card')),
      content TEXT NOT NULL,
      mentions_json TEXT NOT NULL DEFAULT '[]',
      metadata_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS approval_requests (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      action_name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('spend', 'irreversible')),
      estimated_cost REAL NOT NULL DEFAULT 0.0,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'failed')),
      result_json TEXT,
      decided_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL DEFAULT 'room-main' REFERENCES rooms(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'review', 'done')),
      priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
      assignee_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
      department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
      source_message_id TEXT,
      deliverable_summary TEXT,
      active_run_id TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS commission_deliveries (
      receipt_id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      evidence TEXT NOT NULL,
      requested_changes TEXT,
      decision TEXT CHECK (decision IN ('accept', 'revise')),
      review_note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_commission_deliveries_task ON commission_deliveries(task_id, created_at);

    CREATE TABLE IF NOT EXISTS commission_review_attempts (
      run_id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      receipt_id TEXT NOT NULL REFERENCES commission_deliveries(receipt_id) ON DELETE CASCADE,
      reviewer_agent_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('running','reported','blocked')),
      report TEXT, error TEXT, created_at TEXT NOT NULL, finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_commission_review_version ON commission_review_attempts(task_id, receipt_id);
    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL DEFAULT 'company' CHECK (scope IN ('company', 'department', 'agent')),
      department_id TEXT REFERENCES departments(id) ON DELETE CASCADE,
      agent_id TEXT REFERENCES agents(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'fact' CHECK (category IN ('decision', 'guideline', 'fact', 'preference')),
      content TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 1,
      source_message_id TEXT,
      source_room_id TEXT,
      superseded_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_messages_room_created ON messages(room_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_id);
    CREATE INDEX IF NOT EXISTS idx_messages_discussion ON messages(discussion_id);
    CREATE INDEX IF NOT EXISTS idx_approvals_status ON approval_requests(status, agent_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_room_status ON tasks(room_id, status);
    CREATE INDEX IF NOT EXISTS idx_tasks_assignee_open ON tasks(assignee_agent_id, status, created_at DESC) WHERE status != 'done';
    CREATE INDEX IF NOT EXISTS idx_memories_scope_pinned ON memories(scope, pinned);

    CREATE TABLE IF NOT EXISTS cli_sessions (
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      cli_preset TEXT NOT NULL,
      session_id TEXT NOT NULL,
      model TEXT,
      working_dir TEXT,
      turn_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (room_id, agent_id)
    );

    CREATE TABLE IF NOT EXISTS extension_kv (
      namespace TEXT NOT NULL,
      key TEXT NOT NULL,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (namespace, key)
    );
  `);

  // Idempotent column migrations for existing v3 databases
  ensureColumn(db, 'tasks', 'active_run_id', 'TEXT');
  ensureColumn(db, 'tasks', 'last_error', 'TEXT');
  ensureColumn(db, 'tasks', 'requires_images', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'tasks', 'auto_review', 'INTEGER NOT NULL DEFAULT 0');
  for (const col of ['reviewer_agent_id', 'relay_state', 'relay_receipt_id', 'relay_report']) ensureColumn(db, 'tasks', col, 'TEXT');
  ensureColumn(db, 'tasks', 'clarification_options', 'TEXT');
  ensureColumn(db, 'tasks', 'clarification_reply', 'TEXT');
  for (const key of ['acceptance', 'receipt_message_id', 'waiting_for', 'revision_feedback', 'handoff_note']) {
    ensureColumn(db, 'tasks', key, 'TEXT');
  }
  db.exec(`INSERT OR IGNORE INTO commission_deliveries (receipt_id, task_id, evidence, requested_changes, decision, review_note, created_at)
    SELECT receipt_message_id, id, deliverable_summary, NULL,
      CASE WHEN status = 'done' THEN 'accept' WHEN revision_feedback IS NOT NULL THEN 'revise' ELSE NULL END,
      revision_feedback, updated_at FROM tasks
    WHERE acceptance IS NOT NULL AND receipt_message_id IS NOT NULL AND deliverable_summary IS NOT NULL
      AND waiting_for IS NULL AND (status IN ('review', 'done') OR revision_feedback IS NOT NULL);`);
  ensureColumn(db, 'commission_deliveries', 'images_json', 'TEXT');
  ensureColumn(db, 'commission_deliveries', 'pins_json', 'TEXT');
  ensureColumn(db, 'commission_deliveries', 'origin', "TEXT NOT NULL DEFAULT 'agent'");
  db.exec(`CREATE TABLE IF NOT EXISTS commission_references (
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    attachment_id TEXT NOT NULL,
    PRIMARY KEY (task_id, attachment_id)
  );`);
  ensureColumn(db, 'memories', 'source_room_id', 'TEXT');
  ensureColumn(db, 'memories', 'superseded_by', 'TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_active_run ON tasks(active_run_id);');

  const now = new Date().toISOString();
  const upsertVersion = db.prepare(
    'INSERT OR IGNORE INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)',
  );
  upsertVersion.run(1, 'base_schema', now);
  upsertVersion.run(2, 'settings_and_secrets_separation', now);
  upsertVersion.run(3, 'memories_tasks_rooms_and_brain', now);
  upsertVersion.run(4, 'durable_runs_and_auditable_memory', now);
  upsertVersion.run(5, 'cli_session_persistence', now);
  upsertVersion.run(6, 'extension_kv_and_capability_spi', now);
  upsertVersion.run(7, 'working_desk_deliveries_and_review', now);
  db.exec(`INSERT OR IGNORE INTO commission_review_attempts
    (run_id, task_id, receipt_id, reviewer_agent_id, status, report, created_at, finished_at)
    SELECT 'legacy-' || t.relay_receipt_id, t.id, t.relay_receipt_id, t.reviewer_agent_id,
      'reported', t.relay_report, t.updated_at, t.updated_at FROM tasks t
    JOIN commission_deliveries d ON d.task_id=t.id AND d.receipt_id=t.relay_receipt_id
    WHERE t.relay_state = 'reported' AND t.relay_report IS NOT NULL AND t.reviewer_agent_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM commission_review_attempts a WHERE a.task_id = t.id AND a.receipt_id = t.relay_receipt_id);`);
  upsertVersion.run(8, 'version_bound_review_attempts', now);

  // Seed default rooms and departments if empty
  const countRow = plainRow<{ cnt: number }>(
    db.prepare('SELECT COUNT(*) AS cnt FROM rooms').get(),
  );
  if (!countRow || countRow.cnt === 0) {
    const insertRoom = db.prepare(
      'INSERT INTO rooms (id, name, type, parent_room_id, topic, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    insertRoom.run('room-main', DEFAULT_SETTINGS.roomName, 'main', null, '全员开放协作主群', 'active', now);
    insertRoom.run(
      'room-meeting-a',
      '玻璃会议室 A',
      'meeting',
      'room-main',
      '玻璃会议室（当前空闲）',
      'idle',
      now,
    );

    const insertDept = db.prepare(
      'INSERT INTO departments (id, name, color, floor_zone_order, description, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insertDept.run('dept-design', '设计部', '#E86F51', 0, '视觉、品牌与用户体验设计', now);
    insertDept.run('dept-eng', '工程部', '#4A6CF7', 1, '架构、开发、测试与本地工程', now);
    insertDept.run('dept-ops', '运营部', '#16A37A', 2, '增长策略、内容运营与数据分析', now);
  }

  // Seed default settings keys (only if missing)
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)',
  );
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(k, JSON.stringify(v), now);
  }

  // Migrate any legacy plaintext apiKey inside agents.adapter_config_json into secrets.json
  migrateLegacyAgentKeys(db, secrets);
}

export function migrateLegacyAgentKeys(db: DatabaseSync, secrets?: SecretsStore): void {
  const rows = plainRows<{ id: string; adapter_type: AdapterType; adapter_config_json: string }>(
    db.prepare('SELECT id, adapter_type, adapter_config_json FROM agents').all(),
  );
  const updateStmt = db.prepare('UPDATE agents SET adapter_config_json = ? WHERE id = ?');

  for (const row of rows) {
    try {
      const cfg = JSON.parse(row.adapter_config_json || '{}') as AgentConfig;
      const boundUrl = cfg.baseUrl?.trim() || defaultBaseUrlForAdapter(row.adapter_type, cfg.baseUrl);
      if ('apiKey' in cfg) {
        if (typeof cfg.apiKey === 'string' && cfg.apiKey.trim() && secrets) {
          secrets.setAgentKey(row.id, cfg.apiKey.trim(), boundUrl);
        }
        delete cfg.apiKey;
        updateStmt.run(JSON.stringify(cfg), row.id);
      } else if (
        secrets &&
        secrets.getAgentKey(row.id) &&
        isSafeStoredKeyTargetUrl(
          boundUrl,
          defaultBaseUrlForAdapter(row.adapter_type, cfg.baseUrl) || '',
          undefined,
          { allowLoopback: false },
        )
      ) {
        secrets.backfillAgentKeyOrigin(row.id, boundUrl);
      }
    } catch {
      // ignore malformed JSON
    }
  }
}
