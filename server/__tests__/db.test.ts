import { describe, expect, it } from 'vitest';
import { openDatabase } from '../db/client.ts';
import { OfficeRepo } from '../db/repo.ts';
import { initSchemaAndSeed } from '../db/schema.ts';

describe('SQLite schema & seed', () => {
  it('initializes main room, reserved meeting room, 3 departments, and zero agents', () => {
    const { db } = openDatabase(':memory:');
    initSchemaAndSeed(db);
    const repo = new OfficeRepo(db);
    const snap = repo.getSnapshot();

    expect(snap.rooms.length).toBe(2);
    expect(snap.rooms.find((r) => r.type === 'main')?.id).toBe('room-main');
    expect(snap.rooms.find((r) => r.type === 'meeting')?.status).toBe('idle');
    expect(snap.departments.map((d) => d.name)).toEqual(['设计部', '工程部', '运营部']);
    expect(snap.agents).toEqual([]);
    db.close();
  });

  it('masks API keys in public agent payloads', () => {
    const { db } = openDatabase(':memory:');
    initSchemaAndSeed(db);
    const repo = new OfficeRepo(db);

    const created = repo.createAgent({
      name: 'API专员',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'openai_compat',
      config: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-secret-12345678' },
    });

    expect(created.config_summary.hasApiKey).toBe(true);
    expect(created.config_summary.apiKeyPreview).toBe('sk-s••••5678');
    expect(JSON.stringify(created)).not.toContain('sk-secret-12345678');
    db.close();
  });
});
