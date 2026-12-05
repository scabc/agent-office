import React from 'react';
import type { AgentPublic, ApprovalCardMeta, Message } from '@shared/types';
import { useOfficeStore } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import { ApprovalsIcon, ArrowRightIcon, CoinsIcon, WarningIcon } from './icons';

interface ApprovalCardProps {
  message: Message;
  meta: ApprovalCardMeta;
  agent?: AgentPublic;
  highlighted?: boolean;
}

export const ApprovalCard: React.FC<ApprovalCardProps> = React.memo(({
  message,
  meta,
  agent,
  highlighted,
}) => {
  const openApprovalInGovernance = useOfficeStore((s) => s.openApprovalInGovernance);

  const isPending = meta.status === 'pending';
  const isExecuted = meta.status === 'executed' || meta.status === 'approved';
  const isRejected = meta.status === 'rejected';

  const tintClass = isPending
    ? 'border-amber-300/90'
    : isExecuted
      ? 'border-emerald-300/80'
      : isRejected
        ? ''
        : 'border-rose-300/80';

  const leftBar = isPending
    ? 'bg-amber-500'
    : isExecuted
      ? 'bg-emerald-500'
      : isRejected
        ? 'bg-gray-400'
        : 'bg-rose-500';

  return (
    <div
      id={`msg-${message.id}`}
      className={`ao-surface-card relative overflow-hidden transition-all ${tintClass} ${
        highlighted ? 'ring-2 ring-amber-400 ring-offset-2' : ''
      }`}
    >
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${leftBar}`} />
      <div className="p-3.5 pl-4 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {agent && (
              <AvatarBadge name={agent.name} color={agent.color} status={agent.status} size="sm" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-gray-900">
                  {agent?.name || 'Agent'} 发起权限申请
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-medium ${
                    meta.category === 'spend'
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-orange-100 text-orange-900'
                  }`}
                >
                  {meta.category === 'spend' ? (
                    <>
                      <CoinsIcon size={12} />
                      <span>花钱动作 · ${meta.estimatedCost.toFixed(2)}</span>
                    </>
                  ) : (
                    <>
                      <WarningIcon size={12} />
                      <span>不可撤销动作</span>
                    </>
                  )}
                </span>
              </div>
              <h4 className="text-sm font-semibold text-gray-900 mt-1">{meta.title}</h4>
            </div>
          </div>

          <span
            className={`text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0 ${
              isPending
                ? 'bg-amber-100 text-amber-800'
                : isExecuted
                  ? 'bg-emerald-100 text-emerald-800'
                  : isRejected
                    ? 'bg-gray-200 text-gray-700'
                    : 'bg-rose-100 text-rose-800'
            }`}
          >
            {isPending
              ? '待批准'
              : isExecuted
                ? '已批准并执行'
                : isRejected
                  ? '已拒绝'
                  : '执行失败'}
          </span>
        </div>

        <p className="text-xs text-gray-700 leading-relaxed">{meta.summary}</p>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] text-gray-400 font-mono ao-tabular">
            #{meta.approvalId}
          </span>
          <button
            type="button"
            onClick={() => openApprovalInGovernance(meta.approvalId)}
            className={`ao-btn ${isPending ? 'ao-btn-warning' : 'ao-btn-ghost'}`}
          >
            <ApprovalsIcon size={14} active={isPending} />
            <span>{isPending ? '前往审批中心处理' : '在治理中心查看审计'}</span>
            <ArrowRightIcon size={13} />
          </button>
        </div>
      </div>
    </div>
  );
});
