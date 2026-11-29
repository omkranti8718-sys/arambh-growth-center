import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApi, useMutate } from '../state';
import { Badge, Button, Card, ErrorBox, Field, FlagBadge, Info, Kpi, Loading, PageHeader, Table, fmt, inputCls, type Col } from '../components/ui';

export default function CampaignDetail() {
  const { id } = useParams();
  const { data, error } = useApi<any>(`campaigns/${id}`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading what="campaign" />;
  const c = data.campaign;
  const hasAtt = c.attendees > 0;
  const daily = data.daily.registrations.map((r: any, i: number) => ({ day: r.period, regs: r.value, spend: data.daily.spend[i]?.value ?? 0 }))
    .filter((r: any) => r.day >= (c.first_activity ?? '0000'));
  return (
    <div className="space-y-4">
      <PageHeader title={`${c.campaign_id} · ${c.campaign_name}`}>
        <div className="flex items-center gap-2 text-sm"><FlagBadge flag={c.flag?.flag ?? 'none'} /><Link to="/campaigns" className="text-accent text-sm">← All campaigns</Link></div>
      </PageHeader>
      <div className="text-sm text-muted">
        {c.channel} · {c.bet ? `${c.bet} · ` : ''}Owner {c.owner_name} · Status {c.status} · Planned {fmt.date(c.planned_start_at)} to {fmt.date(c.planned_end_at)}
        <span className="block text-xs mt-0.5">Planned dates and objectives are plans, not outcomes.</span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <Kpi label="Spend" info="spend" value={fmt.inrL(c.spend_inr)} sub={c.budget_inr ? `${fmt.pct(c.budget_used)} of ${fmt.inrL(c.budget_inr)}` : 'No campaign budget in source'} />
        <Kpi label="Identified people" info="identified" value={fmt.int(c.people)} />
        <Kpi label="Registrations" info="registered" value={fmt.int(c.regs)} sub={c.target_regs ? `Plan ${fmt.int(c.target_regs)} · projected ${fmt.int(c.projected_regs)}` : undefined} />
        <Kpi label="Confirmed" info="reg_to_confirmed" value={fmt.int(c.confirmed)} sub={`${fmt.pct(c.reg_to_confirmed)} of regs`} />
        {hasAtt
          ? <Kpi label="Verified attendees" info="attendees" value={fmt.int(c.attendees)} sub={`Show rate ${fmt.pct(c.show_rate)}`} />
          : <Kpi label="Projected attendees" info="projected_attendees" value={fmt.int(c.projected_attendees)} sub={c.target_attendees ? `Plan ${fmt.int(c.target_attendees)}` : `Show rate used ${fmt.pct(c.expected_show_rate)}`} />}
        <Kpi label={hasAtt ? '₹ per attendee' : '₹ per projected attendee'} info="cost_per_attendee" value={fmt.inr(hasAtt ? c.cost_per_attendee : c.cost_per_projected_attendee_to_date)} sub={`₹ per reg ${fmt.inr(c.cost_per_reg)}`} />
      </div>
      {c.thin_evidence && <div className="text-xs bg-slate-50 border border-line rounded-md px-3 py-2">Thin evidence: fewer than 30 registrations or fewer than 7 active days.</div>}

      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="Daily registrations and spend">
          <ResponsiveContainer width="100%" height={250}>
            <ComposedChart data={daily}>
              <CartesianGrid stroke="#eef1f5" vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#5b6b80' }} tickFormatter={(d) => d.slice(5)} minTickGap={25} />
              <YAxis yAxisId="l" tick={{ fontSize: 11, fill: '#5b6b80' }} width={40} />
              <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11, fill: '#5b6b80' }} tickFormatter={(v) => fmt.inrL(v)} width={60} />
              <Tooltip labelFormatter={(d) => fmt.date(d)} formatter={(v: any, n: any) => [n === 'Spend' ? fmt.inr(v) : fmt.int(v), n]} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar isAnimationActive={false} yAxisId="l" dataKey="regs" name="Registrations" fill="#3b5b8c" />
              <Line isAnimationActive={false} yAxisId="r" dataKey="spend" name="Spend" stroke="#0f1b2d" dot={false} strokeWidth={1.2} />
            </ComposedChart>
          </ResponsiveContainer>
        </Card>
        <Card title="Funnel for this campaign" info="people_to_reg">
          <Table dense rows={data.funnel.steps.filter((s: any) => hasAtt || s.key !== 'attended_registered')} cols={[
            { key: 'label', label: 'Stage', render: (r) => <>{r.label}{r.unit === 'events' ? ' (events)' : ''}</> },
            { key: 'value', label: 'Count', align: 'right', render: (r) => fmt.int(r.value) },
            { key: 'conversion_from_previous', label: 'From previous', align: 'right', render: (r) => fmt.pct(r.conversion_from_previous) },
          ]} />
          <div className="text-xs text-muted mt-2 grid grid-cols-2 gap-1">
            <span>Cancelled: <b className="text-ink">{fmt.int(c.cancelled)}</b></span><span>Waitlisted: <b className="text-ink">{fmt.int(c.waitlisted)}</b></span>
            <span>Still interested: <b className="text-ink">{fmt.int(c.interested)}</b></span><span>Opted out: <b className="text-ink">{fmt.int(c.opted_out)}</b> ({fmt.pct(c.opt_out_rate)})</span>
            <span>Emails sent / opened / clicked (people): <b className="text-ink">{fmt.int(c.email_sent)} / {fmt.int(c.email_opened)} / {fmt.int(c.email_clicked)}</b></span>
          </div>
        </Card>
      </div>

      <Card title="Threshold rules" info="flag">
        <div className="space-y-2">
          {(c.flag?.rules ?? []).map((r: any) => (
            <div key={r.rule_id} className="border border-line rounded-md p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2"><FlagBadge flag={r.flag} /><b>{r.label}</b><span className="num">= {r.value ?? 'n/a'}</span>
                <span className="text-xs text-muted">Scale {r.bands.scale} · Change {r.bands.change} · Stop {r.bands.stop} · n = {r.sample}</span></div>
              <div className="text-xs mt-1">Action: {r.action}</div>
              <div className="text-xs text-muted mt-0.5">Evidence: {r.detail}</div>
            </div>
          ))}
          {!(c.flag?.rules ?? []).length && <div className="text-sm text-muted">No rule applies to this campaign.</div>}
        </div>
      </Card>

      {data.subunits && <Subunits su={data.subunits} hasAtt={hasAtt} />}

      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="Tasks for this campaign">
          <Table dense rows={data.tasks} cols={[
            { key: 'title', label: 'Task', render: (r) => <span className="whitespace-normal">{r.title} {r.source === 'ai' && <Badge tone="blue">AI</Badge>}</span> },
            { key: 'owner_name', label: 'Owner' }, { key: 'due_date', label: 'Due', render: (r) => fmt.date(r.due_date) },
            { key: 'status', label: 'Status' }, { key: 'priority', label: 'Priority' },
          ]} />
          <Link to="/tasks" className="text-xs text-accent mt-2 inline-block">Open task board →</Link>
        </Card>
        <QuickEdit c={c} audit={data.audit} />
      </div>
    </div>
  );
}

function Subunits({ su, hasAtt }: { su: any; hasAtt: boolean }) {
  const flagOf = (id: string) => {
    const fs = su.flags.filter((f: any) => f.id === id);
    const rank: any = { stop: 3, change: 2, scale: 1, not_enough_data: 0 };
    return fs.sort((a: any, b: any) => rank[b.flag] - rank[a.flag])[0];
  };
  const flagCol: Col<any> = { key: 'flag', label: 'Flag', sortValue: (r) => ({ stop: 3, change: 2, scale: 1 } as any)[flagOf(r[idKey])?.flag] ?? 0,
    render: (r) => { const f = flagOf(r[idKey]); return f ? <span className="inline-flex items-center gap-1"><FlagBadge flag={f.flag} /><Info text={`${f.metric}: ${f.value}. ${f.reason}`} /></span> : null; } };
  const idKey = su.type === 'chapters' ? 'chapter_id' : su.type === 'fellows' ? 'fellow_id' : 'location_id';
  if (su.type === 'applications') {
    const total = su.rows.reduce((a: number, r: any) => a + Number(r.count), 0);
    const order = ['applied', 'screened', 'pitched_online', 'finalist'];
    return (
      <Card title={`Startup applications (${fmt.int(total)} total)`}>
        <Table dense rows={[...su.rows].sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage))} cols={[
          { key: 'stage', label: 'Current stage' }, { key: 'count', label: 'Applications', align: 'right', render: (r) => fmt.int(Number(r.count)) },
          { key: 'share', label: 'Share', align: 'right', render: (r) => fmt.pct(r.count / total) },
        ]} />
      </Card>
    );
  }
  const common: Col<any>[] = [
    { key: 'regs', label: 'Regs', align: 'right', render: (r) => fmt.int(r.regs) },
    { key: 'confirmed', label: 'Confirmed', align: 'right', render: (r) => `${fmt.int(r.confirmed)} (${fmt.pct(r.regs ? r.confirmed / r.regs : null, 0)})` },
    ...(hasAtt ? [{ key: 'attended', label: 'Attended', align: 'right', render: (r: any) => fmt.int(r.attended) } as Col<any>] : []),
  ];
  const cols: Record<string, Col<any>[]> = {
    chapters: [{ key: 'college_name', label: 'College' }, { key: 'chapter_lead', label: 'Lead' }, { key: 'events_held', label: 'Events', align: 'right' }, ...common,
      { key: 'cycles_below_30', label: 'Cycles < 30', align: 'right' }, flagCol],
    fellows: [{ key: 'name', label: 'Fellow' }, { key: 'college', label: 'College' }, { key: 'cohort', label: 'Cohort' }, { key: 'weeks_active', label: 'Weeks', align: 'right' }, ...common,
      { key: 'rpw', label: 'Regs / week', align: 'right', sortValue: (r) => r.regs / Math.max(1, r.weeks_active), render: (r) => (r.regs / Math.max(1, r.weeks_active)).toFixed(1) },
      { key: 'duplicate_signups', label: 'Duplicate sign-ups', align: 'right' }, flagCol],
    locations: [{ key: 'area', label: 'Area' }, { key: 'site_name', label: 'Site' }, { key: 'qr_scans', label: 'QR scans', align: 'right', render: (r) => fmt.int(r.qr_scans) },
      { key: 'scan_to_reg', label: 'Scan → reg', align: 'right', sortValue: (r) => r.regs / r.qr_scans, render: (r) => fmt.pct(r.qr_scans ? r.regs / r.qr_scans : null) },
      { key: 'spend_inr', label: 'Spend', align: 'right', render: (r) => fmt.inr(r.spend_inr) }, ...common,
      { key: 'cpa', label: '₹ / projected attendee', align: 'right', sortValue: (r) => flagOf(r.location_id)?.value, render: (r) => fmt.inr(flagOf(r.location_id)?.value) }, flagCol],
  };
  const counts = su.flags.reduce((a: any, f: any) => ({ ...a, [f.flag]: (a[f.flag] ?? 0) + 1 }), {});
  return (
    <Card title={`${su.type[0].toUpperCase()}${su.type.slice(1)} (${su.rows.length})`} actions={<span className="text-xs text-muted">Flags: {Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ')}</span>}>
      <div className="max-h-[420px] overflow-y-auto"><Table dense rows={su.rows} cols={cols[su.type]} rowKey={(r) => r[idKey]} /></div>
    </Card>
  );
}

function QuickEdit({ c, audit }: { c: any; audit: any[] }) {
  const mutate = useMutate();
  const [status, setStatus] = useState(c.status);
  const [budget, setBudget] = useState(c.budget_inr ?? '');
  const [owner, setOwner] = useState(c.owner_name);
  const [msg, setMsg] = useState('');
  const save = async () => {
    try {
      await mutate('PATCH', `data/campaigns/${c.campaign_id}`, { status, budget_inr: budget === '' ? null : Number(budget), owner_name: owner });
      setMsg('Saved. Analytics updated.');
    } catch (e: any) { setMsg(e.message); }
  };
  return (
    <Card title="Edit campaign and change log">
      <div className="grid grid-cols-3 gap-2 items-end">
        <Field label="Status"><select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
          {['planned', 'active', 'paused', 'stopped', 'done'].map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Budget (₹)"><input className={inputCls} type="number" value={budget} onChange={(e) => setBudget(e.target.value)} /></Field>
        <Field label="Owner"><input className={inputCls} value={owner} onChange={(e) => setOwner(e.target.value)} /></Field>
      </div>
      <div className="flex items-center gap-3 mt-2"><Button kind="primary" onClick={save}>Save</Button><span className="text-xs text-muted">{msg}</span></div>
      <div className="mt-3 max-h-48 overflow-y-auto text-xs space-y-1.5">
        {audit.length === 0 && <div className="text-muted">No changes yet.</div>}
        {audit.map((a) => (
          <div key={a.id} className="border-l-2 border-line pl-2">
            <span className="text-muted">{new Date(a.at).toLocaleString('en-IN')} · {a.actor} · {a.action}</span>
            <div>{diff(a.before, a.after)}</div>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function diff(before: any, after: any) {
  if (!before || !after) return null;
  const keys = Object.keys(after).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]) && k !== 'updated_at');
  return keys.map((k) => `${k}: ${before[k] ?? 'empty'} → ${after[k] ?? 'empty'}`).join('; ');
}
