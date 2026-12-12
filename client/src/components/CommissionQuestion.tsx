import React, { useState } from 'react';
import type { TaskItem } from '@shared/types';
import { api } from '../api/client';

export function CommissionQuestion({ task, close, open }: { task: TaskItem; close: () => void; open: () => void }) {
  return <QuestionForm key={task.receipt_message_id} task={task} close={close} open={open}/>;
}

function QuestionForm({task,close,open}: {task:TaskItem;close:()=>void;open:()=>void}) {
  const [answer,setAnswer] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [saved,setSaved] = useState(false);
  const options = JSON.parse(task.clarification_options || '[]') as string[];
  async function submit(value: string) {
    if (!value.trim() || busy || !task.receipt_message_id || saved) return;
    setBusy(true);setError('');
    try {
      await api.answerCommission(task.id,{ receiptId:task.receipt_message_id,answer:value.trim() });
      setSaved(true);
      try { await api.dispatchTask(task.id);close(); }
      catch(err) {setError('答复已存入原单。继续执行未确认：'+(err as Error).message);}
    } catch(err) {setError((err as Error).message);}
    finally {setBusy(false);}
  }
  return <div className="wd-question" aria-label="回答 Agent 的问题">
    <strong>Agent 在等你决定</strong>
    <p>{task.waiting_for}</p>
    {!saved && <><div className="wd-q-options">
      {options.map(o=><button type="button" className="wd-draft" key={o} disabled={busy} onClick={()=>void submit(o)}>{o}</button>)}
    </div><label>或者自己回答<textarea maxLength={2000} value={answer} onChange={e=>setAnswer(e.target.value)} /></label>
    <button type="button" className="wd-draft" disabled={busy||!answer.trim()} onClick={()=>void submit(answer)}>保存答复并继续</button>
    <p className="wd-note">选择答案或提交后，原负责人会继续这张委托。</p></>}
    {error && <p className="wd-form-error" role="alert">{error}</p>}
    <div className="wd-q-options">
      <button type="button" className="wd-link" disabled={busy} onClick={open}>查看完整委托</button>
      <button type="button" className="wd-link" disabled={busy} onClick={close}>收起</button>
    </div>
  </div>;
}
