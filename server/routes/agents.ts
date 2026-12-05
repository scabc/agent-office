import { execFile } from 'node:child_process';
import { Router } from 'express';
import type { AdapterType, AgentConfig, AgentStatus } from '../../shared/types.ts';
import { getCliDriverSpec } from '../adapters/cliDrivers.ts';
import { probeCliModels } from '../adapters/cliModels.ts';
import { discoverLocalClis } from '../adapters/discover.ts';
import { getAdapter, hasAdapter } from '../adapters/index.ts';
import type { AgentInternal, OfficeRepo } from '../db/repo.ts';
import { inferProviderId, isSafeStoredKeyTargetUrl, PROVIDER_META } from '../db/secrets.ts';
import type { OfficeHub } from '../engine/hub.ts';
import type { Orchestrator } from '../engine/orchestrator.ts';

export function createAgentsRouter(
  repo: OfficeRepo,
  hub: OfficeHub,
  orchestrator: Orchestrator,
): Router {
  const router = Router();

  router.get('/adapters/discover', async (req, res) => {
    const overrides = repo.getSettings().cliPathOverrides;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const clis = await discoverLocalClis(overrides, { forceRefresh });
    res.json({ clis });
  });

  router.get('/adapters/models', async (req, res) => {
    const preset = String(req.query.preset || '').trim();
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const result = await probeCliModels(preset, {
      overrides: repo.getSettings().cliPathOverrides,
      forceRefresh,
    });
    res.json(result);
  });

  router.post('/adapters/auth/launch', (req, res) => {
    const preset = String((req.body as { preset?: string } | undefined)?.preset || '').trim();
    const driver = getCliDriverSpec(preset);
    if (!driver || !driver.loginCommand) {
      res.status(400).json({
        ok: false,
        error: '该 CLI 暂不支持终端一键登录，请参考环境变量或客户端登录提示',
      });
      return;
    }
    const command = driver.loginCommand;
    if (process.env.AGENT_OFFICE_DISABLE_TERMINAL_LAUNCH === '1' || process.platform !== 'darwin') {
      res.json({
        ok: true,
        launched: false,
        command,
        message: '请复制该命令到本地终端执行',
      });
      return;
    }

    execFile(
      'osascript',
      [
        '-e',
        'on run argv',
        '-e',
        'tell application "Terminal"',
        '-e',
        'activate',
        '-e',
        'do script (item 1 of argv)',
        '-e',
        'end tell',
        '-e',
        'end run',
        '--',
        command,
      ],
      { timeout: 5000 },
      (err) => {
        if (err) {
          res.json({
            ok: true,
            launched: false,
            command,
            message: `未能自动拉起终端，请手动复制执行：${command}`,
          });
          return;
        }
        res.json({
          ok: true,
          launched: true,
          command,
          message: `已在 macOS 终端打开：${command}`,
        });
      },
    );
  });

  router.post('/agents/test', async (req, res) => {
    const { adapter_type, config, liveProbe } = req.body as {
      adapter_type?: AdapterType;
      config?: AgentConfig;
      liveProbe?: boolean;
    };
    if (!adapter_type) {
      res.status(400).json({ ok: false, message: '缺少适配器类型' });
      return;
    }
    if (!hasAdapter(adapter_type)) {
      res.status(400).json({ ok: false, message: `不支持的适配器类型：${adapter_type}` });
      return;
    }
    const adapter = getAdapter(adapter_type);
    const hasExplicitKey = Boolean(config?.apiKey?.trim());
    const inferredProv = inferProviderId(adapter_type, config?.baseUrl);
    const hasAnyStoredProviderKey = Boolean(inferredProv && repo.secrets.getProviderKey(inferredProv));
    const resolvedKey =
      config?.apiKey?.trim() ||
      repo.secrets.resolveAgentKey('test-probe', adapter_type, config?.baseUrl);
    if (
      !hasExplicitKey &&
      (resolvedKey || hasAnyStoredProviderKey) &&
      config?.baseUrl?.trim() &&
      (adapter_type === 'anthropic' || adapter_type === 'gemini' || adapter_type === 'openai_compat')
    ) {
      const defaultRef =
        adapter_type === 'anthropic'
          ? PROVIDER_META.anthropic.defaultBaseUrl
          : adapter_type === 'gemini'
            ? PROVIDER_META.gemini.defaultBaseUrl
            : PROVIDER_META.openai.defaultBaseUrl;
      if (!isSafeStoredKeyTargetUrl(config.baseUrl, defaultRef, undefined, { allowLoopback: false })) {
        res.status(400).json({
          ok: false,
          message: '拒绝将已保存的密钥发送至非官方或非本机测试地址，请显式填写该端点的独立 Key',
        });
        return;
      }
    }
    const overrides = repo.getSettings().cliPathOverrides;
    const cliPreset = config?.cliPreset;
    const cliCommand =
      (cliPreset && cliPreset !== 'custom' ? overrides[cliPreset] : undefined) || config?.cliCommand;

    const dummy: AgentInternal = {
      id: 'test-probe',
      name: 'TestProbe',
      department_id: 'dept-eng',
      avatar_seed: 'test',
      color: '#4A6CF7',
      role_prompt: '',
      adapter_type,
      config: {
        ...(config || {}),
        ...(resolvedKey ? { apiKey: resolvedKey } : {}),
        ...(cliCommand ? { cliCommand } : {}),
      },
      status: 'idle',
      quota_limit: 10,
      quota_used: 0,
      desk_slot: 0,
      created_at: new Date().toISOString(),
    };
    if (!adapter.healthCheck) {
      res.json({ ok: true, message: '该适配器类型已预留' });
      return;
    }
    const result = await adapter.healthCheck(dummy, overrides, { liveProbe: Boolean(liveProbe) });
    res.json(result);
  });

  router.post('/agents', (req, res) => {
    const { name, department_id, color, role_prompt, adapter_type, config, quota_limit } = req.body as {
      name?: string;
      department_id?: string;
      color?: string;
      role_prompt?: string;
      adapter_type?: AdapterType;
      config?: AgentConfig;
      quota_limit?: number;
    };
    if (!name || !name.trim()) {
      res.status(400).json({ error: 'Agent 名称不能为空' });
      return;
    }
    if (!department_id || !repo.getDepartmentById(department_id)) {
      res.status(400).json({ error: '请选择有效的部门' });
      return;
    }
    if (!adapter_type) {
      res.status(400).json({ error: '请选择适配器类型' });
      return;
    }
    if (!hasAdapter(adapter_type)) {
      res.status(400).json({ error: `不支持的适配器类型：${adapter_type}` });
      return;
    }

    const defaultQuota = repo.getSettings().defaultQuotaLimit;
    const created = repo.createAgent({
      name: name.trim(),
      department_id,
      color: color || '#4A6CF7',
      role_prompt: role_prompt || '',
      adapter_type,
      config: config || {},
      quota_limit: typeof quota_limit === 'number' && quota_limit > 0 ? quota_limit : defaultQuota,
    });
    hub.broadcast({ type: 'agent:created', payload: created });
    res.status(201).json(created);
  });

  router.patch('/agents/:id', (req, res) => {
    const { name, department_id, color, role_prompt, adapter_type, config, status, quota_limit } =
      req.body as {
        name?: string;
        department_id?: string;
        color?: string;
        role_prompt?: string;
        adapter_type?: AdapterType;
        config?: AgentConfig;
        status?: AgentStatus;
        quota_limit?: number;
      };
    if (adapter_type !== undefined && !hasAdapter(adapter_type)) {
      res.status(400).json({ error: `不支持的适配器类型：${adapter_type}` });
      return;
    }
    if (department_id !== undefined && !repo.getDepartmentById(department_id)) {
      res.status(400).json({ error: '目标部门不存在' });
      return;
    }
    if (quota_limit !== undefined && (typeof quota_limit !== 'number' || !Number.isFinite(quota_limit) || quota_limit < 0)) {
      res.status(400).json({ error: '配额上限必须为非负数字' });
      return;
    }
    const updated = repo.updateAgent(req.params.id, {
      name,
      department_id,
      color,
      role_prompt,
      adapter_type,
      config,
      status,
      quota_limit,
    });
    if (!updated) {
      res.status(404).json({ error: 'Agent 不存在' });
      return;
    }
    if (config !== undefined || adapter_type !== undefined) {
      orchestrator.bumpSessionGeneration(undefined, updated.id);
    }
    hub.broadcast({ type: 'agent:updated', payload: updated });
    if (quota_limit !== undefined) {
      hub.broadcast({
        type: 'agent:quota_updated',
        payload: {
          agentId: updated.id,
          quota_used: updated.quota_used,
          quota_limit: updated.quota_limit,
        },
      });
    }
    if (status) {
      hub.broadcast({
        type: 'agent:status_changed',
        payload: { agentId: updated.id, status: updated.status },
      });
    }
    res.json(updated);
  });

  router.post('/agents/:id/abort', (req, res) => {
    const existing = repo.getAgentPublic(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Agent 不存在' });
      return;
    }
    const aborted = orchestrator.abortAgentTurn(req.params.id);
    res.json({ ok: true, aborted });
  });

  router.post('/agents/:id/reset-quota', (req, res) => {
    const updated = repo.resetAgentQuotaUsed(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Agent 不存在' });
      return;
    }
    hub.broadcast({ type: 'agent:updated', payload: updated });
    hub.broadcast({
      type: 'agent:quota_updated',
      payload: {
        agentId: updated.id,
        quota_used: updated.quota_used,
        quota_limit: updated.quota_limit,
      },
    });
    res.json({ agent: updated });
  });

  router.get('/agents/:id/session', (req, res) => {
    const agent = repo.getAgentInternal(req.params.id);
    if (!agent) {
      res.status(404).json({ error: 'Agent 不存在' });
      return;
    }
    const roomId = String(req.query.room_id || 'room-main').trim() || 'room-main';
    const driver = getCliDriverSpec(agent.config.cliPreset);
    const session = repo.getCliSession(roomId, agent.id) ?? null;
    res.json({
      session,
      supportsSessionResume: Boolean(driver?.supportsSessionResume),
    });
  });

  router.delete('/agents/:id/session', (req, res) => {
    const agent = repo.getAgentInternal(req.params.id);
    if (!agent) {
      res.status(404).json({ error: 'Agent 不存在' });
      return;
    }
    const roomId = typeof req.query.room_id === 'string' ? req.query.room_id.trim() : '';
    orchestrator.bumpSessionGeneration(roomId || undefined, agent.id);
    const cleared = roomId
      ? repo.clearCliSession(roomId, agent.id)
        ? 1
        : 0
      : repo.clearAllCliSessionsForAgent(agent.id);
    res.json({ ok: true, cleared });
  });

  router.post('/agents/:id/probe', async (req, res) => {
    const agent = repo.getAgentInternal(req.params.id);
    if (!agent) {
      res.status(404).json({ error: 'Agent 不存在' });
      return;
    }
    const liveProbe = Boolean((req.body as { liveProbe?: boolean } | undefined)?.liveProbe);
    const adapter = getAdapter(agent.adapter_type);
    if (!adapter.healthCheck) {
      res.json({ ok: true, message: '该适配器类型已预留' });
      return;
    }
    const result = await adapter.healthCheck(agent, repo.getSettings().cliPathOverrides, {
      liveProbe,
    });
    res.json(result);
  });

  router.delete('/agents/:id', (req, res) => {
    const ok = repo.deleteAgent(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Agent 不存在' });
      return;
    }
    hub.broadcast({ type: 'agent:deleted', payload: { id: req.params.id } });
    res.json({ ok: true });
  });

  return router;
}
