import React, { useState } from 'react';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { LockIcon, LogoMarkIcon, SpinnerIcon } from './icons';

export const LoginGate: React.FC = () => {
  const loadWorkspace = useOfficeStore((s) => s.loadWorkspace);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.login(password);
      await loadWorkspace();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-screen w-screen bg-[var(--ao-shell-bg)] flex items-center justify-center p-4">
      <div className="ao-surface-modal ao-enter-modal w-full max-w-sm p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-[12px] bg-[#18181B] text-white flex items-center justify-center shrink-0">
            <LogoMarkIcon size={20} active />
          </div>
          <div>
            <h1 className="text-base font-semibold text-gray-900">Agent Office</h1>
            <p className="text-xs text-gray-500">已开启访问密码保护</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1.5">请输入访问密码</label>
            <div className="relative">
              <LockIcon size={16} className="text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入密码解锁工作室"
                autoFocus
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-[var(--ao-border-edge)] bg-white/85 rounded-xl focus:outline-none focus:ring-2 focus:ring-gray-900/15"
              />
            </div>
          </div>

          {error && (
            <div className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!password.trim() || submitting}
            className="ao-btn ao-btn-primary w-full !h-10"
          >
            {submitting && <SpinnerIcon size={14} />}
            <span>解锁进入</span>
          </button>
        </form>
      </div>
    </div>
  );
};
