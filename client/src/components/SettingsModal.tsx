import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { OfficeSettings, ProviderId, SystemInfo } from '@shared/types';
import { api } from '../api/client';
import { useOfficeStore, type SettingsSection } from '../store/useOfficeStore';
import {
  ApprovalsIcon,
  ChatViewIcon,
  CheckIcon,
  CloseIcon,
  DatabaseIcon,
  DownloadIcon,
  GridIcon,
  KeyIcon,
  LockIcon,
  PaletteIcon,
  RetryIcon,
  SettingsIcon,
  SpinnerIcon,
  TrashIcon,
  UploadIcon,
  WarningIcon,
} from './icons';

const NAV_ITEMS: { id: SettingsSection; label: string; icon: React.ReactNode }[] = [
  { id: 'room', label: '房间与协作', icon: <ChatViewIcon size={15} /> },
  { id: 'agents', label: 'Agent 与密钥', icon: <KeyIcon size={15} /> },
  { id: 'safety', label: '审批与安全', icon: <ApprovalsIcon size={15} /> },
  { id: 'data', label: '数据与备份', icon: <DatabaseIcon size={15} /> },
  { id: 'appearance', label: '外观与动效', icon: <PaletteIcon size={15} /> },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsModal: React.FC = () => {
  const {
    showSettings,
    settingsSection,
    setShowSettings,
    setShowIconSheet,
    settings,
    providerKeys,
    discoveredClis,
    refreshProviderKeys,
    refreshClis,
    applySnapshot,
    logout,
    setError,
  } = useOfficeStore(
    useShallow((s) => ({
      showSettings: s.showSettings,
      settingsSection: s.settingsSection,
      setShowSettings: s.setShowSettings,
      setShowIconSheet: s.setShowIconSheet,
      settings: s.settings,
      providerKeys: s.providerKeys,
      discoveredClis: s.discoveredClis,
      refreshProviderKeys: s.refreshProviderKeys,
      refreshClis: s.refreshClis,
      applySnapshot: s.applySnapshot,
      logout: s.logout,
      setError: s.setError,
    })),
  );

  const [section, setSection] = useState<SettingsSection>(settingsSection || 'room');
  const [draft, setDraft] = useState<OfficeSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Provider key inputs & test results
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [keyBusy, setKeyBusy] = useState<string | null>(null);
  const [keyTests, setKeyTests] = useState<Record<string, { ok: boolean; message: string }>>({});

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  // System Backups info (logs moved to Governance Zone)
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  // Orchestrator Brain status & test
  const [brainMode, setBrainMode] = useState<'live' | 'heuristic'>('heuristic');
  const [brainResolvedInfo, setBrainResolvedInfo] = useState<{
    resolvedSource?: string;
    cliPreset?: string;
    detectedClis?: Array<{ id: string; name: string; binaryPath: string }>;
  } | null>(null);
  const [brainTesting, setBrainTesting] = useState(false);
  const [brainTestRes, setBrainTestRes] = useState<{ ok: boolean; message: string } | null>(null);

  // Danger confirmation dialog
  const [dangerAction, setDangerAction] = useState<'remove_demo' | 'full_reset' | null>(null);
  const [confirmRoomInput, setConfirmRoomInput] = useState('');
  const [dangerBusy, setDangerBusy] = useState(false);

  useEffect(() => {
    if (!showSettings) return;
    setSection(settingsSection || 'room');
    setDraft(settings);
    setNotice(null);
    setBrainTestRes(null);
    void refreshProviderKeys().catch(() => {});
    void refreshClis().catch(() => {});
    void api
      .getBrainStatus()
      .then((b) => {
        setBrainMode(b.mode);
        setBrainResolvedInfo({
          resolvedSource: b.resolvedSource,
          cliPreset: b.cliPreset,
          detectedClis: b.detectedClis,
        });
      })
      .catch(() => {});
    void loadSystemAndLogs();
  }, [showSettings, settings, settingsSection]);

  const loadSystemAndLogs = async () => {
    try {
      const sys = await api.getSystemInfo();
      setSystemInfo(sys);
    } catch {
      // ignore transient error
    }
  };

  if (!showSettings) return null;

  const savePatch = async (patch: Partial<OfficeSettings>, msg = '设置已保存并立即生效') => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await api.updateSettings(patch);
      useOfficeStore.setState({ settings: res.settings });
      setDraft(res.settings);
      setNotice(msg);
      if ('cliPathOverrides' in patch) {
        await refreshClis().catch(() => {});
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProviderKey = async (provider: ProviderId) => {
    const val = (keyInputs[provider] || '').trim();
    if (!val) return;
    setKeyBusy(provider);
    try {
      await api.setProviderKey(provider, val);
      setKeyInputs((prev) => ({ ...prev, [provider]: '' }));
      setKeyTests((prev) => {
        const next = { ...prev };
        delete next[provider];
        return next;
      });
      await refreshProviderKeys();
      setNotice('密钥已安全保存至本地 secrets 文件（0600 权限）');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setKeyBusy(null);
    }
  };

  const handleDeleteProviderKey = async (provider: ProviderId) => {
    setKeyBusy(provider);
    try {
      await api.deleteProviderKey(provider);
      setKeyTests((prev) => {
        const next = { ...prev };
        delete next[provider];
        return next;
      });
      await refreshProviderKeys();
      setNotice('已清除该服务商密钥');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setKeyBusy(null);
    }
  };

  const handleTestProvider = async (provider: ProviderId) => {
    setKeyBusy(`test-${provider}`);
    try {
      const candidate = (keyInputs[provider] || '').trim() || undefined;
      const res = await api.testProviderKey(provider, candidate ? { apiKey: candidate } : undefined);
      setKeyTests((prev) => ({ ...prev, [provider]: res }));
    } catch (err) {
      setKeyTests((prev) => ({
        ...prev,
        [provider]: { ok: false, message: (err as Error).message },
      }));
    } finally {
      setKeyBusy(null);
    }
  };

  const handleEnableOrChangePassword = async () => {
    if (newPassword.trim().length < 4) {
      setError('密码至少需要 4 个字符');
      return;
    }
    if (draft.passwordEnabled && !currentPassword) {
      setError('请先输入当前访问密码');
      return;
    }
    setPwBusy(true);
    try {
      const res = await api.updatePassword({
        enabled: true,
        currentPassword: draft.passwordEnabled ? currentPassword : undefined,
        newPassword: newPassword.trim(),
      });
      useOfficeStore.setState({
        settings: res.settings,
        authStatus: { passwordEnabled: true, authenticated: true },
      });
      setDraft(res.settings);
      setCurrentPassword('');
      setNewPassword('');
      setNotice('已启用访问密码保护');
      void loadSystemAndLogs();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPwBusy(false);
    }
  };

  const handleDisablePassword = async () => {
    if (draft.passwordEnabled && !currentPassword) {
      setError('关闭密码保护前请先输入当前密码');
      return;
    }
    setPwBusy(true);
    try {
      const res = await api.updatePassword({
        enabled: false,
        currentPassword: draft.passwordEnabled ? currentPassword : undefined,
      });
      useOfficeStore.setState({
        settings: res.settings,
        authStatus: { passwordEnabled: false, authenticated: true },
      });
      setDraft(res.settings);
      setCurrentPassword('');
      setNotice('已关闭访问密码保护');
      void loadSystemAndLogs();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPwBusy(false);
    }
  };

  const handleManualBackup = async () => {
    setBackupBusy(true);
    try {
      await api.backupNow();
      await loadSystemAndLogs();
      setNotice('已创建手动数据库备份');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreFilename = async (filename: string) => {
    setBackupBusy(true);
    try {
      const res = await api.restoreBackup({ filename });
      applySnapshot(res.snapshot);
      await loadSystemAndLogs();
      setNotice(`已从备份 ${filename} 恢复数据`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleUploadRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取备份文件失败'));
        reader.readAsDataURL(file);
      });
      const base64Db = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const res = await api.restoreBackup({ base64Db });
      applySnapshot(res.snapshot);
      await loadSystemAndLogs();
      setNotice(`已从本地文件 ${file.name} 恢复数据库`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBackupBusy(false);
      e.target.value = '';
    }
  };

  const handleConfirmDanger = async () => {
    if (!dangerAction) return;
    setDangerBusy(true);
    try {
      if (dangerAction === 'remove_demo') {
        const res = await api.removeDemoTeam(confirmRoomInput.trim());
        setNotice(`已移除 ${res.deletedIds.length} 位演示团队成员`);
      } else {
        const res = await api.resetAllData(confirmRoomInput.trim());
        applySnapshot(res.snapshot);
        setNotice('已彻底清空并重置工作室数据');
      }
      setDangerAction(null);
      setConfirmRoomInput('');
      await loadSystemAndLogs();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDangerBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[var(--ao-scrim)] backdrop-blur-[3px] flex items-center justify-center p-4">
      <div className="ao-surface-modal ao-enter-modal w-full max-w-4xl h-[84vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--ao-border-subtle)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[10px] bg-[#18181B] text-white flex items-center justify-center shadow-xs">
              <SettingsIcon size={16} active />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold text-gray-900">工作区设置</h2>
              <p className="text-[11px] text-gray-500">所有房间、规则与主题外观修改均实时生效，无需重启服务</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {notice && (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                <CheckIcon size={13} active />
                {notice}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="ao-btn ao-btn-ghost ao-btn-icon"
            >
              <CloseIcon size={15} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex">
          {/* Left Navigation */}
          <nav className="w-48 shrink-0 border-r border-[var(--ao-border-subtle)] bg-black/[0.02] p-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full h-9 px-3 rounded-[10px] text-xs font-medium flex items-center gap-2.5 transition-all cursor-pointer ${
                    active
                      ? 'bg-[#18181B] text-white shadow-xs'
                      : 'text-gray-600 hover:bg-[var(--ao-hover-wash)] hover:text-gray-900'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Pane */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* 1. ROOM */}
            {section === 'room' && (
              <div className="space-y-5 max-w-xl">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">房间与群聊协作</h3>
                  <p className="text-xs text-gray-500 mt-0.5">配置房间展示名称、默认欢迎语与互聊折叠/接力上限</p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">房间名称</label>
                    <input
                      type="text"
                      value={draft.roomName}
                      onChange={(e) => setDraft({ ...draft, roomName: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-gray-900/10"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">空房间欢迎语</label>
                    <textarea
                      rows={3}
                      value={draft.welcomeText}
                      onChange={(e) => setDraft({ ...draft, welcomeText: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-gray-900/10 resize-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Agent 互聊最大接力轮数（1–20，默认 6）
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={draft.maxRelayRounds}
                      onChange={(e) =>
                        setDraft({ ...draft, maxRelayRounds: Number(e.target.value) || 6 })
                      }
                      className="w-32 px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-gray-900/10"
                    />
                  </div>

                  <label className="flex items-center justify-between p-3 rounded-2xl border border-gray-200/80 cursor-pointer hover:bg-gray-50">
                    <div>
                      <div className="text-xs font-medium text-gray-900">Agent 互聊默认折叠</div>
                      <div className="text-[11px] text-gray-500">开启后多 Agent 内部协作默认折叠为摘要卡片</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.discussionFolding}
                      onChange={(e) => setDraft({ ...draft, discussionFolding: e.target.checked })}
                      className="w-4 h-4 accent-gray-900"
                    />
                  </label>

                  <label className="flex items-center justify-between p-3 rounded-2xl border border-gray-200/80 cursor-pointer hover:bg-gray-50">
                    <div>
                      <div className="text-xs font-medium text-gray-900">显示每条消息 API 成本</div>
                      <div className="text-[11px] text-gray-500">在产生 Token 花费的 Agent 气泡旁显示费用标签</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.showMessageCost}
                      onChange={(e) => setDraft({ ...draft, showMessageCost: e.target.checked })}
                      className="w-4 h-4 accent-gray-900"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    savePatch({
                      roomName: draft.roomName,
                      welcomeText: draft.welcomeText,
                      maxRelayRounds: draft.maxRelayRounds,
                      discussionFolding: draft.discussionFolding,
                      showMessageCost: draft.showMessageCost,
                    })
                  }
                  className="px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <SpinnerIcon size={13} />}
                  <span>保存房间设置</span>
                </button>
              </div>
            )}

            {/* 2. AGENTS & KEYS */}
            {section === 'agents' && (
              <div className="space-y-6">
                {/* Model-Agnostic Orchestrator Brain */}
                <div className="p-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/30 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-gray-900">
                          总控协作大脑（模型无关 · API / 本地端点 / 本机 CLI）
                        </h3>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                            brainMode === 'live'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-gray-100 text-gray-600'
                          }`}
                        >
                          {brainMode === 'live' ? '实时执行器已就绪' : '启发式规则模式'}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        不锁定任何单一模型，自动优先识别本机已安装 CLI（Claude/Codex/Gemini/OpenCode/Qwen/Aider），也可随时切换 API 服务商或本地 Ollama
                      </p>
                      {brainResolvedInfo && (
                        <p className="text-[11px] text-indigo-700 mt-1 font-medium">
                          当前运行引擎：
                          {brainResolvedInfo.resolvedSource === 'local_cli'
                            ? `本地 CLI (${brainResolvedInfo.cliPreset || '自动'})`
                            : brainResolvedInfo.resolvedSource === 'provider'
                              ? 'API 服务商 / 本地端点'
                              : '内置启发式规则'}
                          {brainResolvedInfo.detectedClis && brainResolvedInfo.detectedClis.length > 0
                            ? ` · 本机已探测 CLI：${brainResolvedInfo.detectedClis.map((c) => c.id).join(' / ')}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={draft.brainEnabled}
                        onChange={(e) => setDraft({ ...draft, brainEnabled: e.target.checked })}
                        className="rounded border-gray-300"
                      />
                      <span>启用</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">调度执行器来源</label>
                      <select
                        value={draft.brainSource}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            brainSource: e.target.value as OfficeSettings['brainSource'],
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded-xl bg-white"
                      >
                        <option value="auto">自动发现（优先识别本机 CLI，兼容 API / Ollama）</option>
                        <option value="provider">指定 API 服务商 / 本地端点</option>
                        <option value="local_cli">使用本机已安装 CLI 担任大脑</option>
                      </select>
                    </div>

                    {draft.brainSource === 'local_cli' ? (
                      <div>
                        <label className="block text-[11px] font-medium text-gray-600 mb-1">本机 CLI 预设</label>
                        <select
                          value={draft.brainCliPreset}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              brainCliPreset: e.target.value as OfficeSettings['brainCliPreset'],
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded-xl bg-white"
                        >
                          <option value="">自动选择首个可用 CLI</option>
                          {discoveredClis
                            .filter((c) => c.id !== 'ollama' && c.id !== 'custom')
                            .map((cli) => (
                              <option key={cli.id} value={cli.id}>
                                {cli.name} ({cli.installed ? `已安装${cli.version ? ` · ${cli.version}` : ''}` : '未安装'})
                              </option>
                            ))}
                        </select>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[11px] font-medium text-gray-600 mb-1">API 服务商</label>
                        <select
                          value={draft.brainProvider}
                          onChange={(e) =>
                            setDraft({ ...draft, brainProvider: e.target.value as ProviderId })
                          }
                          className="w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded-xl bg-white"
                        >
                          <option value="openai">OpenAI / 兼容协议</option>
                          <option value="openrouter">OpenRouter</option>
                          <option value="deepseek">DeepSeek</option>
                          <option value="anthropic">Anthropic Claude</option>
                          <option value="gemini">Google Gemini</option>
                          <option value="custom">自定义本地端点（如 Ollama，免 Key）</option>
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">
                        模型覆盖（留空自动）
                      </label>
                      <input
                        type="text"
                        value={draft.brainModel}
                        onChange={(e) => setDraft({ ...draft, brainModel: e.target.value })}
                        placeholder="留空按服务商或 CLI 默认模型"
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-gray-200 rounded-xl bg-white"
                      />
                      <div className="flex flex-wrap gap-1 mt-1">
                        {['', 'gpt-4o-mini', 'gemini-4-hydrogen', 'claude-sonnet-4-20250514', 'deepseek-chat'].map(
                          (bm) => (
                            <button
                              key={bm || 'auto'}
                              type="button"
                              onClick={() => setDraft({ ...draft, brainModel: bm })}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 cursor-pointer"
                            >
                              {bm || '默认'}
                            </button>
                          ),
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {draft.brainSource !== 'local_cli' && (
                      <input
                        type="text"
                        value={draft.brainBaseUrl}
                        onChange={(e) => setDraft({ ...draft, brainBaseUrl: e.target.value })}
                        placeholder="可选 Base URL（如 http://127.0.0.1:11434/v1，留空用默认端点）"
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs font-mono border border-gray-200 rounded-xl bg-white"
                      />
                    )}
                    <select
                      value={draft.brainReasoningEffort}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          brainReasoningEffort: e.target.value as 'low' | 'medium' | 'high',
                        })
                      }
                      className="px-2.5 py-1.5 text-xs border border-gray-200 rounded-xl bg-white"
                      title="支持的推理模型将按此档位调度"
                    >
                      <option value="low">推理: low</option>
                      <option value="medium">推理: medium</option>
                      <option value="high">推理: high</option>
                    </select>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        await savePatch(
                          {
                            brainEnabled: draft.brainEnabled,
                            brainSource: draft.brainSource,
                            brainProvider: draft.brainProvider,
                            brainModel: draft.brainModel,
                            brainBaseUrl: draft.brainBaseUrl,
                            brainCliPreset: draft.brainCliPreset,
                            brainReasoningEffort: draft.brainReasoningEffort,
                          },
                          '总控大脑配置已保存并立即生效',
                        );
                        const st = await api.getBrainStatus().catch(() => null);
                        if (st) {
                          setBrainMode(st.mode);
                          setBrainResolvedInfo({
                            resolvedSource: st.resolvedSource,
                            cliPreset: st.cliPreset,
                            detectedClis: st.detectedClis,
                          });
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-medium cursor-pointer"
                    >
                      保存大脑设置
                    </button>
                    <button
                      type="button"
                      disabled={brainTesting}
                      onClick={async () => {
                        setBrainTesting(true);
                        setBrainTestRes(null);
                        try {
                          const res = await api.testBrain();
                          setBrainMode(res.mode);
                          setBrainResolvedInfo((prev) => ({
                            resolvedSource: res.resolvedSource ?? prev?.resolvedSource,
                            cliPreset: res.cliPreset ?? prev?.cliPreset,
                            detectedClis: res.detectedClis ?? prev?.detectedClis,
                          }));
                          setBrainTestRes({ ok: res.ok, message: res.message });
                        } catch (err) {
                          setBrainTestRes({ ok: false, message: (err as Error).message });
                        } finally {
                          setBrainTesting(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl border border-indigo-200 bg-white hover:bg-indigo-50 text-indigo-700 text-xs font-medium cursor-pointer disabled:opacity-50"
                    >
                      {brainTesting ? '探测中…' : '测试大脑连接'}
                    </button>
                  </div>

                  {brainTestRes && (
                    <div
                      className={`text-[11px] flex items-center gap-1 ${
                        brainTestRes.ok ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {brainTestRes.ok ? (
                        <CheckIcon size={14} active />
                      ) : (
                        <WarningIcon size={14} />
                      )}
                      <span>{brainTestRes.message}</span>
                    </div>
                  )}
                </div>

                <div className="max-w-xl space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">默认额度与服务商密钥库</h3>
                    <p className="text-xs text-gray-500 mt-0.5">
                      密钥独立保存在本机 <code className="px-1 bg-gray-100 rounded">secrets.json</code>（仅本人可读 0600），绝不存入 SQLite 数据库
                    </p>
                  </div>

                  <div className="flex items-end gap-3">
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        新 Agent 默认额度上限 (USD)
                      </label>
                      <input
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={draft.defaultQuotaLimit}
                        onChange={(e) =>
                          setDraft({ ...draft, defaultQuotaLimit: Number(e.target.value) || 10 })
                        }
                        className="w-36 px-3 py-2 text-xs border border-gray-200 rounded-xl"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => savePatch({ defaultQuotaLimit: draft.defaultQuotaLimit })}
                      className="px-3.5 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-medium cursor-pointer"
                    >
                      保存默认额度
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold text-gray-700">API 服务商密钥</h4>
                  <div className="space-y-2.5">
                    {providerKeys.map((pk) => {
                      const testRes = keyTests[pk.provider];
                      return (
                        <div
                          key={pk.provider}
                          className="p-3.5 rounded-2xl border border-gray-200/80 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-gray-900">{pk.label}</span>
                                <span
                                  className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                                    pk.hasKey
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-gray-100 text-gray-500'
                                  }`}
                                >
                                  {pk.hasKey ? `已配置 (${pk.keyPreview})` : '未配置'}
                                </span>
                              </div>
                              <div className="text-[11px] text-gray-400 font-mono mt-0.5">
                                {pk.defaultBaseUrl}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={keyBusy === `test-${pk.provider}`}
                                onClick={() => handleTestProvider(pk.provider)}
                                className="px-2.5 py-1 rounded-lg border border-gray-200 hover:bg-gray-50 text-[11px] font-medium text-gray-700 cursor-pointer disabled:opacity-50"
                              >
                                {keyBusy === `test-${pk.provider}` ? '测试中…' : '测试连接'}
                              </button>
                              {pk.hasKey && (
                                <button
                                  type="button"
                                  disabled={keyBusy === pk.provider}
                                  onClick={() => handleDeleteProviderKey(pk.provider)}
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="删除密钥"
                                >
                                  <TrashIcon size={14} />
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              type="password"
                              value={keyInputs[pk.provider] || ''}
                              onChange={(e) =>
                                setKeyInputs((prev) => ({ ...prev, [pk.provider]: e.target.value }))
                              }
                              placeholder={pk.hasKey ? '输入新密钥以替换旧密钥…' : '粘贴 API Key…'}
                              className="flex-1 px-3 py-1.5 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-gray-900/10"
                            />
                            <button
                              type="button"
                              disabled={!keyInputs[pk.provider]?.trim() || keyBusy === pk.provider}
                              onClick={() => handleSaveProviderKey(pk.provider)}
                              className="px-3 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 disabled:bg-gray-200 disabled:text-gray-400 text-white text-xs font-medium cursor-pointer"
                            >
                              {pk.hasKey ? '替换' : '保存'}
                            </button>
                          </div>

                          {testRes && (
                            <div
                              className={`text-[11px] flex items-center gap-1 ${
                                testRes.ok ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {testRes.ok ? (
                                <CheckIcon size={12} active />
                              ) : (
                                <WarningIcon size={12} />
                              )}
                              <span>{testRes.message}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* CLI path overrides */}
                <div className="space-y-2.5 pt-2 border-t border-gray-100">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-semibold text-gray-700">本地 CLI 自动探测与手动路径覆盖</h4>
                      <p className="text-[11px] text-gray-500">留空则使用系统自动探测到的可执行路径</p>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => savePatch({ cliPathOverrides: draft.cliPathOverrides })}
                      className="px-3 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-medium cursor-pointer"
                    >
                      保存路径覆盖
                    </button>
                  </div>

                  <div className="space-y-2">
                    {discoveredClis.map((cli) => (
                      <div
                        key={cli.id}
                        className="flex flex-col sm:flex-row sm:items-center gap-2 p-2.5 rounded-xl bg-gray-50 border border-gray-200/70"
                      >
                        <div className="w-48 shrink-0">
                          <div className="text-xs font-medium text-gray-900 flex items-center gap-1.5">
                            <span>{cli.name}</span>
                            {cli.version && (
                              <span className="text-[9.5px] font-mono text-indigo-700 bg-indigo-50 px-1 py-0.5 rounded truncate max-w-[90px]">
                                {cli.version}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-gray-500 truncate">
                            {cli.binaryPath || '未检测到'}
                          </div>
                        </div>
                        <input
                          type="text"
                          value={draft.cliPathOverrides[cli.id] || ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              cliPathOverrides: {
                                ...draft.cliPathOverrides,
                                [cli.id]: e.target.value,
                              },
                            })
                          }
                          placeholder="手动路径覆盖（可选，如 /opt/homebrew/bin/...）"
                          className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-gray-200 rounded-lg font-mono"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 3. APPROVALS & SAFETY */}
            {section === 'safety' && (
              <div className="space-y-6 max-w-xl">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">权限审批规则与访问保护</h3>
                  <p className="text-xs text-gray-500 mt-0.5">控制花钱阈值、不可撤销动作拦截策略及工作室密码</p>
                </div>

                {systemInfo?.lanWarning && (
                  <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2">
                    <WarningIcon size={16} className="text-amber-600 mt-0.5" active />
                    <div>
                      <strong>安全提醒：</strong>当前服务绑定在非本机地址（
                      <code className="font-mono">{systemInfo.bindHost}</code>
                      ）且未开启访问密码，建议立即下方设置访问密码以防局域网/公网未授权操作。
                    </div>
                  </div>
                )}

                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        花钱动作自动拦截阈值 (USD)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={draft.spendApprovalThreshold}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            spendApprovalThreshold: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl"
                      />
                      <p className="text-[10px] text-gray-400 mt-1">
                        设为 0 表示任意花钱均需批准；设为 5 表示超过 $5 才需批准
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        审批超时处理（分钟，留空永不超时）
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={1440}
                        value={draft.approvalTimeoutMinutes ?? ''}
                        placeholder="永不超时"
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          setDraft({
                            ...draft,
                            approvalTimeoutMinutes: v === '' ? null : Math.max(1, Number(v) || 1),
                          });
                        }}
                        className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="text-xs font-medium text-gray-700">始终要求确认的动作类别</div>
                    {(
                      [
                        ['spend', '花钱动作（采购素材 / 付费接口，受上方阈值控制）'],
                        ['publish', '对外发布内容（博客 / 公告 / 社交媒体）'],
                        ['delete', '删除资源或数据'],
                        ['externalMessage', '发送外部邮件或外部消息'],
                      ] as const
                    ).map(([k, label]) => (
                      <label
                        key={k}
                        className="flex items-center justify-between p-2.5 rounded-xl border border-gray-200/80 cursor-pointer hover:bg-gray-50"
                      >
                        <span className="text-xs text-gray-800">{label}</span>
                        <input
                          type="checkbox"
                          checked={draft.requireApprovalFor[k]}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              requireApprovalFor: {
                                ...draft.requireApprovalFor,
                                [k]: e.target.checked,
                              },
                            })
                          }
                          className="w-4 h-4 accent-gray-900"
                        />
                      </label>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      savePatch({
                        spendApprovalThreshold: draft.spendApprovalThreshold,
                        approvalTimeoutMinutes: draft.approvalTimeoutMinutes,
                        requireApprovalFor: draft.requireApprovalFor,
                      })
                    }
                    className="px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-medium cursor-pointer"
                  >
                    保存审批规则
                  </button>
                </div>

                {/* Access password */}
                <div className="pt-4 border-t border-gray-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <LockIcon size={15} className="text-gray-700" />
                      <div>
                        <div className="text-xs font-semibold text-gray-900">访问密码保护</div>
                        <div className="text-[11px] text-gray-500">
                          当前状态：{draft.passwordEnabled ? '已开启（Cookie 会话校验）' : '已关闭（仅本机免密）'}
                        </div>
                      </div>
                    </div>
                    {systemInfo && (
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-gray-100 text-gray-600">
                        监听 {systemInfo.bindHost}:{systemInfo.port}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {draft.passwordEnabled && (
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="当前访问密码"
                        className="w-40 px-3 py-2 text-xs border border-gray-200 rounded-xl"
                      />
                    )}
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder={draft.passwordEnabled ? '输入新密码（至少 4 位）' : '设置访问密码（至少 4 位）'}
                      className="flex-1 min-w-[160px] px-3 py-2 text-xs border border-gray-200 rounded-xl"
                    />
                    <button
                      type="button"
                      disabled={pwBusy || newPassword.trim().length < 4}
                      onClick={handleEnableOrChangePassword}
                      className="px-3.5 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 disabled:bg-gray-200 disabled:text-gray-400 text-white text-xs font-medium cursor-pointer"
                    >
                      {draft.passwordEnabled ? '更新密码' : '开启密码'}
                    </button>
                    {draft.passwordEnabled && (
                      <>
                        <button
                          type="button"
                          disabled={pwBusy}
                          onClick={handleDisablePassword}
                          className="px-3 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-xs font-medium text-gray-700 cursor-pointer"
                        >
                          关闭保护
                        </button>
                        <button
                          type="button"
                          onClick={() => void logout()}
                          className="px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-medium text-amber-800 cursor-pointer"
                        >
                          锁定登出
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 4. DATA */}
            {section === 'data' && (
              <div className="space-y-6 max-w-2xl">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">数据导出、备份与重置</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    数据目录：<code className="font-mono bg-gray-100 px-1 rounded">{systemInfo?.dataDir || '-'}</code>
                    {' · '}数据库大小：{systemInfo ? formatBytes(systemInfo.dbSizeBytes) : '-'}
                  </p>
                </div>

                {/* Export */}
                <div className="p-4 rounded-2xl border border-gray-200/80 space-y-2.5">
                  <div className="text-xs font-semibold text-gray-900">导出完整群聊历史</div>
                  <p className="text-[11px] text-gray-500">导出的 JSON / Markdown 不含任何 API 密钥或敏感凭据</p>
                  <div className="flex items-center gap-2">
                    <a
                      href={api.exportHistoryUrl('json')}
                      download
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-medium"
                    >
                      <DownloadIcon size={14} />
                      <span>导出 JSON</span>
                    </a>
                    <a
                      href={api.exportHistoryUrl('markdown')}
                      download
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-medium"
                    >
                      <DownloadIcon size={14} />
                      <span>导出 Markdown</span>
                    </a>
                  </div>
                </div>

                {/* Backups & Restore */}
                <div className="p-4 rounded-2xl border border-gray-200/80 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-gray-900">数据库备份与恢复</div>
                      <div className="text-[11px] text-gray-500">
                        每日自动备份至 backups/ 目录（保留最近 7 份，无变化跳过；仅含数据库，API 密钥单独保存在 secrets.json 不包含在 .db 备份内）
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={handleManualBackup}
                        className="px-3 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        立即备份
                      </button>
                      <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-gray-200 hover:bg-gray-50 text-xs font-medium text-gray-700 cursor-pointer">
                        <UploadIcon size={14} />
                        <span>上传 .db 恢复</span>
                        <input
                          type="file"
                          accept=".db"
                          onChange={handleUploadRestore}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  {systemInfo && systemInfo.backups.length > 0 ? (
                    <div className="divide-y divide-gray-100 border border-gray-200/70 rounded-xl overflow-hidden max-h-44 overflow-y-auto">
                      {systemInfo.backups.map((b) => (
                        <div
                          key={b.filename}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-white"
                        >
                          <div className="min-w-0">
                            <div className="font-mono text-[11px] text-gray-900 truncate">{b.filename}</div>
                            <div className="text-[10px] text-gray-400">
                              {b.kind === 'auto' ? '自动备份' : '手动备份'} · {formatBytes(b.sizeBytes)} ·{' '}
                              {new Date(b.createdAt).toLocaleString('zh-CN')}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={backupBusy}
                            onClick={() => handleRestoreFilename(b.filename)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 hover:bg-gray-50 text-[11px] font-medium text-gray-700 cursor-pointer shrink-0"
                          >
                            <RetryIcon size={12} />
                            <span>恢复</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-gray-400">暂无历史备份文件</div>
                  )}
                </div>

                {/* Danger Zone */}
                <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50/40 space-y-3">
                  <div className="text-xs font-semibold text-rose-900">危险操作区</div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDangerAction('remove_demo');
                        setConfirmRoomInput('');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-white border border-rose-300 hover:bg-rose-50 text-rose-700 text-xs font-medium cursor-pointer"
                    >
                      仅移除演示团队（3 个 Mock 成员）
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDangerAction('full_reset');
                        setConfirmRoomInput('');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer"
                    >
                      彻底清空并重置工作室
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 5. APPEARANCE & MOTION */}
            {section === 'appearance' && (
              <div className="space-y-5 max-w-xl">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">外观与动效偏好</h3>
                  <p className="text-xs text-gray-500 mt-0.5">切换界面视觉材质（水晶 / 经典，即时生效）、像素动画与默认缩放</p>
                </div>

                {/* Live Theme Selector (Crystal Prism vs Classic) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-gray-800">界面主题风格（实时生效）</span>
                    <span className="text-[11px] text-gray-500">
                      当前：{draft.uiTheme === 'classic' ? '经典 (Classic)' : '水晶 (Crystal)'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      data-theme-choice="crystal"
                      onClick={() => {
                        setDraft({ ...draft, uiTheme: 'crystal' });
                        void savePatch({ uiTheme: 'crystal' }, '已切换为水晶主题 (Crystal)');
                      }}
                      className={`text-left p-3.5 rounded-[14px] border transition-all cursor-pointer ${
                        draft.uiTheme !== 'classic'
                          ? 'border-gray-900 bg-white shadow-sm ring-1 ring-gray-900'
                          : 'border-[var(--ao-border-edge)] bg-white/75 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-gray-900">水晶 (Crystal)</span>
                        {draft.uiTheme !== 'classic' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-900 text-white font-medium">
                            使用中
                          </span>
                        )}
                      </div>
                      <div className="mt-2 h-8 rounded-[10px] border border-[rgba(42,32,20,0.12)] bg-gradient-to-b from-white to-[#F6F4EE] px-2.5 flex items-center gap-1.5 shadow-2xs">
                        <span className="w-2 h-2 rounded-full bg-indigo-500" />
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        <span className="w-2 h-2 rounded-full bg-amber-500" />
                        <span className="ml-auto text-[10px] text-gray-500">Prism 玻璃 · 弹簧动效</span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-1.5">
                        日光水晶半透明材质、1px 顶部高光与统一弹簧物理曲线
                      </p>
                    </button>

                    <button
                      type="button"
                      data-theme-choice="classic"
                      onClick={() => {
                        setDraft({ ...draft, uiTheme: 'classic' });
                        void savePatch({ uiTheme: 'classic' }, '已切换为经典主题 (Classic)');
                      }}
                      className={`text-left p-3.5 rounded-[14px] border transition-all cursor-pointer ${
                        draft.uiTheme === 'classic'
                          ? 'border-gray-900 bg-white shadow-sm ring-1 ring-gray-900'
                          : 'border-[var(--ao-border-edge)] bg-white/75 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-gray-900">经典 (Classic)</span>
                        {draft.uiTheme === 'classic' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-900 text-white font-medium">
                            使用中
                          </span>
                        )}
                      </div>
                      <div className="mt-2 h-8 rounded-[10px] border border-gray-200 bg-[#F4F5F7] px-2.5 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-gray-700" />
                        <span className="w-2 h-2 rounded-full bg-gray-400" />
                        <span className="ml-auto text-[10px] text-gray-500">简洁平面 · 标准过渡</span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-1.5">
                        纯白平面卡片、无模糊开销与简洁线性过渡曲线
                      </p>
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <label className="ao-surface-card flex items-center justify-between p-3 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-gray-900">开启像素办公室动画</div>
                      <div className="text-[11px] text-gray-500">关闭后办公室保持静态清晰状态展示，节省 CPU</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.animationsEnabled}
                      onChange={(e) => setDraft({ ...draft, animationsEnabled: e.target.checked })}
                      className="w-4 h-4 accent-gray-900"
                    />
                  </label>

                  <label className="ao-surface-card flex items-center justify-between p-3 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-gray-900">减弱动态效果（Reduce Motion）</div>
                      <div className="text-[11px] text-gray-500">保留状态标记，减弱高频闪烁与弹性动效过渡</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.reduceMotion}
                      onChange={(e) => setDraft({ ...draft, reduceMotion: e.target.checked })}
                      className="w-4 h-4 accent-gray-900"
                    />
                  </label>

                  <label className="ao-surface-card flex items-center justify-between p-3 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-gray-900">记住上次视图模式</div>
                      <div className="text-[11px] text-gray-500">重新打开页面时恢复上次使用的 聊天 / 双栏 / 2.5D 视图</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.rememberLastViewMode}
                      onChange={(e) => setDraft({ ...draft, rememberLastViewMode: e.target.checked })}
                      className="w-4 h-4 accent-gray-900"
                    />
                  </label>

                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1.5">
                      默认办公室像素缩放倍率
                    </label>
                    <div className="ao-segmented">
                      {([1, 2] as const).map((z) => (
                        <button
                          key={z}
                          type="button"
                          data-active={draft.defaultOfficeZoom === z}
                          onClick={() => setDraft({ ...draft, defaultOfficeZoom: z })}
                          className="ao-segmented-item ao-tabular"
                        >
                          {z}×
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      savePatch({
                        uiTheme: draft.uiTheme,
                        animationsEnabled: draft.animationsEnabled,
                        reduceMotion: draft.reduceMotion,
                        defaultOfficeZoom: draft.defaultOfficeZoom,
                        rememberLastViewMode: draft.rememberLastViewMode,
                      })
                    }
                    className="ao-btn ao-btn-primary"
                  >
                    保存外观设置
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSettings(false);
                      setShowIconSheet(true);
                    }}
                    className="ao-btn ao-btn-ghost"
                  >
                    <GridIcon size={14} />
                    <span>查看自定义图标规范表 (24×24)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Type-room-name Confirmation Modal for Danger Actions */}
      {dangerAction && (
        <div className="fixed inset-0 z-60 bg-gray-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-rose-200 shadow-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center gap-2 text-rose-700 font-semibold text-sm">
              <WarningIcon size={16} />
              <span>
                {dangerAction === 'remove_demo' ? '确认移除演示团队' : '确认彻底清空并重置'}
              </span>
            </div>
            <p className="text-xs text-gray-600 leading-relaxed">
              {dangerAction === 'remove_demo'
                ? '此操作仅移除内置的 3 个 Mock 演示成员及其工位，不会删除你自己接入的 Agent 与聊天记录。'
                : '此操作将永久删除全部消息、讨论线程、Agent 成员与已保存的 API 密钥，并恢复初始默认状态！'}
            </p>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                请输入当前房间名称 <strong className="text-gray-900">{settings.roomName}</strong> 以确认：
              </label>
              <input
                type="text"
                value={confirmRoomInput}
                onChange={(e) => setConfirmRoomInput(e.target.value)}
                placeholder={settings.roomName}
                autoFocus
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500/20"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDangerAction(null)}
                className="px-3 py-1.5 rounded-xl text-xs font-medium text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={dangerBusy || confirmRoomInput.trim() !== settings.roomName}
                onClick={handleConfirmDanger}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-rose-200 text-white text-xs font-medium cursor-pointer"
              >
                {dangerBusy ? '执行中…' : '确认执行'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
