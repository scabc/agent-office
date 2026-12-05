import React from 'react';
import type { AgentStatus } from '@shared/types';

interface AvatarBadgeProps {
  name: string;
  color: string;
  status?: AgentStatus;
  size?: 'sm' | 'md' | 'lg';
}

const STATUS_DOT: Record<AgentStatus, { bg: string; pulse?: boolean; label: string }> = {
  idle: { bg: '#22C55E', label: '在线' },
  thinking: { bg: '#6366F1', pulse: true, label: '思考中' },
  working: { bg: '#3B82F6', pulse: true, label: '干活中' },
  waiting_approval: { bg: '#D97706', pulse: true, label: '等批准' },
  offline: { bg: '#9CA3AF', label: '离线' },
};

export const AvatarBadge: React.FC<AvatarBadgeProps> = ({
  name,
  color,
  status,
  size = 'md',
}) => {
  const dims =
    size === 'sm' ? 'w-7 h-7 text-xs' : size === 'lg' ? 'w-11 h-11 text-base' : 'w-9 h-9 text-sm';
  const dotSize = size === 'sm' ? 'w-2 h-2' : size === 'lg' ? 'w-3 h-3' : 'w-2.5 h-2.5';
  const initial = (name || 'A').slice(0, 1).toUpperCase();
  const statusInfo = status ? STATUS_DOT[status] : null;
  const isOffline = status === 'offline';

  return (
    <div className="relative inline-flex shrink-0 select-none">
      <div
        className={`${dims} rounded-xl flex items-center justify-center font-semibold text-white shadow-xs transition-all ${
          isOffline ? 'opacity-45 grayscale' : ''
        }`}
        style={{
          background: `linear-gradient(135deg, ${color}, ${color}CC)`,
        }}
      >
        {initial}
      </div>
      {statusInfo && (
        <span
          title={statusInfo.label}
          className={`absolute -bottom-0.5 -right-0.5 ${dotSize} rounded-full ring-2 ring-white ${
            statusInfo.pulse ? 'animate-pulse' : ''
          }`}
          style={{ backgroundColor: statusInfo.bg }}
        />
      )}
    </div>
  );
};
