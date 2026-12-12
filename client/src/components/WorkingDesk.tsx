import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ArrowRightIcon as ArrowRight, RoomIcon as FolderOpen, TaskBoardIcon as Inbox, EditIcon as SquarePen } from './icons';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { uploadCommissionImages } from './CommissionImages';
import { DeliveryReview } from './DeliveryReview';
import './workingDesk.css';

export function WorkingDesk() {
  const { tasks, agents, approvals, activeRoomId, openTaskInBoard, openApprovalInGovernance, setViewMode, setError } =
    useOfficeStore(useShallow((s) => ({
      tasks: s.tasks, agents: s.agents, approvals: s.approvals, activeRoomId: s.activeRoomId,
      openTaskInBoard: s.openTaskInBoard, openApprovalInGovernance: s.openApprovalInGovernance,
      setViewMode: s.setViewMode, setError: s.setError,
    })));
  const source = useOfficeStore((s) => s.commissionSource);
  const setSource = useOfficeStore((s) => s.openCommissionDraft);
  const [requiresImages, setRequiresImages] = useState(false);
  const [referenceFiles, setReferences] = useState<File[]>([]);
  const [brief, setBrief] = useState('');
  const [acceptance, setAcceptance] = useState('');
  const [owner, setOwner] = useState('');
  const [busy, setBusy] = useState(false);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const reviewTask = tasks.find((t) => t.id === reviewId);
  useEffect(() => {
    if (source) { setBrief(source.text.slice(0, 12000)); setAcceptance(''); setOwner(source.agentId ?? ''); }
  }, [source]);
  const pending = approvals.filter((a) => a.status === 'pending');
  const queue = tasks.filter((t) => t.status === 'review' || t.waiting_for || t.last_error);
  const ongoing = tasks.filter((t) => t.active_run_id || t.status === 'in_progress').length;
  const ready = queue.filter((t) => t.status === 'review').length;

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = brief.trim();
    if (!text || !acceptance.trim()) return;
    setBusy(true);
    try {
      const refs = await uploadCommissionImages(referenceFiles);
      const { task } = await api.createTask({
        room_id: source?.roomId ?? activeRoomId, source_message_id: source?.id, title: text.split('\n')[0].slice(0, 90), description: text,
        acceptance: acceptance.trim(), assignee_agent_id: owner || null, referenceImageIds: refs.map(r => r.id), requiresImages,
      });
      setBrief(''); setAcceptance(''); setReferences([]);setRequiresImages(false);
      setSource(null);
      openTaskInBoard(task.id);
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  return <section className="wd" aria-label="我的工作台">
    {reviewTask && <DeliveryReview task={reviewTask} close={() => setReviewId(null)}/>}
    <div className="wd-inner">
      <header className="wd-head">
        <p className="wd-kicker"><span/> AGENT OFFICE / WORKING DESK</p>
        <button className="wd-link" onClick={() => setViewMode('office')}>查看像素办公室 <ArrowRight size={16}/></button>
      </header>
      <div className="wd-intro">
        <div><h1>我的工作台</h1><p>把事情放到桌上，回来只处理需要你的部分。</p></div>
        <span className="wd-count"><b>{ongoing}</b> 项正在进行</span>
      </div>
      <div className="wd-grid">
        <div className="wd-sheet">
          <div className="wd-section"><Inbox size={18}/><h2>待我处理</h2><span>{pending.length + queue.length}</span></div>
          {pending.length + queue.length === 0 && <div className="wd-empty"><FolderOpen size={32}/><strong>桌上很清静</strong><p>有结果或问题要你决定时，会出现在这里。</p></div>}
          {pending.map((a) => <button className="wd-entry" key={a.id} onClick={() => openApprovalInGovernance(a.id)}>
            <span><small>等待审批</small><strong>{a.title}</strong></span><ArrowRight size={17}/></button>)}
          {queue.map((t) => <button className="wd-entry" key={t.id} onClick={() => t.status === 'review' && t.acceptance && t.receipt_message_id ? setReviewId(t.id) : openTaskInBoard(t.id)}>
            <span><small>{t.status === 'review' ? t.receipt_message_id ? '可验收' : '旧任务 · 待审查' : t.waiting_for ? '等补充' : '运行有问题'}</small><strong>{t.title}</strong>
            {t.status !== 'review' && <p>{t.waiting_for || t.last_error}</p>}</span><ArrowRight size={17}/></button>)}
          <footer className="wd-sheet-footer">{ready} 项待审查 · 运行中的任务不占这里</footer>
        </div>
        <form className="wd-form" onSubmit={(e) => void create(e)}>
          <div className="wd-section"><SquarePen size={17}/><h2>写一张委托单</h2></div>
          {source && <p className="wd-note">来源：已有对话 <button type="button" className="underline" onClick={() => setSource(null)}>解除关联</button></p>}
          <label>要做什么？<textarea required value={brief} maxLength={12000} onChange={(e) => setBrief(e.target.value)} placeholder="例如：确认手机端能收到电脑发来的回复"/></label>
          <label>怎样才算交付？<textarea required value={acceptance} maxLength={2000} onChange={(e) => setAcceptance(e.target.value)} placeholder="例如：保留手机端收到回复的时间和可查证记录"/></label>
          <label>参考图（可选）<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple
            disabled={busy} onChange={(e) => setReferences(Array.from(e.target.files ?? []))}/></label>
          <p className="wd-note">图片会随任务存档；支持图片输入的模型可直接读取。</p>
          <label className="wd-image-mode"><input type="checkbox" checked={requiresImages} onChange={(e) => setRequiresImages(e.target.checked)} />
            交付必须有图片</label>
          {requiresImages && <p className="wd-note">本地 CLI 可自动交图；也可在验收台手动提交。</p>}
          <label>负责人<select value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">稍后指派</option>{agents.filter((a) => a.status !== 'offline').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <button className="wd-primary" type="submit" disabled={busy || !brief.trim() || !acceptance.trim()}>放到桌上 <ArrowRight size={17}/></button>
          <p className="wd-note">先生成委托单。确认后再派单，不会自动运行。</p>
        </form>
      </div>
    </div>
  </section>;
}
