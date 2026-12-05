import { Router } from 'express';
import type { MemoryCategory, MemoryScope } from '../../shared/types.ts';
import type { OfficeRepo } from '../db/repo.ts';
import type { BrainEngine } from '../engine/brain.ts';
import type { OfficeHub } from '../engine/hub.ts';

const VALID_SCOPES = new Set<MemoryScope>(['company', 'department', 'agent']);
const VALID_CATS = new Set<MemoryCategory>(['decision', 'guideline', 'fact', 'preference']);

export function createMemoriesRouter(
  repo: OfficeRepo,
  hub: OfficeHub,
  brain: BrainEngine,
): Router {
  const router = Router();

  router.get('/memories', (req, res) => {
    const scopeRaw = typeof req.query.scope === 'string' ? req.query.scope : undefined;
    const scope = scopeRaw && VALID_SCOPES.has(scopeRaw as MemoryScope) ? (scopeRaw as MemoryScope) : undefined;
    res.json({ memories: repo.listMemories({ scope }) });
  });

  router.post('/memories', (req, res) => {
    const { scope, department_id, agent_id, category, content, pinned, source_message_id } = req.body as {
      scope?: MemoryScope;
      department_id?: string | null;
      agent_id?: string | null;
      category?: MemoryCategory;
      content?: string;
      pinned?: boolean;
      source_message_id?: string | null;
    };
    if (!content || !content.trim()) {
      res.status(400).json({ error: '记忆内容不能为空' });
      return;
    }
    const resolvedScope = scope && VALID_SCOPES.has(scope) ? scope : 'company';
    if (resolvedScope === 'department') {
      if (!department_id || !repo.getDepartmentById(department_id)) {
        res.status(400).json({ error: '部门级记忆必须指定有效的目标部门' });
        return;
      }
    }
    if (resolvedScope === 'agent') {
      if (!agent_id || !repo.getAgentPublic(agent_id)) {
        res.status(400).json({ error: '个人级记忆必须指定有效的目标成员' });
        return;
      }
    }

    const created = repo.createMemory({
      scope: resolvedScope,
      department_id: resolvedScope === 'department' ? department_id ?? null : null,
      agent_id: resolvedScope === 'agent' ? agent_id ?? null : null,
      category: category && VALID_CATS.has(category) ? category : 'fact',
      content: content.trim(),
      pinned: pinned ?? true,
      source_message_id: source_message_id ?? null,
    });
    hub.broadcast({ type: 'memory:created', payload: created });
    res.status(201).json({ memory: created });
  });

  router.patch('/memories/:id', (req, res) => {
    const body = req.body as Partial<{
      content: string;
      category: MemoryCategory;
      pinned: boolean;
      superseded_by: string | null;
    }>;
    if (body.category !== undefined && !VALID_CATS.has(body.category)) {
      res.status(400).json({ error: '无效的记忆分类' });
      return;
    }
    const updated = repo.updateMemory(req.params.id, body);
    if (!updated) {
      res.status(404).json({ error: '记忆条目不存在' });
      return;
    }
    hub.broadcast({ type: 'memory:updated', payload: updated });
    res.json({ memory: updated });
  });

  router.delete('/memories/:id', (req, res) => {
    const ok = repo.deleteMemory(req.params.id);
    if (!ok) {
      res.status(404).json({ error: '记忆条目不存在' });
      return;
    }
    hub.broadcast({ type: 'memory:deleted', payload: { id: req.params.id } });
    res.json({ ok: true });
  });

  router.post('/memories/extract', async (req, res) => {
    const roomId =
      typeof (req.body as { roomId?: string } | undefined)?.roomId === 'string'
        ? (req.body as { roomId: string }).roomId
        : 'room-main';
    const messages = repo.listMessages(roomId, 40);
    const agents = repo.listAgentsInternal();
    const extracted = await brain.extractMemories(messages, agents);

    const existingContents = new Set(repo.listMemories().map((m) => m.content.trim()));
    const created = [];
    for (const item of extracted) {
      if (existingContents.has(item.content.trim())) continue;
      existingContents.add(item.content.trim());
      const mem = repo.createMemory({
        scope: 'company',
        category: item.category,
        content: item.content,
        pinned: false,
        source_room_id: roomId,
      });
      hub.broadcast({ type: 'memory:created', payload: mem });
      created.push(mem);
    }

    res.json({
      created,
      mode: brain.getStatus().mode,
    });
  });

  return router;
}
