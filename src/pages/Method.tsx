import { useApi } from '../state';
import { Card, PageHeader, Table, fmt } from '../components/ui';
import { DEFS } from '../defs';

const RULES = [
  'Snapshot date means the end of that day in Asia/Kolkata. Every timestamped record counts only if it is at or before 23:59:59 IST that day. Daily marketing rows count when activity_date is on or before the date. No later outcome can appear in an earlier snapshot.',
  'Targets are versioned. The latest version with effective_at on or before the snapshot is in force.',
  'Duplicate stable IDs (activity_id, history_id, event_id, interaction_id) are import copies. They stay in the raw tables and count once in every metric.',
  'Registration status is the latest history version per registration_id on or before the snapshot. A new status version is not a new person.',
  'Actual attendance = distinct external person_id with a check-in that is admitted AND verified. Several admission events of one person count once. Denied and pending do not count.',
  'Internal, staff and test people are excluded from all external KPIs.',
  'Walk-ins are external people who attend with no registration and no campaign. They are unattributed, which is not proof of zero acquisition cost.',
  'Impressions, clicks, reach, sessions and registration starts are anonymous events, not unique people. Summed reach is not unique reach. Reach and email opens are never used as proof of extra attendance.',
  'Attribution: a registration\'s campaign_id is the recorded acquisition source (default). A person\'s first_campaign_id is the first touch. Identified people always use first touch.',
  'Spend is whole INR, net of debits minus vendor credits, on the posting date. Negative rows are vendor credits.',
  'Planned dates and objectives are plans, not outcomes.',
];

const ASSUMPTIONS = [
  ['Show rate for Startup Pitch League', '80%', 'No CampusFest equivalent. Founders who pitch on stage are assumed to come.'],
  ['Show rate for Professionals Push', '50%', 'No CampusFest equivalent. Set equal to paid social, the weakest observed channel.'],
  ['Show rate for Organic + media barter + communities', '70%', 'Strategy model. More cautious than CampusFest Organic Search (78%) and Community Groups (82.5%).'],
  ['Walk-ins on event day', '6.1% of attendees', 'CampusFest: 125 / 2,050. Assumes the same share for Arambh.'],
  ['Reallocation is linear', 'trailing ₹ per attendee', 'Each extra rupee buys attendees at the campaign\'s average cost so far. Real returns fall as a channel grows, so the gain is an upper bound.'],
  ['Projection run rate', 'trailing 14 days', 'Assumes the last 14 days continue until event day. The low and high band is one standard deviation of daily registrations.'],
  ['Pacing curve', 'CampusFest 2025', 'Expected share of final registrations by share of the campaign window, taken from CampusFest registration timing.'],
  ['Gate capacity', '10 gates x 300 scans per hour', '3,000 people per hour, so 10,000 get in within about 3.5 hours with staggered entry slots.'],
  ['Arambh 2027 data', 'simulated', 'Generated from seed 2027 to match the strategy and plant realistic problems. Not real results.'],
];

const SOURCES = [
  ['Mumbai University: 800+ affiliated colleges, about 8.5 lakh students', 'Careers360', 'https://university.careers360.com/university/university-of-mumbai'],
  ['Maharashtra: 34,444 DPIIT-recognised startups (Oct 2025)', 'Inc42', 'https://inc42.com/'],
  ['Mumbai: 18 unicorns', 'Inc42 Datalabs', 'https://inc42.com/datalab/'],
  ['E-Summit IIT Bombay: 50,000+ attendees over 2 days', 'IIT Bombay ACR, Feb 2026', 'https://www.iitb.ac.in/'],
  ['CampusFest 2025 historical data', 'Provided Attendee_Dataset.xlsx (synthetic)', ''],
];

export default function Method() {
  const { data: bench } = useApi<any>('benchmarks');
  return (
    <div className="space-y-4 max-w-5xl">
      <PageHeader title="About and method" />
      <Card title="What this is">
        <p className="text-sm text-muted">The command center for the Arambh 2027 growth team: a 1-day entrepreneurship summit at IIT Bombay, Powai, on Saturday 6 Feb 2027. North-star metric: unique, verified, external attendees who check in on event day. IIT Bombay's own students are not counted. Base target 10,000 attendees on a ₹47L acquisition budget (about ₹476 per attendee); stretch 15,000 on ₹66L. The provided CampusFest 2025 dataset is loaded unchanged for testing; Arambh 2027 is a simulated plan.</p>
      </Card>
      <Card title="Data rules implemented">
        <ol className="list-decimal pl-5 space-y-1.5 text-sm">{RULES.map((r) => <li key={r}>{r}</li>)}</ol>
        <p className="text-xs text-muted mt-3">The rules live in SQL functions (db/functions.sql). The dashboard and the AI analyst read the same functions. scripts/verify_baseline.ts checks the CampusFest numbers against the validated baseline at 20 Apr 2025.</p>
      </Card>
      <Card title="Metric definitions">
        <dl className="grid md:grid-cols-[200px_1fr] gap-x-4 gap-y-2 text-sm">
          {Object.entries(DEFS).map(([k, v]) => <div key={k} className="contents"><dt className="font-medium">{k.replaceAll('_', ' ')}</dt><dd className="text-muted">{v}</dd></div>)}
        </dl>
      </Card>
      <Card title="Assumptions (A)">
        <Table dense rows={ASSUMPTIONS.map(([a, v, w]) => ({ a, v, w }))} cols={[
          { key: 'a', label: 'Assumption' }, { key: 'v', label: 'Value' }, { key: 'w', label: 'Why', render: (r) => <span className="whitespace-normal text-muted">{r.w}</span> },
        ]} />
      </Card>
      <Card title="Benchmarks from CampusFest 2025 (live from the provided data)">
        {bench && (
          <>
            <Table dense rows={Object.entries(bench.byChannel).map(([ch, v]: any) => ({ ch, ...v }))} cols={[
              { key: 'ch', label: 'Channel' }, { key: 'show_rate', label: 'Show rate', align: 'right', render: (r) => fmt.pct(r.show_rate, 2) }, { key: 'source', label: 'Source' },
            ]} />
            <p className="text-xs text-muted mt-2">Overall show rate {fmt.pct(bench.overall_show_rate, 2)}. {bench.walk_in_source}. If you edit CampusFest data, these benchmarks (and Arambh projections) update too.</p>
          </>
        )}
      </Card>
      <Card title="A note on 81% vs 80%">
        <p className="text-sm text-muted">The strategy deck used 81% identified to registered and 68% show rate from a first pass that included 40 internal registrations. Applying the rules (external only) gives 80.0% (2,800 / 3,500) and 68.75% (1,925 / 2,800). This app always uses the rule-correct values.</p>
      </Card>
      <Card title="Sources">
        <ul className="text-sm space-y-1">{SOURCES.map(([f, s, u]) => <li key={f}>{f}. <span className="text-muted">{u ? <a className="text-accent" href={u} target="_blank" rel="noreferrer">{s}</a> : s}</span></li>)}</ul>
      </Card>
    </div>
  );
}
