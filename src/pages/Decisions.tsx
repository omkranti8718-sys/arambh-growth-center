import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi, useApp, useMutate } from '../state';
import { Button, Card, ErrorBox, Field, FlagBadge, Info, Loading, PageHeader, Table, fmt, inputCls } from '../components/ui';
import TaskModal, { type TaskDraft } from '../components/TaskModal';

export default function Decisions() {
  const { data, error } = useApi<any>('decisions');
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading what="decisions" />;
  const flags = Object.values(data.flags.byCampaign) as any[];
  const sub = data.flags.subunits as any[];
  const subCounts = sub.reduce((acc: any, s: any) => { const k = `${s.type}`; acc[k] ??= { stop: 0, change: 0, scale: 0 }; if (acc[k][s.flag] != null) acc[k][s.flag]++; return acc; }, {});
  return (
    <div className="space-y-4">
      <PageHeader title="Decisions">
        <span className="text-xs text-muted">Scale, change or stop for each campaign, from the editable rules below. {data.flags.note}</span>
      </PageHeader>

      <Card title="Threshold engine" info="flag">
        <div className="divide-y divide-line">
          {flags.map((r: any) => (
            <div key={r.campaign_id} className="py-3 grid md:grid-cols-[220px_1fr_auto] gap-3 items-start">
              <div className="flex items-center gap-2"><FlagBadge flag={r.flag} /><Link className="text-accent text-sm font-medium" to={`/campaigns/${r.campaign_id}`}>{r.campaign_id} {r.campaign_name}</Link></div>
              <div className="space-y-1.5">
                {r.rules.map((x: any) => (
                  <div key={x.rule_id} className="text-xs flex items-start gap-2">
                    <FlagBadge flag={x.flag} />
                    <span><b>{x.label}</b>: <span className="num">{x.value ?? 'n/a'}</span> <span className="text-muted">(scale {x.bands.scale}, stop {x.bands.stop}; n = {x.sample})</span><br /><span className="text-muted">{x.action}. {x.detail}</span></span>
                  </div>
                ))}
                {!r.rules.length && <span className="text-xs text-muted">No rule applies.</span>}
              </div>
              <div>{(r.flag === 'stop' || r.flag === 'change') && <Button small onClick={() => { const x = r.rules.find((y: any) => y.flag === r.flag); setDraft({ title: `${r.flag === 'stop' ? 'Stop / move budget' : 'Change'}: ${r.campaign_name}`, campaign_id: r.campaign_id, description: x.action, linked_insight: `${x.label} = ${x.value}. ${x.detail}`, priority: r.flag === 'stop' ? 'high' : 'medium' }); }}>Make task</Button>}</div>
            </div>
          ))}
        </div>
        {sub.length > 0 && (
          <p className="text-xs text-muted mt-3">Sub-unit flags: {Object.entries(subCounts).map(([k, v]: any) => `${k}s: ${v.stop} stop, ${v.change} change, ${v.scale} scale`).join(' · ')}. Open a campaign to see each chapter, fellow or location.</p>
        )}
      </Card>

      <div className="grid xl:grid-cols-2 gap-4 items-start">
        <Simulator campaigns={data.campaigns} />
        <Rice rows={data.rice} />
      </div>
      <Rules rules={data.rules} />
      {draft && <TaskModal initial={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}

function Simulator({ campaigns }: { campaigns: any[] }) {
  const { ws, asOf, attribution } = useApp();
  const withCost = campaigns.filter((c) => c.cost_per_attendee);
  const worst = [...withCost].sort((a, b) => b.cost_per_attendee - a.cost_per_attendee)[0];
  const best = [...withCost].sort((a, b) => a.cost_per_attendee - b.cost_per_attendee)[0];
  const [from, setFrom] = useState(worst?.campaign_id ?? '');
  const [to, setTo] = useState(best?.campaign_id ?? '');
  const [amount, setAmount] = useState(20000);
  const [res, setRes] = useState<any>(null);
  useEffect(() => { setFrom(worst?.campaign_id ?? ''); setTo(best?.campaign_id ?? ''); setRes(null); }, [ws]);
  const run = async () => {
    const r = await fetch(`/api/simulate?ws=${ws}&as_of=${asOf}&attribution=${attribution}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ from_campaign: from, to_campaign: to, amount_inr: amount }) });
    setRes(await r.json());
  };
  return (
    <Card title="Budget reallocation simulator">
      <div className="grid grid-cols-3 gap-2 items-end">
        <Field label="Move from"><select className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)}>{campaigns.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_id} {c.campaign_name}</option>)}</select></Field>
        <Field label="Move to"><select className={inputCls} value={to} onChange={(e) => setTo(e.target.value)}>{campaigns.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_id} {c.campaign_name}</option>)}</select></Field>
        <Field label="Amount (₹)"><input className={inputCls} type="number" step={5000} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
      </div>
      <div className="mt-2"><Button kind="primary" small onClick={run} disabled={!from || !to || from === to}>Simulate</Button></div>
      {res?.error && <div className="text-sm text-rose-700 mt-2">{res.error}</div>}
      {res && !res.error && (
        <div className="mt-3 text-sm space-y-2">
          <p>Net change: <b className={res.net_attendee_change >= 0 ? 'text-emerald-700' : 'text-rose-700'}>{res.net_attendee_change >= 0 ? '+' : ''}{res.net_attendee_change} attendees</b>.
            Projected total {fmt.int(res.projected_attendees_before)} → {fmt.int(res.projected_attendees_after)}.</p>
          <Table dense rows={[{ side: 'From', ...res.from, n: -res.from.attendees_lost }, { side: 'To', ...res.to, n: res.to.attendees_gained }]} cols={[
            { key: 'side', label: '' }, { key: 'campaign_name', label: 'Campaign' },
            { key: 'marginal_cost_per_attendee', label: 'Marginal ₹ / attendee', align: 'right', render: (r) => fmt.inr(r.marginal_cost_per_attendee) },
            { key: 'n', label: 'Attendees', align: 'right', render: (r) => `${r.n >= 0 ? '+' : ''}${r.n.toFixed(1)}` },
          ]} />
          <p className="text-xs text-muted">Basis: {res.basis}.</p>
          <ul className="text-xs text-muted list-disc pl-4">{res.assumptions.map((a: string) => <li key={a}>{a}</li>)}</ul>
          {res.warnings.length > 0 && <ul className="text-xs text-rose-800 list-disc pl-4">{res.warnings.map((a: string) => <li key={a}>{a}</li>)}</ul>}
        </div>
      )}
    </Card>
  );
}

function Rice({ rows }: { rows: any[] }) {
  const mutate = useMutate();
  const [edit, setEdit] = useState<Record<number, any>>({});
  const val = (r: any, k: string) => (edit[r.id]?.[k] ?? r[k]);
  const score = (r: any) => (Number(val(r, 'reach')) * Number(val(r, 'impact')) * Number(val(r, 'confidence'))) / Math.max(0.1, Number(val(r, 'effort')));
  const num = (r: any, k: string, step = 1) => (
    <input className={`${inputCls} w-20 text-right`} type="number" step={step} value={val(r, k)} onChange={(e) => setEdit({ ...edit, [r.id]: { ...edit[r.id], [k]: e.target.value } })} />
  );
  return (
    <Card title="RICE prioritisation of the 5 bets" info="rice">
      <Table dense rows={rows} rowKey={(r) => String(r.id)} initialSort={{ key: 'score', dir: -1 }} cols={[
        { key: 'bet', label: 'Bet', render: (r) => <span className="whitespace-normal">{r.rank}. {r.bet}</span> },
        { key: 'reach', label: 'Reach', render: (r) => num(r, 'reach', 100) },
        { key: 'impact', label: 'Impact', render: (r) => num(r, 'impact', 0.25) },
        { key: 'confidence', label: 'Conf.', render: (r) => num(r, 'confidence', 0.1) },
        { key: 'effort', label: 'Effort', render: (r) => num(r, 'effort', 0.5) },
        { key: 'score', label: 'Score', align: 'right', sortValue: (r) => score(r), render: (r) => fmt.int(score(r)) },
        { key: 'decision', label: 'Decision', render: (r) => <span className="text-xs">{r.decision}</span> },
        { key: 'save', label: '', render: (r) => edit[r.id] ? <Button small kind="primary" onClick={async () => { await mutate('PATCH', `data/rice_bets/${r.id}`, edit[r.id]); setEdit({ ...edit, [r.id]: undefined }); }}>Save</Button> : null },
      ]} />
      <p className="text-xs text-muted mt-2">Show-up Engine scores high because its reach is every registrant. Paid social is a capped test (not a bet): scale only if its cost per attendee comes within 1.5x of Chapters. Rejected: untracked billboards and celebrity-only hype, because they cannot be measured against attendance.</p>
    </Card>
  );
}

function Rules({ rules }: { rules: any[] }) {
  const mutate = useMutate();
  const [edit, setEdit] = useState<Record<number, any>>({});
  const [msg, setMsg] = useState('');
  const val = (r: any, k: string) => (edit[r.id]?.[k] ?? r[k]);
  const set = (r: any, k: string, v: any) => setEdit({ ...edit, [r.id]: { ...edit[r.id], [k]: v } });
  return (
    <Card title="Threshold rules (editable, saved to the database)" actions={<span className="text-xs text-muted">{msg}</span>}>
      <Table dense rows={rules} rowKey={(r) => String(r.id)} cols={[
        { key: 'applies_to', label: 'Applies to', render: (r) => (r.applies_to === '*' ? 'All campaigns' : r.applies_to) },
        { key: 'label', label: 'Rule', render: (r) => <span className="inline-flex items-center gap-1">{r.label}<Info text={`Metric: ${r.metric}. Direction: ${r.direction.replace('_', ' ')}. Scale: ${r.scale_action}. Change: ${r.change_action}. Stop: ${r.stop_action}.`} /></span> },
        { key: 'direction', label: 'Better when', render: (r) => (r.direction === 'higher_better' ? 'higher' : 'lower') },
        { key: 'scale_at', label: 'Scale at', render: (r) => <input className={`${inputCls} w-24 text-right`} type="number" step="any" value={val(r, 'scale_at')} onChange={(e) => set(r, 'scale_at', e.target.value)} /> },
        { key: 'stop_at', label: 'Stop at', render: (r) => <input className={`${inputCls} w-24 text-right`} type="number" step="any" value={val(r, 'stop_at')} onChange={(e) => set(r, 'stop_at', e.target.value)} /> },
        { key: 'min_sample', label: 'Min sample', render: (r) => <input className={`${inputCls} w-20 text-right`} type="number" value={val(r, 'min_sample')} onChange={(e) => set(r, 'min_sample', e.target.value)} /> },
        { key: 'enabled', label: 'On', render: (r) => <input type="checkbox" checked={!!val(r, 'enabled')} onChange={(e) => set(r, 'enabled', e.target.checked)} /> },
        { key: 'save', label: '', render: (r) => edit[r.id] ? <Button small kind="primary" onClick={async () => {
          try { await mutate('PATCH', `data/threshold_rules/${r.id}`, edit[r.id]); setEdit({ ...edit, [r.id]: undefined }); setMsg('Rule saved. Flags recomputed.'); } catch (e: any) { setMsg(e.message); }
        }}>Save</Button> : null },
      ]} />
      <p className="text-xs text-muted mt-2">Higher is better: Scale when the value is at or above "Scale at", Stop when it is below "Stop at", Change in between. Lower is better: the reverse. Defaults come from Slide 3 of the strategy.</p>
    </Card>
  );
}
