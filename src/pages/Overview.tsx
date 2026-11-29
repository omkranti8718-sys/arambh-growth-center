import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApi, useApp } from '../state';
import { Card, ErrorBox, Info, Kpi, Loading, PageHeader, Table, fmt } from '../components/ui';

const ACCENT = '#3b5b8c';
const SOFT = '#b8c7dd';

export default function Overview() {
  const { data, error } = useApi<any>('overview');
  const { workspace } = useApp();
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading what="overview" />;
  const { context: c, funnel: f, pacing: p, projection: pr, targets: t } = data;
  const tf = t.in_force;
  const pre = c.days_to_event > 0;
  const paceTone = (x: number | null | undefined) => (x == null ? 'neutral' : x >= 0.97 ? 'good' : x < 0.9 ? 'bad' : 'neutral');
  const paceSub = (m: any) => m?.target
    ? <>Target {fmt.int(m.target)} · {fmt.pct(m.pct_of_target)} of target{m.pacing_index != null && p.elapsed_share < 1 ? <> · pacing {m.pacing_index.toFixed(2)}</> : null}</>
    : 'No target';

  return (
    <div className="space-y-4">
      <PageHeader title="Overview">
        <div className="text-xs text-muted text-right">
          {c.workspace_name} · {c.event_name} on {fmt.date(c.event_date)} · {pre ? `${c.days_to_event} days to event` : 'event over'}<br />
          Target version in force: <b className="text-ink">{c.target_version ?? 'none'}</b>
        </div>
      </PageHeader>

      {workspace?.simulated && (
        <div className="text-xs bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-md px-3 py-2">
          Simulated data for the Arambh 2027 plan, generated with a fixed seed. Not real results. {c.budget_note}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi label="Identified people" info="identified" value={fmt.int(f.identified_people)} sub={paceSub(p.identified)} tone={paceTone(p.identified.pacing_index ?? p.identified.pct_of_target)} />
        <Kpi label="Registered" info="registered" value={fmt.int(f.registered_people)} sub={paceSub(p.registered)} tone={paceTone(p.registered.pacing_index ?? p.registered.pct_of_target)} />
        <Kpi label="Confirmed" info="confirmed" value={fmt.int(f.status_confirmed)} sub={`${fmt.pct(f.rates.registered_to_confirmed)} of registered · no separate target`} />
        {pre ? (
          <Kpi label="Projected attendees" info="projection" value={fmt.int(pr.projected_attendees.base)}
            sub={<>Target {fmt.int(pr.target_attendees)} · range {fmt.int(pr.projected_attendees.low)} to {fmt.int(pr.projected_attendees.high)}</>}
            tone={pr.projected_pct_of_target >= 1 ? 'good' : pr.projected_pct_of_target < 0.95 ? 'bad' : 'neutral'} />
        ) : (
          <Kpi label="Verified attendees" info="attendees" value={fmt.int(f.attended_total)}
            sub={<>Target {fmt.int(p.attendees.target)} · {fmt.pct(p.attendees.pct_of_target)} · {fmt.int(f.attended_walk_in)} walk-ins</>}
            tone={p.attendees.pct_of_target >= 1 ? 'good' : 'bad'} />
        )}
        <Kpi label="Spend vs budget" info="spend" value={fmt.inrL(f.spend_inr)}
          sub={<>Budget {fmt.inrL(p.spend.target)} · {fmt.pct(p.spend.pct_of_target)} used · {fmt.inrL(p.spend.remaining_budget)} left</>}
          tone={p.spend.pct_of_target > 1 ? 'bad' : 'neutral'} />
        <Kpi label={pre ? 'Cost per projected attendee' : 'Cost per verified attendee'} info="cost_per_attendee"
          value={pre ? fmt.inr(pr.projected_attendees.base ? f.spend_inr / pr.projected_attendees.base : null) : fmt.inr(f.rates.cost_per_attendee_all)}
          sub={pre ? 'Spend so far / projected attendees' : <>Registered attendees only: {fmt.inr(f.rates.cost_per_attendee_registered)}</>} />
      </div>

      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="Funnel" info="attribution">
          <Funnel f={f} />
          <p className="text-xs text-muted mt-2">Sessions are anonymous events, not people. All other stages count distinct external people. Walk-ins ({fmt.int(f.attended_walk_in)}) attend without registering and are not in the funnel bars.</p>
        </Card>
        <Card title="Registrations: actual vs target path" info="pacing">
          <TargetPath data={data.target_path} asOf={c.snapshot_date} />
          <p className="text-xs text-muted mt-2">
            {p.elapsed_share < 1
              ? <>{fmt.pct(p.elapsed_share, 0)} of the campaign window has passed. On the CampusFest curve {fmt.pct(p.curve_share, 0)} of final registrations would be in by now ({fmt.int(p.registered.expected_by_now)}); actual is {fmt.int(p.registered.actual)}.</>
              : <>Campaign window complete. Final registrations {fmt.int(p.registered.actual)} vs goal {fmt.int(p.registered.target)}.</>}
          </p>
        </Card>
      </div>

      <Card title="Projection to event day" info="projection">
        <div className="grid md:grid-cols-4 gap-3 mb-3">
          <Kpi label="Low" value={fmt.int(pr.projected_attendees.low)} />
          <Kpi label="Base" value={fmt.int(pr.projected_attendees.base)} sub={pr.target_attendees ? `${pr.gap_to_target >= 0 ? '+' : ''}${fmt.int(pr.gap_to_target)} vs target ${fmt.int(pr.target_attendees)}` : undefined} tone={pr.gap_to_target >= 0 ? 'good' : 'bad'} />
          <Kpi label="High" value={fmt.int(pr.projected_attendees.high)} />
          {pr.stretch_attendees ? <Kpi label="Stretch target" value={fmt.int(pr.stretch_attendees)} sub={`${fmt.pct(pr.projected_attendees.base / pr.stretch_attendees)} of stretch at base`} /> : <Kpi label="Stretch target" value="none" sub="This workspace has no stretch version" />}
        </div>
        <p className="text-xs text-muted mb-3"><b className="text-ink">Method.</b> {pr.method} {pr.remaining_days > 0 && <>Remaining days: {pr.remaining_days}. Walk-in share: {fmt.pct(pr.walk_in_share)} ({pr.walk_in_source}).</>}</p>
        {pr.remaining_days > 0 && (
          <Table dense rowKey={(r) => r.campaign_id} rows={pr.by_campaign.filter((x: any) => x.current_regs > 0)} initialSort={{ key: 'projected_attendees', dir: -1 }} cols={[
            { key: 'campaign_name', label: 'Campaign' },
            { key: 'current_regs', label: 'Regs now', align: 'right', render: (r) => fmt.int(r.current_regs) },
            { key: 'trailing_avg_daily_regs', label: '14 day avg / day', align: 'right', render: (r) => `${r.trailing_avg_daily_regs} ± ${r.trailing_sd}` },
            { key: 'projected_regs', label: 'Projected regs', align: 'right', render: (r) => `${fmt.int(r.projected_regs)} (${fmt.int(r.projected_regs_low)} to ${fmt.int(r.projected_regs_high)})` },
            { key: 'show_rate_used', label: 'Show rate used', align: 'right', render: (r) => <span className="inline-flex items-center gap-1">{fmt.pct(r.show_rate_used)}{r.show_rate_is_assumption ? ' (A)' : ''}<Info text={r.show_rate_source} /></span> },
            { key: 'projected_attendees', label: 'Projected attendees', align: 'right', render: (r) => fmt.int(r.projected_attendees) },
          ]} />
        )}
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card title="Registration status (latest version at snapshot)" info="confirmed">
          <StatusBars f={f} />
        </Card>
        <Card title="Target versions">
          <Table dense rows={t.all_versions} cols={[
            { key: 'target_version', label: 'Version', render: (r) => <>{r.target_version}{tf && r.target_version === tf.target_version ? ' (in force)' : ''}</> },
            { key: 'effective_at', label: 'Effective', render: (r) => fmt.date(r.effective_at) },
            { key: 'identified_external_people_goal', label: 'Identified', align: 'right', render: (r) => fmt.int(r.identified_external_people_goal) },
            { key: 'registration_goal', label: 'Regs', align: 'right', render: (r) => fmt.int(r.registration_goal) },
            { key: 'unique_external_visitors_goal', label: 'Attendees', align: 'right', render: (r) => fmt.int(r.unique_external_visitors_goal) },
            { key: 'marketing_budget_inr', label: 'Budget', align: 'right', render: (r) => fmt.inrL(r.marketing_budget_inr) },
          ]} />
          <p className="text-xs text-muted mt-2">{t.rule}</p>
        </Card>
      </div>
    </div>
  );
}

function Funnel({ f }: { f: any }) {
  const [sessions, ...allPeople] = f.steps;
  const noEvent = f.attended_total === 0;
  const people = noEvent ? allPeople.filter((s: any) => s.key !== 'attended_registered') : allPeople;
  const top = people[0]?.value || 1;
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-muted border border-dashed border-line rounded-md px-3 py-2 mb-3">
        <span>Landing page sessions <b className="text-ink">(events, not people)</b></span>
        <span className="num text-ink font-medium">{fmt.int(sessions.value)}</span>
      </div>
      <div className="space-y-2">
        {people.map((s: any, i: number) => (
          <div key={s.key}>
            {i > 0 && <div className="text-[11px] text-muted pl-[172px] -mt-0.5 mb-0.5">↓ {fmt.pct(s.conversion_from_previous)} of previous stage</div>}
            <div className="grid grid-cols-[164px_1fr] items-center gap-2">
              <span className="text-sm text-right pr-1">{s.label}</span>
              <div className="flex items-center gap-2">
                <div className="h-6 rounded-sm" style={{ width: `${Math.max(1, (s.value / top) * 100) * 0.8}%`, background: ACCENT, opacity: 1 - i * 0.1 }} />
                <span className="num text-sm font-medium">{fmt.int(s.value)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted mt-3 pt-2 border-t border-line">
        <span>Identified → registered: <b className="text-ink num">{fmt.pct(f.rates.identified_to_registered)}</b></span>
        <span>Registered → confirmed: <b className="text-ink num">{fmt.pct(f.rates.registered_to_confirmed)}</b></span>
        <span>Show rate (registered → attended): <b className="text-ink num">{noEvent ? 'not yet (no check-ins)' : fmt.pct(f.rates.registered_to_attended, 2)}</b></span>
      </div>
    </div>
  );
}

function TargetPath({ data, asOf }: { data: any; asOf: string }) {
  const rows = data.series.filter((_: any, i: number) => i % 2 === 0 || _.day === asOf);
  return (
    <ResponsiveContainer width="100%" height={270}>
      <ComposedChart data={rows} margin={{ left: 0, right: 10, top: 5 }}>
        <CartesianGrid stroke="#eef1f5" vertical={false} />
        <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#5b6b80' }} tickFormatter={(d) => d.slice(5)} minTickGap={30} />
        <YAxis tick={{ fontSize: 11, fill: '#5b6b80' }} tickFormatter={(v) => fmt.int(v)} width={55} />
        <Tooltip labelFormatter={(d) => fmt.date(d)} formatter={(v: any, n: any) => [fmt.int(v), n]} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Area isAnimationActive={false} type="monotone" dataKey="actual" name="Actual (cumulative)" stroke={ACCENT} fill={ACCENT} fillOpacity={0.12} strokeWidth={2} connectNulls={false} />
        <Line isAnimationActive={false} type="monotone" dataKey="target_curve" name="Target path (CampusFest curve)" stroke="#0f1b2d" strokeDasharray="5 4" dot={false} strokeWidth={1.5} />
        <Line isAnimationActive={false} type="monotone" dataKey="target_linear" name="Target path (linear)" stroke={SOFT} dot={false} strokeWidth={1.5} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

function StatusBars({ f }: { f: any }) {
  const total = f.registered_people || 1;
  const rows = [
    ['Confirmed', f.status_confirmed, '#3b5b8c'], ['Interested (not confirmed)', f.status_interested, '#8aa1c4'],
    ['Waitlisted', f.status_waitlisted, '#b8c7dd'], ['Cancelled', f.status_cancelled, '#be4b5b'],
  ] as const;
  return (
    <div className="space-y-2">
      {rows.map(([label, n, color]) => (
        <div key={label} className="grid grid-cols-[160px_1fr_90px] items-center gap-3 text-sm">
          <span className="text-muted">{label}</span>
          <div className="h-3 bg-slate-100 rounded"><div className="h-3 rounded" style={{ width: `${(n / total) * 100}%`, background: color }} /></div>
          <span className="num text-right">{fmt.int(n)} <span className="text-muted text-xs">{fmt.pct(n / total)}</span></span>
        </div>
      ))}
    </div>
  );
}
