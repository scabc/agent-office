import { Router } from 'express';
import type { ProviderId } from '../../shared/types.ts';
import { getAdapter } from '../adapters/index.ts';
import type { AgentInternal, OfficeRepo } from '../db/repo.ts';
import { ALL_PROVIDER_IDS, isSafeStoredKeyTargetUrl, PROVIDER_META } from '../db/secrets.ts';
import { SettingsValidationError, validateSettingsPatch } from '../db/settings.ts';
import type { BrainEngine } from '../engine/brain.ts';
import type { OfficeHub } from '../engine/hub.ts';
import type { EventLogger } from '../engine/logger.ts';

function isValidProvider(raw: string): raw is ProviderId {
  return (ALL_PROVIDER_IDS as string[]).includes(raw);
}

export function createSettingsRouter(
  repo: OfficeRepo,
  hub: OfficeHub,
  logger: EventLogger,
  brain?: BrainEngine,
): Router {
  const router = Router();

  router.get('/brain/status', (_req, res) => {
    if (!brain) {
      res.status(501).json({ error: 'BrainEngine 未启用' });
      return;
    }
    res.json(brain.getStatus());
  });

  router.post('/brain/test', async (_req, res) => {
    if (!brain) {
      res.status(501).json({ error: 'BrainEngine 未启用' });
      return;
    }
    const result = await brain.testConnection();
    res.json(result);
  });

  router.get('/settings', (_req, res) => {
    res.json({ settings: repo.getSettings() });
  });

  router.patch('/settings', (req, res) => {
    try {
      const current = repo.getSettings();
      const patch = validateSettingsPatch(req.body, current, {
        hasPasswordHash: Boolean(repo.secrets.getPasswordHash()),
      });
      const updated = repo.updateSettings(patch);
      hub.broadcast({ type: 'settings:updated', payload: updated });

      if (patch.roomName) {
        const mainRoom = repo.getMainRoom();
        if (mainRoom) {
          hub.broadcast({ type: 'room:updated', payload: mainRoom });
        }
      }

      logger.log('settings.updated', { keys: Object.keys(patch) });
      res.json({ settings: updated });
    } catch (err) {
      if (err instanceof SettingsValidationError) {
        res.status(400).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.get('/secrets/providers', (_req, res) => {
    res.json({ providers: repo.secrets.listProviderKeyInfos() });
  });

  router.put('/secrets/providers/:provider', (req, res) => {
    const provider = req.params.provider;
    if (!isValidProvider(provider)) {
      res.status(400).json({ error: `未知服务商：${provider}` });
      return;
    }
    const { apiKey, baseUrl } = req.body as { apiKey?: string; baseUrl?: string };
    if (typeof apiKey !== 'string' || !apiKey.trim()) {
      res.status(400).json({ error: 'API Key 不能为空' });
      return;
    }

    const affectedAgentIds = repo.listAgentIdsForProvider(provider);
    const info = repo.secrets.setProviderKey(provider, apiKey, affectedAgentIds, baseUrl);
    for (const id of affectedAgentIds) {
      const pub = repo.getAgentPublic(id);
      if (pub) hub.broadcast({ type: 'agent:updated', payload: pub });
    }
    logger.log('secrets.provider_updated', { provider, affectedAgents: affectedAgentIds.length });
    res.json({ provider: info });
  });

  router.delete('/secrets/providers/:provider', (req, res) => {
    const provider = req.params.provider;
    if (!isValidProvider(provider)) {
      res.status(400).json({ error: `未知服务商：${provider}` });
      return;
    }
    const affectedAgentIds = repo.listAgentIdsForProvider(provider);
    repo.secrets.deleteProviderKey(provider, affectedAgentIds);
    for (const id of affectedAgentIds) {
      const pub = repo.getAgentPublic(id);
      if (pub) hub.broadcast({ type: 'agent:updated', payload: pub });
    }
    logger.log('secrets.provider_deleted', { provider, affectedAgents: affectedAgentIds.length });
    res.json({ ok: true, providers: repo.secrets.listProviderKeyInfos() });
  });

  router.post('/secrets/providers/:provider/test', async (req, res) => {
    const provider = req.params.provider;
    if (!isValidProvider(provider)) {
      res.status(400).json({ ok: false, message: `未知服务商：${provider}` });
      return;
    }

    const { baseUrl, apiKey } = (req.body || {}) as { baseUrl?: string; apiKey?: string };
    const meta = PROVIDER_META[provider];
    const usedStoredKey = !apiKey?.trim();
    const effectiveKey = apiKey?.trim() || repo.secrets.getProviderKey(provider);

    if (!effectiveKey && provider !== 'custom') {
      res.json({ ok: false, message: `${meta.label} 尚未配置 API Key` });
      return;
    }

    if (usedStoredKey && effectiveKey && baseUrl?.trim()) {
      const isAllowedCustom =
        provider === 'custom' && Boolean(repo.secrets.resolveProviderKeyForUrl('custom', baseUrl));
      const isAllowedOfficial =
        provider !== 'custom' &&
        isSafeStoredKeyTargetUrl(baseUrl, meta.defaultBaseUrl, undefined, { allowLoopback: true });
      if (!isAllowedCustom && !isAllowedOfficial) {
        res.status(400).json({
          ok: false,
          message: '拒绝将已保存的密钥发送至非绑定或非官方测试地址，请改用已绑定地址或显式输入测试密钥',
        });
        return;
      }
    }

    const adapter = getAdapter(meta.adapterType);
    const dummy: AgentInternal = {
      id: `probe-${provider}`,
      name: `Probe-${provider}`,
      department_id: 'dept-eng',
      avatar_seed: provider,
      color: '#5B8DEF',
      role_prompt: '',
      adapter_type: meta.adapterType,
      config: {
        baseUrl: baseUrl?.trim() || meta.defaultBaseUrl,
        apiKey: effectiveKey,
      },
      status: 'idle',
      quota_limit: 10,
      quota_used: 0,
      desk_slot: 0,
      created_at: new Date().toISOString(),
    };

    const result = adapter.healthCheck
      ? await adapter.healthCheck(dummy)
      : { ok: false, message: '该适配器不支持连接测试' };
    logger.log('secrets.provider_tested', { provider, ok: result.ok });
    res.json(result);
  });

  return router;
}
