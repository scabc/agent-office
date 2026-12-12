import { useId, useState } from 'react';
import { OfficeViewIcon, ArrowRightIcon } from './icons';
import type { AgentPublic, TaskItem } from '@shared/types';
import './compactOffice.css';

export function CompactOffice({ agents, tasks, onTask, onFull }: {
  agents: AgentPublic[]; tasks: TaskItem[]; onTask: (task: TaskItem) => void; onFull: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const active = tasks.filter(task => task.status !== 'done' && (task.active_run_id || task.status === 'in_progress' || task.status === 'review'));
  const online = agents.filter(agent => agent.status !== 'offline').length;
  const name = (id?: string | null) => agents.find(agent => agent.id === id)?.name;
  return <div className="co">
    <button type="button" className="co-trigger" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(value => !value)}>
      <OfficeViewIcon size={16}/><strong>办公室</strong>
      <span>{online} 在线 · {active.length} 项未结</span>
      <span aria-hidden="true">{open ? '−' : '+'}</span>
    </button>
    {open && <section id={id} className="co-panel" aria-label="办公室小窗" onKeyDown={event => {
      if (event.key === 'Escape') {
        setOpen(false);
        event.currentTarget.parentElement?.querySelector('button')?.focus();
      }
    }}>
      <header><span>OFFICE / LIVE</span><button type="button" onClick={onFull}>打开完整像素办公室 <ArrowRightIcon size={12}/></button></header>
      {agents.length > 0 && <div className="co-floor" aria-label="实时工位">
        {agents.slice(0, 8).map(agent => {
          const busy = active.some(task => Boolean(task.active_run_id) &&
            (task.status === 'review' ? task.reviewer_agent_id : task.assignee_agent_id) === agent.id);
          return <span key={agent.id} className="co-station" data-state={agent.status === 'offline' ? 'offline' : busy ? 'busy' : 'online'}
            title={agent.name} aria-label={agent.name}><i/></span>;
        })}
        {agents.length > 8 && <small>+{agents.length - 8}</small>}
      </div>}
      {!active.length && <p>暂无进行中或待验收的任务。</p>}
      {active.length > 0 && <ul>{active.map(task => {
        const review = task.status === 'review';
        const reviewing = review && Boolean(task.reviewer_agent_id);
        const owner = name(reviewing ? task.reviewer_agent_id : task.assignee_agent_id);
        const label = reviewing ? (task.relay_state === 'running' ? '复核中' : task.relay_state === 'blocked' ? '复核受阻' : task.relay_state === 'reported' ? '待验收' : '待送复核')
          : review ? '待验收' : task.waiting_for ? '待补充' : task.last_error ? '执行受阻' : task.active_run_id ? '制作中' : '待继续';
        return <li key={task.id}><button type="button" title={task.title} onClick={() => onTask(task)}>
          <span className="co-desk" aria-hidden="true"/><span className="co-text"><strong>{task.title}</strong><small>{owner ?? '未指派'} · {label}</small></span><ArrowRightIcon size={13}/>
        </button></li>;
      })}</ul>}
    </section>}
  </div>;
}
