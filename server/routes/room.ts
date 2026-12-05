import fs from 'node:fs';
import { Router } from 'express';
import type { CliPermissionMode, CliPresetId, RoomStatus } from '../../shared/types.ts';
import { discoverLocalClis } from '../adapters/discover.ts';
import type { OfficeRepo } from '../db/repo.ts';
import type { OfficeHub } from '../engine/hub.ts';
import type { Orchestrator } from '../engine/orchestrator.ts';

export function createRoomRouter(
  repo: OfficeRepo,
  hub: OfficeHub,
  orchestrator?: Orchestrator,
): Router {
  const router = Router();

  router.get('/bootstrap', (_req, res) => {
    res.json(repo.getSnapshot());
  });

  router.get('/rooms', (_req, res) => {
    res.json({ rooms: repo.listRooms() });
  });

  router.post('/rooms', (req, res) => {
    const { name, topic, memberAgentIds } = req.body as {
      name?: string;
      topic?: string;
      memberAgentIds?: string[];
    };
    if (!topic || !topic.trim()) {
      res.status(400).json({ error: '会议室主题不能为空' });
      return;
    }
    const created = repo.createMeetingRoom({
      name: name?.trim(),
      topic: topic.trim(),
      memberAgentIds: Array.isArray(memberAgentIds) ? memberAgentIds : [],
    });
    hub.broadcast({ type: 'room:created', payload: created });
    res.status(201).json({ room: created });
  });

  router.patch('/rooms/:id', (req, res) => {
    const { name, topic, status, memberAgentIds } = req.body as {
      name?: string;
      topic?: string;
      status?: RoomStatus;
      memberAgentIds?: string[];
    };
    const updated = repo.updateRoom(req.params.id, { name, topic, status, memberAgentIds });
    if (!updated) {
      res.status(404).json({ error: '房间不存在' });
      return;
    }
    hub.broadcast({ type: 'room:updated', payload: updated });
    res.json({ room: updated });
  });

  router.post('/rooms/:id/conclude', async (req, res) => {
    if (!orchestrator) {
      res.status(501).json({ error: 'Orchestrator 未初始化' });
      return;
    }
    try {
      const result = await orchestrator.concludeMeetingRoom(req.params.id);
      res.json(result);
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode;
      res.status(statusCode ?? 400).json({ error: (err as Error).message });
    }
  });

  router.delete('/rooms/:id', (req, res) => {
    const ok = repo.deleteMeetingRoom(req.params.id);
    if (!ok) {
      res.status(400).json({ error: '默认主房间/会议室不可删除或房间不存在' });
      return;
    }
    hub.broadcast({ type: 'room:deleted', payload: { id: req.params.id } });
    res.json({ ok: true });
  });

  router.post('/departments', (req, res) => {
    const { name, color, description } = req.body as {
      name?: string;
      color?: string;
      description?: string;
    };
    if (!name || !name.trim()) {
      res.status(400).json({ error: '部门名称不能为空' });
      return;
    }
    try {
      const dept = repo.createDepartment({
        name: name.trim(),
        color: color || '#6366F1',
        description,
      });
      hub.broadcast({ type: 'department:created', payload: dept });
      res.status(201).json(dept);
    } catch (err) {
      res.status(400).json({ error: `创建部门失败：${(err as Error).message}` });
    }
  });

  router.patch('/departments/:id', (req, res) => {
    const { name, color, description } = req.body as {
      name?: string;
      color?: string;
      description?: string;
    };
    const updated = repo.updateDepartment(req.params.id, { name, color, description });
    if (!updated) {
      res.status(404).json({ error: '部门不存在' });
      return;
    }
    hub.broadcast({ type: 'department:updated', payload: updated });
    res.json(updated);
  });

  router.delete('/departments/:id', (req, res) => {
    const result = repo.deleteDepartment(req.params.id);
    if (!result.ok) {
      res.status(400).json({ error: result.reason || '部门不存在' });
      return;
    }
    hub.broadcast({ type: 'department:deleted', payload: { id: req.params.id } });
    res.json({ ok: true });
  });

  router.post('/demo/seed-team', (_req, res) => {
    const existing = repo.listAgentsPublic();
    if (existing.length > 0) {
      res.json({ agents: existing, seeded: false });
      return;
    }
    const created = [
      repo.createAgent({
        name: '林可',
        department_id: 'dept-design',
        color: '#E86F51',
        role_prompt: '首席视觉与交互设计师，负责海报视觉方案、组件美学与体验打磨。',
        adapter_type: 'mock',
        quota_limit: 12,
      }),
      repo.createAgent({
        name: '程墨',
        department_id: 'dept-eng',
        color: '#4A6CF7',
        role_prompt: '全栈工程架构师，负责技术可行性评估、代码落地与自动化验证。',
        adapter_type: 'mock',
        quota_limit: 15,
      }),
      repo.createAgent({
        name: '苏禾',
        department_id: 'dept-ops',
        color: '#16A37A',
        role_prompt: '增长与内容运营负责人，负责活动节奏、对外文案发布与预算ROI把控。',
        adapter_type: 'mock',
        quota_limit: 10,
      }),
    ];
    for (const ag of created) {
      hub.broadcast({ type: 'agent:created', payload: ag });
    }
    const welcome = repo.createMessage({
      room_id: 'room-main',
      sender_type: 'system',
      sender_id: 'system',
      kind: 'text',
      content:
        '已导入 3 位演示同事（设计部「林可」、工程部「程墨」、运营部「苏禾」）。试试在群里发：「请设计部和工程部一起讨论官网改版方案」，或「帮我购买一组版权插画素材」。',
    });
    hub.broadcast({ type: 'message:created', payload: welcome });
    res.status(201).json({ agents: created, seeded: true });
  });

  router.post('/local-cli/seed-team', async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      presetIds?: string[];
      workingDir?: string;
      permissionMode?: CliPermissionMode;
      departmentId?: string;
    };
    const requestedPresets = Array.isArray(body.presetIds)
      ? body.presetIds.map((x) => String(x).trim()).filter(Boolean)
      : null;
    const cleanWorkingDir = typeof body.workingDir === 'string' && body.workingDir.trim()
      ? body.workingDir.trim()
      : undefined;
    if (cleanWorkingDir) {
      let validDir = false;
      try {
        validDir = fs.statSync(cleanWorkingDir).isDirectory();
      } catch {
        validDir = false;
      }
      if (!validDir) {
        res.status(400).json({ error: `工作目录不存在或不可访问：${cleanWorkingDir}` });
        return;
      }
    }
    const cleanPermMode: CliPermissionMode | undefined =
      body.permissionMode && ['chat_only', 'read_repo', 'workspace_write'].includes(body.permissionMode)
        ? body.permissionMode
        : undefined;

    const overrides = repo.getSettings().cliPathOverrides;
    const discovered = await discoverLocalClis(overrides);
    const installed = discovered.filter((c) => {
      if (!c.installed || !c.binaryPath) return false;
      if (requestedPresets && requestedPresets.length > 0) {
        return requestedPresets.includes(c.id);
      }
      return c.id !== 'ollama';
    });
    if (installed.length === 0) {
      res.status(400).json({
        error: requestedPresets?.length
          ? '所选本地 CLI 均未检测到可用可执行文件'
          : '本机未检测到可用的 CLI，请先安装或手动添加自定义命令',
      });
      return;
    }

    const existingPresets = new Set(
      repo
        .listAgentsInternal()
        .filter((a) => a.adapter_type === 'local_cli' && a.config.cliPreset)
        .map((a) => a.config.cliPreset!),
    );

    const deptRotation = [
      { deptId: 'dept-eng', color: '#4A6CF7', role: '全栈工程架构与代码实现专员，基于本地 CLI 参与方案评审与开发交付。' },
      { deptId: 'dept-design', color: '#E86F51', role: '产品与交互设计专员，擅长梳理需求流程、文案结构与体验优化。' },
      { deptId: 'dept-ops', color: '#16A37A', role: '运营策划与质量把关专员，负责执行拆解、发布审核与风险提示。' },
    ];
    const nameById: Record<string, string> = {
      claude: 'Claude 架构师',
      codex: 'Codex 工程师',
      gemini: 'Gemini 策划',
      agy: 'Antigravity 专家',
      opencode: 'OpenCode 专员',
      kiro: 'Kiro 工程师',
      openclaw: 'OpenClaw 助理',
      qwen: 'Qwen 研发',
      aider: 'Aider 协作者',
      ollama: 'Ollama 本地模型',
      cursor: 'Cursor 工程师',
      goose: 'Goose 协作者',
      amp: 'Amp 专家',
      copilot: 'Copilot 助手',
      llm: 'LLM 助手',
    };

    const availableDepts = repo.listDepartments();
    const preferredDeptId =
      body.departmentId && availableDepts.some((d) => d.id === body.departmentId)
        ? body.departmentId
        : undefined;
    const fallbackDeptId = availableDepts[0]?.id || 'dept-eng';
    const created = [];

    for (let i = 0; i < installed.length; i++) {
      const cli = installed[i];
      if (existingPresets.has(cli.id)) continue;
      const slot = deptRotation[i % deptRotation.length];
      const deptId = preferredDeptId || (availableDepts.some((d) => d.id === slot.deptId) ? slot.deptId : fallbackDeptId);
      const agent = repo.createAgent({
        name: nameById[cli.id] || `${cli.name} 专员`,
        department_id: deptId,
        color: slot.color,
        role_prompt: slot.role,
        adapter_type: 'local_cli',
        config: {
          cliPreset: cli.id as CliPresetId,
          cliCommand: cli.binaryPath || cli.command,
          ...(cleanWorkingDir ? { workingDir: cleanWorkingDir } : {}),
          ...(cleanPermMode ? { cliPermissionMode: cleanPermMode } : {}),
          ...(cli.id === 'ollama' && cli.models?.[0] ? { model: cli.models[0] } : {}),
        },
        quota_limit: repo.getSettings().defaultQuotaLimit || 10,
      });
      created.push(agent);
      hub.broadcast({ type: 'agent:created', payload: agent });
    }

    if (created.length > 0) {
      const notice = repo.createMessage({
        room_id: 'room-main',
        sender_type: 'system',
        sender_id: 'system',
        kind: 'text',
        content: `已根据本机环境自动接入 ${created.length} 位本地 CLI 同事：${created.map((a) => `「${a.name}」`).join('、')}。无需 API Key，可直接 @他们 协作。`,
      });
      hub.broadcast({ type: 'message:created', payload: notice });
    }

    res.status(201).json({ agents: created, totalInstalled: installed.length });
  });

  return router;
}
