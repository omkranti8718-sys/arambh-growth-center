import { useState } from 'react';
import { useApi, useApp, useMutate } from '../state';
import { Badge, Button, Card, ErrorBox, Loading, PageHeader, Table, fmt, inputCls } from '../components/ui';
import TaskModal, { type TaskDraft } from '../components/TaskModal';

const STATUSES = [['todo', 'To do'], ['in_progress', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']] as const;
const PRI: Record<string, 'red' | 'indigo' | 'slate'> = { high: 'red', medium: 'indigo', low: 'slate' };

export default function Tasks() {
  const [owner, setOwner] = useState('');
  const [campaign, setCampaign] = useState('');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [overdue, setOverdue] = useState(false);
  const { data, error } = useApi<any[]>('tasks', { owner, campaign_id: campaign, overdue: overdue ? 'true' : undefined });
  const { data: camps } = useApi<any[]>('campaigns');
  const { asOf } = useApp();
  const mutate = useMutate();
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  if (error) return <ErrorBox error={error} />;
  const del = async (t: any) => { if (confirm(`Delete task "${t.title}"? This cannot be undone.`)) await mutate('DELETE', `tasks/${t.id}`); };
  const move = (id: number, status: string) => mutate('PATCH', `tasks/${id}`, { status });
  const isOverdue = (t: any) => t.due_date && t.due_date < asOf && t.status !== 'done';
  return (
    <div className="space-y-4">
      <PageHeader title="Tasks">
        <div className="flex flex-wrap items-center gap-2">
          <input className={inputCls} placeholder="Filter by owner" value={owner} onChange={(e) => setOwner(e.target.value)} />
          <select className={inputCls} value={campaign} onChange={(e) => setCampaign(e.target.value)} aria-label="Campaign filter">
            <option value="">All campaigns</option>{camps?.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_id} {c.campaign_name}</option>)}
          </select>
          <label className="text-xs text-muted flex items-center gap-1"><input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />Overdue at snapshot</label>
          <div className="border border-line rounded-md overflow-hidden text-sm">
            {(['board', 'list'] as const).map((v) => <button key={v} onClick={() => setView(v)} className={`px-3 py-1.5 ${view === v ? 'bg-accent text-white' : 'bg-white text-muted'}`}>{v === 'board' ? 'Board' : 'List'}</button>)}
          </div>
          <Button kind="primary" onClick={() => setDraft({})}>New task</Button>
        </div>
      </PageHeader>
      {!data ? <Loading what="tasks" /> : view === 'board' ? (
        <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3">
          {STATUSES.map(([s, label]) => {
            const items = data.filter((t) => t.status === s);
            return (
              <div key={s} className="bg-slate-100/70 rounded-lg p-2 min-h-[200px]" onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (dragId != null) move(dragId, s); setDragId(null); }}>
                <div className="text-xs font-semibold text-muted px-1 pb-2">{label} · {items.length}</div>
                <div className="space-y-2">
                  {items.map((t) => (
                    <div key={t.id} draggable onDragStart={() => setDragId(t.id)} className="bg-white border border-line rounded-md p-2.5 cursor-grab">
                      <div className="flex items-start justify-between gap-2">
                        <button className="text-sm font-medium text-left hover:text-accent" onClick={() => setDraft(t)}>{t.title}</button>
                        <Badge tone={PRI[t.priority]}>{t.priority}</Badge>
                      </div>
                      {t.description && <p className="text-xs text-muted mt-1 line-clamp-2">{t.description}</p>}
                      <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[11px] text-muted">
                        {t.campaign_id && <Badge tone="blue">{t.campaign_id}</Badge>}
                        {t.source === 'ai' && <Badge tone="indigo">AI</Badge>}
                        <span>{t.owner_name || 'No owner'}</span>
                        <span className={isOverdue(t) ? 'text-rose-700 font-medium' : ''}>· due {fmt.date(t.due_date)}{isOverdue(t) ? ' (overdue)' : ''}</span>
                      </div>
                      {t.linked_insight && <p className="text-[11px] text-muted mt-1 border-l-2 border-accent-soft pl-1.5 line-clamp-2">{t.linked_insight}</p>}
                      <div className="flex gap-1 mt-2">
                        <select className="text-[11px] border border-line rounded px-1 py-0.5" value={t.status} onChange={(e) => move(t.id, e.target.value)} aria-label="Status">
                          {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                        <button className="text-[11px] text-rose-700 ml-auto" onClick={() => del(t)}>Delete</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card><div className="pt-3"><Table rows={data} rowKey={(r) => String(r.id)} onRowClick={(t) => setDraft(t)} cols={[
          { key: 'title', label: 'Task', render: (t) => <span className="whitespace-normal font-medium">{t.title}</span> },
          { key: 'campaign_id', label: 'Campaign' }, { key: 'owner_name', label: 'Owner' },
          { key: 'due_date', label: 'Due', render: (t) => <span className={isOverdue(t) ? 'text-rose-700' : ''}>{fmt.date(t.due_date)}</span> },
          { key: 'status', label: 'Status' }, { key: 'priority', label: 'Priority' },
          { key: 'source', label: 'Source', render: (t) => (t.source === 'ai' ? <Badge tone="indigo">AI</Badge> : 'manual') },
          { key: 'updated_at', label: 'Updated', render: (t) => new Date(t.updated_at).toLocaleString('en-IN') },
          { key: 'x', label: '', render: (t) => <button className="text-xs text-rose-700" onClick={(e) => { e.stopPropagation(); del(t); }}>Delete</button> },
        ]} /></div></Card>
      )}
      <p className="text-xs text-muted">Drag cards between columns to change status. Tasks are saved to the database and kept after refresh. Tasks created by the AI Analyst are marked AI and link to the insight they came from.</p>
      {draft && <TaskModal initial={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}
