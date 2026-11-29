import { useState } from 'react';
import { useApi, useApp } from '../state';
import { Badge, Button, Card, ErrorBox, Field, Loading, Numbers, PageHeader, Table, fmt, inputCls } from '../components/ui';
import TaskModal, { type TaskDraft } from '../components/TaskModal';

const SEV: Record<string, 'red' | 'indigo' | 'slate'> = { high: 'red', medium: 'indigo', info: 'slate' };
const KINDS: Record<string, string> = { bottleneck: 'Bottleneck', drop_off: 'Biggest drop-off', pace: 'Pace', budget: 'Budget pace', change_driver: 'Change driver', opt_out: 'Opt-outs', efficiency: 'Efficiency', flag: 'Threshold flag' };

export default function Diagnose() {
  const ins = useApi<any[]>('insights');
  const bot = useApi<any>('bottlenecks');
  const dq = useApi<any>('data-quality');
  const { data: camps } = useApi<any[]>('campaigns');
  const [kind, setKind] = useState('');
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  if (ins.error) return <ErrorBox error={ins.error} />;
  const list = (ins.data ?? []).filter((i) => !kind || i.kind === kind);
  const owner = (cid: string | null) => camps?.find((c) => c.campaign_id === cid)?.owner_name ?? '';
  return (
    <div className="space-y-4">
      <PageHeader title="Diagnose">
        <span className="text-xs text-muted">Every insight is computed by code from the current data. The numbers it rests on are shown with it.</span>
      </PageHeader>
      <div className="grid 2xl:grid-cols-[1fr_400px] gap-4 items-start">
        <Card title={`Insights (${list.length})`} actions={
          <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter insights">
            <option value="">All types</option>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>}>
          {!ins.data ? <Loading what="insights" /> : (
            <ul className="space-y-2">
              {list.map((i) => (
                <li key={i.id} className="border border-line rounded-md p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1"><Badge tone={SEV[i.severity]}>{i.severity}</Badge><Badge>{KINDS[i.kind] ?? i.kind}</Badge>{i.campaign_id && <Badge tone="blue">{i.campaign_id}</Badge>}</div>
                      <div className="font-medium text-sm">{i.title}</div>
                      <p className="text-sm text-muted mt-0.5">{i.text}</p>
                    </div>
                    <Button small onClick={() => setDraft({ title: `Act on: ${i.title}`, campaign_id: i.campaign_id, owner_name: owner(i.campaign_id), linked_insight: i.text, evidence: JSON.stringify(i.numbers), priority: i.severity === 'high' ? 'high' : 'medium' })}>Make task</Button>
                  </div>
                  <details className="mt-2"><summary className="text-xs text-accent cursor-pointer">Numbers used</summary><div className="mt-2 bg-slate-50 rounded p-2"><Numbers data={i.numbers} /></div></details>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-4">
          <ComparePeriods />
          <Card title="Data quality at this snapshot">
            {!dq.data ? <Loading /> : (
              <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-sm">
                {[
                  ['Check-in rows / unique IDs', `${fmt.int(dq.data.checkin_rows)} / ${fmt.int(dq.data.checkin_unique_ids)}`],
                  ['Duplicate check-in rows', fmt.int(dq.data.checkin_duplicate_rows)],
                  ['Denied / pending check-ins', `${fmt.int(dq.data.checkin_denied)} / ${fmt.int(dq.data.checkin_pending)}`],
                  ['Admitted check-ins by non-external people', fmt.int(dq.data.checkin_non_external_admitted)],
                  ['Duplicate daily marketing rows', fmt.int(dq.data.daily_duplicate_rows)],
                  ['Vendor credit rows (negative spend)', `${fmt.int(dq.data.negative_spend_rows)} (${fmt.inr(dq.data.negative_spend_total)})`],
                  ['Duplicate status history rows', fmt.int(dq.data.history_duplicate_rows)],
                  ['Duplicate interaction rows', fmt.int(dq.data.interaction_duplicate_rows)],
                  ['Registrations by internal / test people', fmt.int(dq.data.registrations_non_external)],
                  ['People by type', Object.entries(dq.data.people_by_type).map(([k, v]) => `${k} ${v}`).join(', ')],
                ].map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="num text-right whitespace-nowrap">{v}</dd></div>)}
              </dl>
            )}
            <p className="text-xs text-muted mt-2">Duplicates are kept in raw tables and counted once in every metric. Non-external people are excluded from all external KPIs.</p>
          </Card>
        </div>
      </div>

      <Card title="Drop-off by step and campaign" info="people_to_reg">
        {!bot.data ? <Loading /> : (
          <>
            <p className="text-sm mb-2">Overall biggest drop: <b>{bot.data.overall_biggest_drop?.step}</b> ({fmt.pct(bot.data.overall_biggest_drop?.drop)} lost).</p>
            <Table dense rows={bot.data.by_campaign} rowKey={(r) => r.campaign_id} cols={[
              { key: 'campaign_name', label: 'Campaign' },
              ...bot.data.by_campaign[0]?.steps.map((s: any, idx: number) => ({
                key: `s${idx}`, label: s.step, align: 'right' as const, sortValue: (r: any) => r.steps[idx].rate,
                render: (r: any) => { const st = r.steps[idx]; const bad = st.gap_vs_overall_pts != null && st.gap_vs_overall_pts < -5;
                  return <span className={bad ? 'text-rose-700 font-medium' : ''}>{fmt.pct(st.rate)} <span className="text-xs text-muted">({st.gap_vs_overall_pts > 0 ? '+' : ''}{st.gap_vs_overall_pts ?? 'n/a'} pts)</span></span>; },
              })) ?? [],
              { key: 'biggest', label: 'Biggest drop', render: (r) => r.biggest_drop_step?.step ?? 'n/a' },
            ]} />
            <p className="text-xs text-muted mt-2">Points are the gap vs the overall rate for that step. Red means more than 5 points worse than overall. {bot.data.note}</p>
          </>
        )}
      </Card>
      {draft && <TaskModal initial={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}

function ComparePeriods() {
  const { ws, asOf, attribution } = useApp();
  const add = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const [metric, setMetric] = useState('registrations');
  const [a, setA] = useState({ from: add(asOf, -13), to: add(asOf, -7) });
  const [b, setB] = useState({ from: add(asOf, -6), to: asOf });
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState('');
  const run = async () => {
    setErr('');
    const r = await fetch(`/api/compare?ws=${ws}&as_of=${asOf}&attribution=${attribution}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ metric, period_a: a, period_b: b }) });
    const j = await r.json(); if (!r.ok) setErr(j.error); else setRes(j);
  };
  return (
    <Card title="What changed? Compare two periods">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Metric"><select className={inputCls} value={metric} onChange={(e) => setMetric(e.target.value)}>
          {['registrations', 'identified', 'attendees', 'spend', 'sessions', 'opted_out'].map((m) => <option key={m}>{m}</option>)}</select></Field>
        <div />
        <Field label="Period A from"><input type="date" className={inputCls} value={a.from} onChange={(e) => setA({ ...a, from: e.target.value })} /></Field>
        <Field label="Period A to"><input type="date" className={inputCls} value={a.to} onChange={(e) => setA({ ...a, to: e.target.value })} /></Field>
        <Field label="Period B from"><input type="date" className={inputCls} value={b.from} onChange={(e) => setB({ ...b, from: e.target.value })} /></Field>
        <Field label="Period B to"><input type="date" className={inputCls} value={b.to} onChange={(e) => setB({ ...b, to: e.target.value })} /></Field>
      </div>
      <div className="mt-2"><Button kind="primary" small onClick={run}>Compare</Button></div>
      {err && <div className="text-xs text-rose-700 mt-2">{err}</div>}
      {res && (
        <div className="mt-3 text-sm">
          <p>{metric}: <b className="num">{fmt.int(res.total_a)}</b> → <b className="num">{fmt.int(res.total_b)}</b> ({res.change >= 0 ? '+' : ''}{fmt.int(res.change)}, {fmt.pct(res.pct_change)}).</p>
          <Table dense rows={res.by_campaign.slice(0, 5)} cols={[
            { key: 'campaign_name', label: 'Campaign' }, { key: 'change', label: 'Change', align: 'right', render: (r) => `${r.change >= 0 ? '+' : ''}${fmt.int(r.change)}` },
            { key: 'share_of_change', label: 'Share of change', align: 'right', render: (r) => fmt.pct(r.share_of_change, 0) },
          ]} />
          <p className="text-xs text-muted mt-1">{res.note}</p>
        </div>
      )}
    </Card>
  );
}
