import React, { useEffect, useRef, useState } from 'react';
import type { AttachmentRef, CommissionDelivery, ImageReviewPin, TaskItem } from '@shared/types';
import { CommissionImages, uploadCommissionImages } from './CommissionImages';
import { ReviewImagePins } from './ReviewImagePins';
import { canReviewCommissionImages } from '@shared/commissionCapabilities';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { ArrowRightIcon, CloseIcon } from './icons';
import './deliveryReview.css';

type Results = { key: string; rows?: CommissionDelivery[]; references?: AttachmentRef[]; error?: string };
export function DeliveryReview({ task, close }: { task: TaskItem; close: () => void }) {
  return <ReviewDialog key={task.id} task={task} close={close}/>;
}
function ReviewDialog({ task, close }: { task: TaskItem; close: () => void }) {
  const panel = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Results | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [note, setNote] = useState('');
  const [pinDrafts, setPinDrafts] = useState<Record<string,ImageReviewPin[]>>({});
  const [previewMode,setPreviewMode] = useState(true);
  const [pinMode,setPinMode] = useState(false);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [imageEvidence, setImageEvidence] = useState('');
  const [bad, setBad] = useState('');
  const [replaceOpen,setReplaceOpen] = useState(false);
  const [nextReviewer,setNextReviewer] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, retry] = useState(0);
  const key = [task.id, task.receipt_message_id, task.status, task.updated_at, reload].join('/');
  const jump = useOfficeStore((s) => s.jumpToRoomMessage);
  const openTask = useOfficeStore((s) => s.openTaskInBoard);
  useEffect(() => {
    const dialog = panel.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    api.listDeliveries(task.id, ctrl.signal).then(({ deliveries, references }) => {
      if (!ctrl.signal.aborted) setData({ key, rows: deliveries, references });
    }).catch((err: Error) => { if (!ctrl.signal.aborted) setData({ key, error: err.message }); });
    return () => ctrl.abort();
  }, [key, task.id]);
  const rows = data?.key === key ? data.rows : undefined;
  const current = rows?.find((v) => v.receipt_id === picked) ?? rows?.[0];
  const index = rows?.findIndex((v) => v.receipt_id === current?.receipt_id) ?? -1;
  const previous = index >= 0 ? rows?.[index + 1] : undefined;
  const canSubmit = task.status === 'todo' && !task.active_run_id;
  const isCurrent = current?.receipt_id === task.receipt_message_id && task.status === 'review';
  const waitingReview = Boolean(task.reviewer_agent_id && task.relay_state !== 'reported');
  const actionable = Boolean(current && isCurrent && !waitingReview);
  const pins = current ? pinDrafts[current.receipt_id] ?? [] : [];
  const validPins = pins.filter(p=>p.note.trim());
  const mayRevise = Boolean((note.trim() || validPins.length) && validPins.length === pins.length);
  function editPins(next: ImageReviewPin[]) {
    if(current) setPinDrafts(x=>({...x,[current.receipt_id]:next}));
  }
  const agents = useOfficeStore(s=>s.agents);
  const room = useOfficeStore(s=>s.rooms.find(r=>r.id===task.room_id));
  const reviewer = agents.find(a=>a.id===task.reviewer_agent_id);
  const reviewHasImages = Boolean(current?.images?.length || data?.references?.length);
  const eligible = agents.filter(a => a.status !== 'offline' && a.id !== task.assignee_agent_id
    && a.id !== task.reviewer_agent_id && (room?.type !== 'meeting' || room.member_agent_ids?.includes(a.id))
    && (!reviewHasImages || canReviewCommissionImages(a)));
  async function replaceReviewer(event: React.FormEvent) {
    event.preventDefault();
    if (!current || !isCurrent || task.active_run_id || busy || !eligible.some(a=>a.id===nextReviewer)) return;
    setBusy(true);setBad('');
    try {
      await api.replaceReviewer(task.id,{receiptId:current.receipt_id,reviewerAgentId:nextReviewer,authorize:true});
      setReplaceOpen(false);setNextReviewer('');retry(i=>i+1);
    } catch(err) {setBad((err as Error).message);}
    finally {setBusy(false);}
  }
  async function relay() {
    if (!current || !isCurrent || !waitingReview || !task.reviewer_agent_id || task.active_run_id || busy) return;
    setBusy(true);setBad('');
    try{await api.runRelayReview(task.id,current.receipt_id,task.reviewer_agent_id);}
    catch(err){setBad((err as Error).message);}
    finally{setBusy(false);}
  }
  async function decide(decision: 'accept' | 'revise') {
    if (!actionable || !current || busy || (decision === 'revise' && !mayRevise)) return;
    setBusy(true);setBad('');
    try { await api.reviewTask(task.id, { receiptId: current.receipt_id, decision, note: note.trim() || undefined, pins: decision === 'revise' ? validPins : undefined });close(); }
    catch (err) { setBad((err as Error).message); }
    finally { setBusy(false); }
  }
  async function submitImages(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || busy || !imageEvidence.trim()) return;
    setBusy(true);setBad('');
    try {
      const refs = await uploadCommissionImages(imageFiles);
      await api.submitDeliveryImages(task.id, { evidence: imageEvidence.trim(), imageIds: refs.map(r => r.id) });
      setPicked(null);setCompare(false);setImageFiles([]);setImageEvidence('');retry(i => i + 1);
    } catch (err) { setBad((err as Error).message); }
    finally { setBusy(false); }
  }
  return <dialog className="dr" ref={panel} aria-labelledby="delivery-title" onCancel={(e) => { e.preventDefault();if (!busy) close(); }}>
    <header className="dr-header"><div><p className="dr-eyebrow">AGENT OFFICE / DELIVERY REVIEW</p><h2 id="delivery-title">{task.title}</h2></div>
      <button type="button" className="dr-button" aria-label="关闭验收台" disabled={busy} onClick={close}><CloseIcon size={20}/></button></header>
    <div className="dr-layout">
      <aside className="dr-rail"><h3>交付版本</h3>
        {!rows && data?.key !== key && <p role="status">正在读取版本…</p>}
        {data?.key === key && data.error && <><p role="alert">{data.error}</p><button className="dr-button" onClick={() => retry((i) => i + 1)}>重新读取</button></>}
        {rows?.length === 0 && <p>还没有可审阅的交付。</p>}
        {rows?.map((r,i) => <button key={r.receipt_id} type="button" aria-pressed={current?.receipt_id === r.receipt_id} onClick={() => {setPicked(r.receipt_id);setCompare(false);setPinMode(false);}}
          className="dr-version"><strong>{rows.length < 50 ? '版本 ' + (rows.length - i) : i === 0 ? '当前版本' : '更早 · ' + i}</strong>
          <span>{r.decision === 'accept' ? '已通过' : r.decision === 'revise' ? '已退回' : '已提交'}</span></button>)}
        <button type="button" className="dr-button dr-task" onClick={() => {close();openTask(task.id);}}>查看完整委托 <ArrowRightIcon size={16}/></button>
      </aside>
      <main className="dr-main">
        {Boolean(data?.key === key && data.references?.length) && <details className="dr-criteria">
          <summary>原始参考图 · {data?.references?.length} 张</summary><CommissionImages images={data!.references!}/>
        </details>}
        {canSubmit && <form className="dr-submit" onSubmit={submitImages}>
          <h3>附上交付图</h3>
          <p>用于从外部工具带回结果；此版本会标为「手动提交」。</p>
          <label>交付图<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple required
            onChange={(e) => setImageFiles(Array.from(e.target.files ?? []))}/></label>
          <label>交付说明<textarea required maxLength={16000} value={imageEvidence} onChange={e => setImageEvidence(e.target.value)}/></label>
          <button type="submit" className="dr-button dr-accept" disabled={busy || !imageFiles.length || !imageEvidence.trim()}>提交新版本</button>
        </form>}
        {bad && !actionable && <p role="alert">{bad}</p>}
        {current && <><div className="dr-tools"><h3>交付成果</h3>{previous && <button type="button" aria-pressed={compare} className="dr-button" onClick={() => setCompare((v) => !v)}>{compare ? '结束对比' : '与上一版对比'}</button>}</div>
          {actionable && !!current.images?.length && <button type="button" className="dr-button" aria-pressed={pinMode} onClick={()=>setPinMode(v=>!v)}>
            {pinMode ? '退出图上批注' : '在图上批注'}
          </button>}
          {!!current.images?.length && !pinMode && !compare && <button type="button" className="dr-button dr-view-toggle" aria-pressed={previewMode} onClick={()=>setPreviewMode(v=>!v)}>
            {previewMode ? '看全尺寸' : '看手机缩略图'}
          </button>}
          <div className={compare && previous ? 'dr-pair' : previewMode && !pinMode ? 'dr-thumbnail-view' : ''}>
            {compare && previous && <Deliverable row={previous} label="上一版" />}
            <Deliverable row={current} label={compare ? '所选版本' : current.origin === 'manual' ? '手动提交' : 'Agent 提交'}
              draftPins={pins} addPin={pinMode && actionable && pins.length < 12 ? p=>editPins([...pins,{...p,note:''}]) : undefined} />
          </div>
          {actionable && pins.length > 0 && <section className="dr-submit" aria-label="本版图上批注">
            {pins.map((p,i)=><div key={i} className="dr-pin-edit">
              <label>批注 {i+1} · {current.images?.find(a=>a.id===p.imageId)?.name}
                <input maxLength={240} value={p.note} placeholder="例如：标题向左移，保留原图形"
                  onChange={e=>editPins(pins.map((v,j)=>i===j ? {...v,note:e.target.value}:v))}/>
              </label><button type="button" className="dr-button" onClick={()=>editPins(pins.filter((_,j)=>i!==j))}>删掉 {i+1}</button>
            </div>)}
          </section>}
          {isCurrent && task.reviewer_agent_id && <section className="dr-submit">
            <h3>独立复核 · {reviewer?.name ?? '成员已移除'}</h3>
            <p>{task.relay_report || (task.relay_state === 'running' ? '复核运行中，尚未收到有效结论' :
              task.relay_state === 'blocked' ? task.last_error : task.auto_review ? '制作已交付；如果自动接棒未启动，可以手动送复核。' : '制作已交付，等待你确认送复核。')}</p>
            {waitingReview && reviewHasImages && <p className="dr-send-note">送审会把参考图和此版成果交给 {reviewer?.name ?? '所选复核员'} 的模型服务，送审记录留在当前房间。</p>}
            {waitingReview && <button type="button" className="dr-button" disabled={busy || Boolean(task.active_run_id)} onClick={()=>void relay()}>
              {task.relay_state === 'blocked' ? '只重试复核' : '送交复核'}
            </button>}
            {!task.active_run_id && <button type="button" className="dr-button" aria-expanded={replaceOpen} onClick={()=>{setReplaceOpen(v=>!v);setBad('');}}>
              {replaceOpen ? '取消换人' : '保留此版 · 换复核员'}
            </button>}
            {replaceOpen && <form className="dr-replace" onSubmit={replaceReviewer}>
              <label>新的复核员<select value={nextReviewer} onChange={e=>setNextReviewer(e.target.value)} required>
                <option value="">选择在线成员</option>
                {eligible.map(a=><option key={a.id} value={a.id}>{a.name} · {a.config_summary.model || a.config_summary.cliPreset || a.adapter_type}</option>)}
              </select></label>
              <p>{eligible.length ? '确认后保留原交付，取消自动送审。随后点「送交复核」才会把本单条件、参考图和当前成果发给这位成员。' : '暂无兼容且在线的复核员；这版交付会保留。'}</p>
              <button type="submit" className="dr-button" disabled={busy || !nextReviewer}>确认更换</button>
            </form>}
            {bad && (waitingReview || replaceOpen) && <p role="alert">{bad}</p>}
          </section>}
          {!!current.review_attempts?.length && <details className="dr-criteria">
            <summary>本版复核记录 · {current.review_attempts.length} 次</summary>
            <ol className="dr-review-log">{current.review_attempts.map(a=><li key={a.run_id}>
              <strong>{agents.find(v=>v.id===a.reviewer_agent_id)?.name ?? '历史复核员'}</strong>
              <time dateTime={a.created_at}>{new Date(a.created_at).toLocaleString()}</time>
              <p>{a.report || a.error || '运行中，未收到结论'}</p>
            </li>)}</ol>
          </details>}
          <details className="dr-criteria"><summary>对照验收条件</summary><p>{task.acceptance}</p></details>
          <div className="dr-meta">{current.origin !== 'manual' && <button type="button" className="dr-button" onClick={() => {close();void jump(task.room_id, current.receipt_id);}}>看原始回执</button>}
            <span>提交记录不代表已独立核验证据。</span></div>
        </>}
      </main>
    </div>
    {actionable && <footer className="dr-footer">
      <label>只改什么？<textarea value={note} maxLength={2000} placeholder="例如：第二条补上时间，其他保持不动。" onChange={(e) => setNote(e.target.value)} /></label>
      {bad && <p role="alert">{bad}</p>}
      <div><button type="button" className="dr-button" disabled={busy || !mayRevise} onClick={() => void decide('revise')}>退回此版</button>
      <button type="button" className="dr-button dr-accept" disabled={busy || pins.length > 0} onClick={() => void decide('accept')}>通过验收</button></div>
    </footer>}
  </dialog>;
}
function Deliverable({row,label,draftPins,addPin}: { row: CommissionDelivery; label: string; draftPins?: ImageReviewPin[];
  addPin?: (p: Omit<ImageReviewPin,'note'>)=>void }) {
  const visiblePins = draftPins?.length ? draftPins : row.pins ?? [];
  // Don't automatically embed remote content: opening a link is a deliberate reviewer action.
  const candidates = row.evidence.match(/https?:\/\/[^\s<>()\[\]"，。；]+/g) ?? [];
  const links = [...new Set(candidates)].filter((s) => {
    try { return ['http:', 'https:'].includes(new URL(s).protocol); } catch { return false; }
  }).slice(0, 10);
  return <article className="dr-paper"><div className="dr-paper-top"><h4>{label}</h4><time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString()}</time></div>
    {row.images?.length ? <ReviewImagePins images={row.images} pins={visiblePins} add={addPin}/> : null}
    {links.length > 0 && <div className="dr-links">{links.map((link) => <a href={link} key={link} target="_blank" rel="noopener noreferrer">{new URL(link).hostname} ↗</a>)}</div>}
    <div className="dr-evidence">{row.evidence}</div>
    {row.requested_changes && <p className="dr-annotation"><b>本版修改要求</b> {row.requested_changes}</p>}
    {!!row.pins?.length && <ol className="dr-pin-notes">{row.pins.map((p,i)=><li key={i}>
      <b>{i+1} · {row.images?.find(a=>a.id===p.imageId)?.name}</b> {p.note}</li>)}</ol>}
    {row.review_note && <p className="dr-annotation"><b>验收批注</b> {row.review_note}</p>}
  </article>;
}
