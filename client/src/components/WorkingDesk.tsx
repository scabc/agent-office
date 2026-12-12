import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ArrowRightIcon as ArrowRight, RoomIcon as FolderOpen, TaskBoardIcon as Inbox, EditIcon as SquarePen } from './icons';
import { suggestAcceptance } from '@shared/quickCommission';
import { canReceiveCommissionImages, canReviewCommissionImages } from '@shared/commissionCapabilities';
import { CommissionQuestion } from './CommissionQuestion';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { uploadCommissionImages } from './CommissionImages';
import { DeliveryReview } from './DeliveryReview';
import { CompactOffice } from './CompactOffice';
import './workingDesk.css';

export function WorkingDesk() {
  const { tasks, agents, approvals, rooms, activeRoomId, openTaskInBoard, openApprovalInGovernance, setViewMode } =
    useOfficeStore(useShallow((s) => ({
      tasks: s.tasks, agents: s.agents, approvals: s.approvals, rooms: s.rooms, activeRoomId: s.activeRoomId,
      openTaskInBoard: s.openTaskInBoard, openApprovalInGovernance: s.openApprovalInGovernance,
      setViewMode: s.setViewMode,
    })));
  const source = useOfficeStore((s) => s.commissionSource);
  const setSource = useOfficeStore((s) => s.openCommissionDraft);
  const [requiresImages, setRequiresImages] = useState(false);
  const [referenceFiles, setReferences] = useState<File[]>([]);
  const [brief, setBrief] = useState('');
  const [acceptance, setAcceptance] = useState<string | null>(null);
  const [detailed, setDetailed] = useState(false);
  const [question, setQuestion] = useState<import('@shared/types').TaskItem | null>(null);
  const extracted = suggestAcceptance(brief);
  const criterion = (acceptance ?? extracted).trim();
  const missingCriterion = Boolean(brief.trim() && !criterion);
  const [owner, setOwner] = useState('');
  const [reviewer, setReviewer] = useState('');
  const [autoReview, setAutoReview] = useState(false);
  const [busy, setBusy] = useState<'draft' | 'dispatch' | null>(null);
  const sending = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ id: string; title: string; message: string; failed?: boolean } | null>(null);
  const [formError, setFormError] = useState('');
  const [reviewId, setReviewId] = useState<string | null>(null);
  const reviewTask = tasks.find((t) => t.id === reviewId);
  useEffect(() => {
    if (source) { setBrief(source.text.slice(0, 12000)); setAcceptance(null); setOwner(source.agentId ?? ''); }
  }, [source]);
  const pending = approvals.filter((a) => a.status === 'pending');
  const queue = tasks.filter((t) => !t.active_run_id && (t.status === 'review' || t.waiting_for || t.last_error));
  const roomId = source?.roomId ?? activeRoomId;
  const room = rooms.find(r => r.id === roomId);
  const eligible = agents.filter(a => a.status !== 'offline' &&
    (room?.type !== 'meeting' || room.member_agent_ids?.includes(a.id)));
  const assignee = eligible.find(a => a.id === owner);
  const reviewerEligible = !reviewer || eligible.some(a=>a.id===reviewer && a.id!==owner &&
    (!(requiresImages || referenceFiles.length) || canReviewCommissionImages(a)));
  const dispatchBlock = !reviewerEligible ? '请重选复核员。' : !assignee ? '选好负责人即可派单，暂时不选也能存草稿。' :
    requiresImages && assignee.adapter_type !== 'local_cli' ? '自动交图需要本地 CLI；可先存草稿。' :
    referenceFiles.length > 0 && !canReceiveCommissionImages(assignee) ? '这位制作人收不到参考图，请换人或先存草稿。' : '';
  const drafts = tasks.filter(t => t.acceptance && t.status === 'todo' && !t.active_run_id && !t.last_error && !t.waiting_for);
  const activeRuns = tasks.filter(t => t.acceptance && t.active_run_id);
  const ongoing = tasks.filter((t) => t.active_run_id || t.status === 'in_progress').length;
  const recentTask = result && tasks.find(t => t.id === result.id);
  const recentStatus = recentTask?.status === 'done' ? '已验收' :
    recentTask?.status === 'review' ? '已提交，待验收' :
    recentTask?.waiting_for || recentTask?.last_error || result?.message;
  const ready = queue.filter(t => t.status === 'review' && (!t.reviewer_agent_id || t.relay_state === 'reported')).length;

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;
    const intent = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'dispatch' ? 'dispatch' : 'draft';
    const text = brief.trim();
    const automaticallyReview = autoReview && !requiresImages && !referenceFiles.length && eligible.some(a=>a.id===reviewer && a.adapter_type==='local_cli');
    if (!text || !criterion || !reviewerEligible || (intent === 'dispatch' && dispatchBlock)) return;
    sending.current = true; setBusy(intent); setFormError('');
    try {
      const refs = await uploadCommissionImages(referenceFiles);
      const { task } = await api.createTask({
        room_id: roomId, source_message_id: source?.id, title: text.split('\n')[0].slice(0, 90), description: text,
        acceptance: criterion, assignee_agent_id: assignee?.id ?? null, reviewerAgentId: reviewer || undefined, autoReview: automaticallyReview,
        referenceImageIds: refs.map(r => r.id), requiresImages,
      });
      setBrief(''); setAcceptance(null); setReferences([]); setRequiresImages(false); setReviewer(''); setAutoReview(false);
      if (fileInput.current) fileInput.current.value = '';
      setSource(null);
      if (intent === 'draft') {
        setResult({ id: task.id, title: task.title, message: '草稿已保存，尚未派单' });
      } else {
        try {
          await api.dispatchTask(task.id);
          setResult({ id: task.id, title: task.title, message: `已派给 ${assignee?.name}，可在这里等回执` });
        } catch (err) {
          setResult({ id: task.id, title: task.title, failed: true, message: `委托已保存。派单未确认：${(err as Error).message}` });
        }
      }
    } catch (err) {
      setFormError((err as Error).message);
    } finally { sending.current = false; setBusy(null); }
  }

  return <section className="wd" aria-label="我的工作台">
    {reviewTask && <DeliveryReview task={reviewTask} close={() => setReviewId(null)}/>}
    <div className="wd-inner">
      <header className="wd-head">
        <p className="wd-kicker"><span/> AGENT OFFICE / WORKING DESK</p>
        <CompactOffice agents={agents} tasks={tasks} onFull={() => setViewMode('office')}
          onTask={(task) => task.status === 'review' && task.acceptance && task.receipt_message_id
            ? setReviewId(task.id) : openTaskInBoard(task.id)} />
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
          {queue.map((t) => <div key={t.id}><button className="wd-entry" onClick={() => t.waiting_for && t.clarification_options ? setQuestion(question?.id === t.id ? null : t) : t.status === 'review' && t.acceptance && t.receipt_message_id ? setReviewId(t.id) : openTaskInBoard(t.id)}>
            <span><small>{t.status === 'review' ? t.receipt_message_id ? t.relay_state === 'ready' ? '等提交复核' : t.relay_state === 'blocked' ? '复核受阻' : t.relay_state === 'running' ? '复核中' : '可验收' : '旧任务 · 待审查' : t.waiting_for ? '等补充' : '运行有问题'}</small><strong>{t.title}</strong>
            {t.status !== 'review' && <p>{t.waiting_for || t.last_error}</p>}</span><ArrowRight size={17}/></button>
            {question?.id === t.id && <CommissionQuestion task={question} close={() => setQuestion(null)} open={() => openTaskInBoard(t.id)}/>}
          </div>)}
          {question && !queue.some(t => t.id === question.id) && <CommissionQuestion task={question} close={() => setQuestion(null)} open={() => openTaskInBoard(question.id)}/>}
          {activeRuns.length > 0 && <details className="wd-runs">
            <summary>执行中 · {activeRuns.length} 项</summary>
            {activeRuns.map(t => <button className="wd-entry" type="button" key={t.id} onClick={() => openTaskInBoard(t.id)}>
              <span><strong>{t.title}</strong></span><ArrowRight size={17}/>
            </button>)}
          </details>}
          {drafts.length > 0 && <details className="wd-runs">
            <summary>未派单 · {drafts.length} 项</summary>
            {drafts.map(t => <button className="wd-entry" type="button" key={t.id} onClick={() => openTaskInBoard(t.id)}>
              <span><strong>{t.title}</strong></span><ArrowRight size={17}/>
            </button>)}
          </details>}
          <footer className="wd-sheet-footer">{ready} 项待审查 · 运行中的任务不占这里</footer>
        </div>
        <form className="wd-form" onSubmit={(e) => void create(e)}>
          <div className="wd-section"><SquarePen size={17}/><h2>写一张委托单</h2></div>
          {source && <p className="wd-note">来源：已有对话 <button type="button" className="underline" onClick={() => setSource(null)}>解除关联</button></p>}
          {result && <div role={result.failed ? 'alert' : 'status'} className="wd-receipt">
            <div><strong>{result.title}</strong><p>{recentStatus}</p></div>
            <button type="button" className="wd-link" onClick={() => recentTask?.status === 'review' && recentTask.receipt_message_id ? setReviewId(result.id) : openTaskInBoard(result.id)}>
              {recentTask?.status === 'review' ? '看交付' : '打开委托'} <ArrowRight size={15}/>
            </button>
          </div>}
          {formError && <p className="wd-form-error" role="alert">{formError}</p>}
          <label>要做什么？<textarea required value={brief} maxLength={12000} onChange={(e) => setBrief(e.target.value)} placeholder="例如：统一这三张封面的字阶，只改标题，不动图形，导出三张 PNG"/></label>
          {detailed || missingCriterion ? <label>怎样才算交付？<textarea required value={acceptance ?? extracted} maxLength={2000}
            onChange={(e) => setAcceptance(e.target.value)} placeholder="只需要一句，例如：交三张 PNG，图形保留"/></label>
            : criterion && <div className="wd-criteria"><small>从原话提取的验收条件</small><p>{criterion}</p></div>}
          <button className="wd-link" type="button" onClick={() => setDetailed(x => !x)}>{detailed ? '收起详细条件' : '编辑验收条件'}</button>
          <label>参考图（可选）<input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple
            disabled={Boolean(busy)} onChange={(e) => {setReferences(Array.from(e.target.files ?? []));setAutoReview(false);}}/></label>
          <p className="wd-note">{referenceFiles.length && assignee ? `${referenceFiles.length} 张参考图将交给 ${assignee.name}；所选工具可能把图片发送给模型服务。` : '图片会随本单存档；派给支持图片输入的成员时才会传图。'}</p>
          <label className="wd-image-mode"><input type="checkbox" checked={requiresImages} onChange={(e) => {setRequiresImages(e.target.checked);setAutoReview(false);}} />
            交付必须有图片</label>
          {requiresImages && <p className="wd-note">本地 CLI 可自动交图；也可在验收台手动提交。</p>}
          <label>负责人<select value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">稍后指派</option>{eligible.map((a) => <option key={a.id} value={a.id}>{a.name}{a.adapter_type === 'local_cli' ? ' · 可自动交图' : canReceiveCommissionImages(a) ? ' · 可传参考图（看模型）' : ''}</option>)}</select></label>
          <details className="wd-runs"><summary>加一位独立复核员（可选）</summary>
            <label>复核负责人<select value={reviewer} onChange={e=>{setReviewer(e.target.value);setAutoReview(false);}}>
              <option value="">不启用独立复核</option>
              {eligible.filter(a=>a.id!==owner && (!(requiresImages || referenceFiles.length) || canReviewCommissionImages(a))).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
            </select></label><p className="wd-note">默认由你确认送交复核。需要传图片时始终手动确认。</p>
            {reviewer && !requiresImages && !referenceFiles.length && eligible.some(a=>a.id===reviewer&&a.adapter_type==='local_cli') &&
              <label className="wd-image-mode"><input type="checkbox" checked={autoReview} onChange={e=>setAutoReview(e.target.checked)}/>制作交付后自动交给此本地复核员</label>}
          </details>
          <div className="wd-dispatch-actions">
            <button className="wd-draft" type="submit" value="draft" disabled={Boolean(busy) || !reviewerEligible || !brief.trim() || !criterion}>
              {busy === 'draft' ? '保存中…' : '只存草稿'}
            </button>
            <button className="wd-primary" type="submit" value="dispatch" disabled={Boolean(busy) || Boolean(dispatchBlock) || !brief.trim() || !criterion}>
              {busy === 'dispatch' ? '派单中…' : assignee ? `派给 ${assignee.name}` : '直接派单'} <ArrowRight size={17}/>
            </button>
          </div>
          <p className="wd-note">{dispatchBlock || '直接派单会启动所选 Agent，审批规则不变。'}</p>
        </form>
      </div>
    </div>
  </section>;
}
