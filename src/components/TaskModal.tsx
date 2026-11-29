import { useState } from 'react';
import { useApi, useMutate } from '../state';
import { Button, Field, Modal, inputCls } from './ui';

export interface TaskDraft {
  id?: number; title?: string; description?: string; campaign_id?: string | null; owner_name?: string; due_date?: string | null;
  status?: string; priority?: string; source?: string; linked_insight?: string | null; evidence?: string | null;
}

export default function TaskModal({ initial, onClose, onSaved }: { initial: TaskDraft; onClose: () => void; onSaved?: (t: any) => void }) {
  const mutate = useMutate();
  const { data: camps } = useApi<any[]>('campaigns');
  const [t, setT] = useState<TaskDraft>({ status: 'todo', priority: 'medium', source: 'manual', ...initial });
  const [err, setErr] = useState('');
  const set = (k: keyof TaskDraft) => (e: any) => setT({ ...t, [k]: e.target.value });
  const save = async () => {
    if (!t.title?.trim()) { setErr('Title is required'); return; }
    try {
      const body = { title: t.title, description: t.description, campaign_id: t.campaign_id || null, owner_name: t.owner_name, due_date: t.due_date || null,
        status: t.status, priority: t.priority, source: t.source, linked_insight: t.linked_insight, evidence: t.evidence };
      const saved = t.id ? await mutate('PATCH', `tasks/${t.id}`, body) : await mutate('POST', 'tasks', body);
      onSaved?.(saved); onClose();
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <Modal title={t.id ? 'Edit task' : 'New task'} onClose={onClose}>
      <div className="grid gap-3">
        <Field label="Title"><input className={inputCls} value={t.title ?? ''} onChange={set('title')} autoFocus /></Field>
        <Field label="Description"><textarea className={inputCls} rows={3} value={t.description ?? ''} onChange={set('description')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Campaign"><select className={inputCls} value={t.campaign_id ?? ''} onChange={set('campaign_id')}>
            <option value="">None</option>{camps?.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_id} {c.campaign_name}</option>)}
          </select></Field>
          <Field label="Owner"><input className={inputCls} value={t.owner_name ?? ''} onChange={set('owner_name')} /></Field>
          <Field label="Due date"><input type="date" className={inputCls} value={t.due_date?.slice(0, 10) ?? ''} onChange={set('due_date')} /></Field>
          <Field label="Priority"><select className={inputCls} value={t.priority} onChange={set('priority')}>{['low', 'medium', 'high'].map((p) => <option key={p}>{p}</option>)}</select></Field>
          <Field label="Status"><select className={inputCls} value={t.status} onChange={set('status')}>{['todo', 'in_progress', 'done', 'blocked'].map((p) => <option key={p}>{p}</option>)}</select></Field>
          <Field label="Source"><input className={inputCls} value={t.source} disabled /></Field>
        </div>
        {t.linked_insight && <Field label="Linked insight"><textarea className={inputCls} rows={2} value={t.linked_insight} onChange={set('linked_insight')} /></Field>}
        {t.evidence && <Field label="Evidence"><textarea className={inputCls} rows={2} value={t.evidence} onChange={set('evidence')} /></Field>}
        {err && <div className="text-xs text-rose-700">{err}</div>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button kind="primary" onClick={save}>Save task</Button></div>
      </div>
    </Modal>
  );
}
