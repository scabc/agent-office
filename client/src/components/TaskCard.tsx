import React from 'react';
import type { TaskCardMeta } from '@shared/types';
import { useOfficeStore } from '../store/useOfficeStore';
import { ArrowRightIcon, CheckIcon, ExternalLinkIcon, TaskBoardIcon } from './icons';

interface TaskCardProps {
  meta: TaskCardMeta;
}

export const TaskCard: React.FC<TaskCardProps> = React.memo(({ meta }) => {
  const setTasksViewMode = useOfficeStore((s) => s.setTasksViewMode);

  return (
    <div className="ao-surface-card px-3.5 py-2.5 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-900">
          {meta.status === 'done' ? (
            <CheckIcon size={14} className="text-emerald-600" active />
          ) : (
            <TaskBoardIcon size={14} className="text-indigo-600" />
          )}
          <span>{meta.title}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {typeof meta.cost === 'number' && meta.cost > 0 && (
            <span className="text-[11px] px-1.5 py-0.5 rounded-[6px] bg-black/[0.05] text-gray-600 font-mono ao-tabular">
              -${meta.cost.toFixed(2)}
            </span>
          )}
          <button
            type="button"
            onClick={() => setTasksViewMode('board')}
            className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-indigo-600 hover:underline cursor-pointer"
          >
            <span>任务看板</span>
            <ArrowRightIcon size={11} />
          </button>
        </div>
      </div>
      <p className="text-xs text-gray-600 leading-relaxed">{meta.summary}</p>
      {meta.links && meta.links.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {meta.links.map((lk, i) => (
            <a
              key={i}
              href={lk.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline"
            >
              <ExternalLinkIcon size={12} />
              {lk.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
});
