import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AdapterType, ProviderId, ProviderKeyInfo } from '../../shared/types.ts';

export const PROVIDER_META: Record<
  ProviderId,
  { label: string; defaultBaseUrl: string; adapterType: AdapterType }
> = {
  openai: { label: 'OpenAI', defaultBaseUrl: 'https://api.openai.com/v1', adapterType: 'openai_compat' },
  deepseek: { label: 'DeepSeek', defaultBaseUrl: 'https://api.deepseek.com/v1', adapterType: 'openai_compat' },
  openrouter: { label: 'OpenRouter', defaultBaseUrl: 'https://openrouter.ai/api/v1', adapterType: 'openai_compat' },
  anthropic: { label: 'Anthropic Claude', defaultBaseUrl: 'https://api.anthropic.com', adapterType: 'anthropic' },
  gemini: {
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    adapterType: 'gemini',
  },
  custom: {
    label: '自定义 OpenAI 兼容端点',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    adapterType: 'openai_compat',
  },
};

export const ALL_PROVIDER_IDS: ProviderId[] = [
  'openai',
  'deepseek',
  'openrouter',
  'anthropic',
  'gemini',
  'custom',
];

interface SecretsFileShape {
  providers: Partial<Record<ProviderId, { apiKey: string; boundOrigin?: string; updatedAt: string }>>;
  agentKeys: Record<string, { apiKey: string; boundOrigin?: string; updatedAt: string }>;
  auth: {
    passwordHash?: string;
    sessionSecret: string;
    sessionEpoch: number;
  };
}

export function normalizeUrlOrigin(rawUrl?: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isLoopbackOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  } catch {
    return false;
  }
}

export function defaultBaseUrlForAdapter(adapterType: AdapterType, baseUrl?: string): string | undefined {
  const provider = inferProviderId(adapterType, baseUrl);
  if (provider && provider !== 'custom') {
    return PROVIDER_META[provider].defaultBaseUrl;
  }
  if (adapterType === 'anthropic') return PROVIDER_META.anthropic.defaultBaseUrl;
  if (adapterType === 'gemini') return PROVIDER_META.gemini.defaultBaseUrl;
  if (adapterType === 'openai_compat') return PROVIDER_META.openai.defaultBaseUrl;
  return undefined;
}

export function maskSecretKey(key?: string): string | undefined {
  if (!key || !key.trim()) return undefined;
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function inferProviderId(adapterType: AdapterType, baseUrl?: string): ProviderId | null {
  if (adapterType === 'anthropic') return 'anthropic';
  if (adapterType === 'gemini') return 'gemini';
  if (adapterType === 'openai_compat') {
    const url = (baseUrl || '').toLowerCase();
    if (!url || url.includes('api.openai.com')) return 'openai';
    if (url.includes('deepseek')) return 'deepseek';
    if (url.includes('openrouter')) return 'openrouter';
    return 'custom';
  }
  return null;
}

export function isSafeStoredKeyTargetUrl(
  targetUrl: string | undefined,
  officialDefaultUrl: string,
  extraAllowedUrl?: string,
  opts?: { allowLoopback?: boolean },
): boolean {
  if (!targetUrl || !targetUrl.trim()) return true;
  let parsed: URL;
  try {
    parsed = new URL(targetUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (opts?.allowLoopback !== false) {
    const host = parsed.hostname.toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost' || host === '[::1]') return true;
  }
  try {
    if (parsed.origin === new URL(officialDefaultUrl).origin) return true;
  } catch {
    // ignore
  }
  if (extraAllowedUrl && extraAllowedUrl.trim()) {
    try {
      if (parsed.origin === new URL(extraAllowedUrl.trim()).origin) return true;
    } catch {
      // ignore
    }
  }
  return false;
}

export class SecretsStore {
  private readonly filePath: string | null;
  private data: SecretsFileShape;
  public corrupted = false;

  constructor(dataDir: string) {
    if (dataDir === ':memory:') {
      this.filePath = null;
      this.data = this.defaultShape();
      return;
    }
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'secrets.json');
    this.data = this.loadFromDisk();
  }

  private defaultShape(): SecretsFileShape {
    return {
      providers: {},
      agentKeys: {},
      auth: {
        sessionSecret: crypto.randomBytes(32).toString('hex'),
        sessionEpoch: 1,
      },
    };
  }

  private loadFromDisk(): SecretsFileShape {
    if (!this.filePath || !fs.existsSync(this.filePath)) {
      const fresh = this.defaultShape();
      this.persist(fresh);
      return fresh;
    }
    try {
      // Ensure 0600 permissions on existing file
      fs.chmodSync(this.filePath, 0o600);
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<SecretsFileShape>;
      return {
        providers: parsed.providers || {},
        agentKeys: parsed.agentKeys || {},
        auth: {
          passwordHash: parsed.auth?.passwordHash,
          sessionSecret: parsed.auth?.sessionSecret || crypto.randomBytes(32).toString('hex'),
          sessionEpoch: typeof parsed.auth?.sessionEpoch === 'number' ? parsed.auth.sessionEpoch : 1,
        },
      };
    } catch {
      // Fail closed: preserve corrupted secrets.json untouched so password/auth never silently resets open
      this.corrupted = true;
      try {
        const corruptCopy = `${this.filePath}.corrupt-${Date.now()}`;
        if (!fs.existsSync(corruptCopy)) {
          fs.copyFileSync(this.filePath, corruptCopy);
        }
      } catch {
        // ignore backup copy errors
      }
      return this.defaultShape();
    }
  }

  private persist(next: SecretsFileShape = this.data): void {
    this.data = next;
    if (!this.filePath || this.corrupted) return;
    const tmpPath = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.chmodSync(tmpPath, 0o600);
    fs.renameSync(tmpPath, this.filePath);
    fs.chmodSync(this.filePath, 0o600);
  }

  getFilePath(): string | null {
    return this.filePath;
  }

  listProviderKeyInfos(): ProviderKeyInfo[] {
    return ALL_PROVIDER_IDS.map((provider) => {
      const meta = PROVIDER_META[provider];
      const rec = this.data.providers[provider];
      return {
        provider,
        label: meta.label,
        defaultBaseUrl: meta.defaultBaseUrl,
        hasKey: Boolean(rec?.apiKey),
        keyPreview: maskSecretKey(rec?.apiKey),
        updatedAt: rec?.updatedAt,
      };
    });
  }

  getProviderKey(provider: ProviderId): string | undefined {
    return this.data.providers[provider]?.apiKey;
  }

  setProviderKey(
    provider: ProviderId,
    apiKey: string,
    agentIdsOnProvider: string[] = [],
    boundUrl?: string,
  ): ProviderKeyInfo {
    const cleaned = apiKey.trim();
    if (!cleaned) {
      throw new Error('API Key 不能为空');
    }
    const defaultUrl = provider !== 'custom' ? PROVIDER_META[provider].defaultBaseUrl : undefined;
    const boundOrigin = normalizeUrlOrigin(boundUrl || defaultUrl) ?? undefined;
    this.data.providers[provider] = {
      apiKey: cleaned,
      ...(boundOrigin ? { boundOrigin } : {}),
      updatedAt: new Date().toISOString(),
    };
    // Remove per-agent overrides for agents on this provider so the old key is completely gone
    for (const aid of agentIdsOnProvider) {
      delete this.data.agentKeys[aid];
    }
    this.persist();
    return this.listProviderKeyInfos().find((p) => p.provider === provider)!;
  }

  deleteProviderKey(provider: ProviderId, agentIdsOnProvider: string[] = []): void {
    delete this.data.providers[provider];
    for (const aid of agentIdsOnProvider) {
      delete this.data.agentKeys[aid];
    }
    this.persist();
  }

  getAgentKey(agentId: string): string | undefined {
    return this.data.agentKeys[agentId]?.apiKey;
  }

  setAgentKey(agentId: string, apiKey: string, boundUrl?: string): void {
    const cleaned = apiKey.trim();
    if (!cleaned) return;
    const boundOrigin = normalizeUrlOrigin(boundUrl) ?? undefined;
    this.data.agentKeys[agentId] = {
      apiKey: cleaned,
      ...(boundOrigin ? { boundOrigin } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.persist();
  }

  backfillAgentKeyOrigin(agentId: string, boundUrl?: string): void {
    const existing = this.data.agentKeys[agentId];
    if (!existing || existing.boundOrigin) return;
    const origin = normalizeUrlOrigin(boundUrl);
    if (!origin) return;
    this.data.agentKeys[agentId] = {
      ...existing,
      boundOrigin: origin,
    };
    this.persist();
  }

  deleteAgentKey(agentId: string): void {
    if (this.data.agentKeys[agentId]) {
      delete this.data.agentKeys[agentId];
      this.persist();
    }
  }

  resolveProviderKeyForUrl(
    provider: ProviderId,
    targetUrl?: string,
    opts?: { allowLoopback?: boolean },
  ): string | undefined {
    const rec = this.data.providers[provider];
    const key = rec?.apiKey?.trim();
    if (!key) return undefined;

    const fallbackUrl = PROVIDER_META[provider]?.defaultBaseUrl;
    const effectiveUrl = targetUrl?.trim() || fallbackUrl;
    const targetOrigin = normalizeUrlOrigin(effectiveUrl);

    if (provider === 'custom') {
      if (rec?.boundOrigin) {
        return targetOrigin && targetOrigin === rec.boundOrigin ? key : undefined;
      }
      return isLoopbackOrigin(targetOrigin) ? key : undefined;
    }

    if (!targetUrl?.trim()) return key;
    return isSafeStoredKeyTargetUrl(targetUrl, fallbackUrl, undefined, {
      allowLoopback: opts?.allowLoopback ?? false,
    })
      ? key
      : undefined;
  }

  resolveAgentKey(
    agentId: string,
    adapterType: AdapterType,
    baseUrl?: string,
  ): string | undefined {
    if (adapterType === 'local_cli' || adapterType === 'mock' || adapterType === 'mcp' || adapterType === 'webhook') {
      return undefined;
    }
    const effectiveTargetUrl = baseUrl?.trim() || defaultBaseUrlForAdapter(adapterType, baseUrl);
    const targetOrigin = normalizeUrlOrigin(effectiveTargetUrl);

    const directRec = this.data.agentKeys[agentId];
    const direct = directRec?.apiKey?.trim();
    if (direct) {
      if (directRec?.boundOrigin) {
        return targetOrigin && targetOrigin === directRec.boundOrigin ? direct : undefined;
      }
      const fallbackUrl = defaultBaseUrlForAdapter(adapterType, baseUrl) || '';
      if (isSafeStoredKeyTargetUrl(baseUrl, fallbackUrl, undefined, { allowLoopback: false })) {
        return direct;
      }
      return undefined;
    }

    const provider = inferProviderId(adapterType, baseUrl);
    if (!provider) return undefined;
    return this.resolveProviderKeyForUrl(provider, baseUrl, { allowLoopback: false });
  }

  getPasswordHash(): string | undefined {
    return this.data.auth.passwordHash;
  }

  setPasswordHash(hash: string): void {
    this.data.auth.passwordHash = hash;
    this.data.auth.sessionEpoch += 1;
    this.persist();
  }

  clearPasswordHash(): void {
    delete this.data.auth.passwordHash;
    this.data.auth.sessionEpoch += 1;
    this.persist();
  }

  getSessionSecret(): string {
    return this.data.auth.sessionSecret;
  }

  getSessionEpoch(): number {
    return this.data.auth.sessionEpoch;
  }

  bumpSessionEpoch(): void {
    this.data.auth.sessionEpoch += 1;
    this.persist();
  }

  clearAllAgentAndProviderKeys(): void {
    this.data.providers = {};
    this.data.agentKeys = {};
    this.persist();
  }
}
