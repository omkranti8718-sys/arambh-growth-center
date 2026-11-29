// Checks the app's SQL analytics against the validated CampusFest baseline
// (snapshot 2025-04-20), and checks that earlier snapshots contain no later records.
// Usage: npx tsx scripts/verify_baseline.ts   (exit code 1 on any mismatch)
import { getDb } from '../server/db.js';

const WS = 'campusfest';
const db = await getDb();
let failures = 0;
const check = (label: string, got: unknown, want: unknown) => {
  const ok = typeof want === 'number' ? Math.abs(Number(got) - want) < 0.005 : got === want;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: got ${got}, expected ${want}`);
};
const pct = (a: number, b: number) => Math.round((a / b) * 10000) / 100;

// ---- Overall at 2025-04-20 ----
const [{ f }] = await db.query(`select fn_funnel($1, '2025-04-20') as f`, [WS]);
const [t] = await db.query(`select * from fn_targets_at($1, '2025-04-20')`, [WS]);
console.log('\nOverall, snapshot 2025-04-20');
check('identified external people', f.identified_people, 3625);
check('identified via campaign', f.identified_via_campaign, 3500);
check('identified walk-ins', f.identified_walk_in, 125);
check('identified % of goal', pct(f.identified_people, t.identified_external_people_goal), 100.69);
check('external people with a registration', f.registered_people, 2800);
check('registration % of goal', pct(f.registered_people, t.registration_goal), 87.5);
check('status confirmed', f.status_confirmed, 2500);
check('status cancelled', f.status_cancelled, 183);
check('status waitlisted', f.status_waitlisted, 88);
check('status interested', f.status_interested, 29);
check('verified external attendees', f.attended_total, 2050);
check('  of which registered', f.attended_registered, 1925);
check('  of which walk-ins', f.attended_walk_in, 125);
check('attendee % of goal', pct(f.attended_total, t.unique_external_visitors_goal), 93.18);
check('verified admission events', f.verified_admission_events, 3250);
check('marketing spend', f.spend_inr, 274000);
check('budget', t.marketing_budget_inr, 300000);
check('target version', t.target_version, 'Attendee revised plan');
check('cost per verified attendee', Math.round((f.spend_inr / f.attended_total) * 100) / 100, 133.66);
check('cost per registered attendee', Math.round((f.spend_inr / f.attended_registered) * 100) / 100, 142.34);
check('identified to registered', pct(f.registered_people, f.identified_via_campaign), 80);
check('registered to attended', pct(f.attended_registered, f.registered_people), 68.75);

// ---- By campaign ----
const expected: Record<string, [number, number, number, number, number]> = {
  C01: [42000, 600, 520, 390, 108], C02: [93000, 960, 680, 340, 274], C03: [59000, 490, 350, 175, 337],
  C04: [31000, 500, 450, 385, 81], C05: [19000, 410, 350, 275, 69], C06: [14000, 290, 250, 195, 72],
  C07: [16000, 250, 200, 165, 97],
};
const rows = await db.query(`select * from fn_campaign_metrics($1, '2025-04-20', 'registration')`, [WS]);
console.log('\nBy campaign (people = first touch; regs and attendees = registration campaign)');
for (const r of rows) {
  const e = expected[r.campaign_id];
  check(`${r.campaign_id} spend`, r.spend_inr, e[0]);
  check(`${r.campaign_id} people`, r.people, e[1]);
  check(`${r.campaign_id} regs`, r.regs, e[2]);
  check(`${r.campaign_id} attendees`, r.attendees, e[3]);
  check(`${r.campaign_id} cost per attendee`, Math.round(r.spend_inr / r.attendees), e[4]);
}

// ---- Data quality ----
const [{ q }] = await db.query(`select fn_data_quality($1, '2025-04-20') as q`, [WS]);
console.log('\nData quality');
check('check-in rows', q.checkin_rows, 3390);
check('check-in unique IDs', q.checkin_unique_ids, 3370);
check('denied check-ins', q.checkin_denied, 50);
check('pending check-ins', q.checkin_pending, 30);
check('daily marketing rows', q.daily_rows, 483);
check('daily marketing unique IDs', q.daily_unique_ids, 481);
check('negative spend rows', q.negative_spend_rows, 4);
check('history unique IDs', q.history_unique_ids, 5907);

// ---- Snapshot leakage ----
console.log('\nSnapshot checks (no later record may appear in an earlier snapshot)');
const [early] = await db.query(`select * from fn_targets_at($1, '2025-03-01')`, [WS]);
check('target version on 2025-03-01', early.target_version, 'Attendee launch plan');
const [onSwitch] = await db.query(`select * from fn_targets_at($1, '2025-03-15')`, [WS]);
check('target version on 2025-03-15', onSwitch.target_version, 'Attendee revised plan');
for (const day of ['2025-03-15', '2025-04-11']) {
  const cutoff = `('${day}'::date + 1)::timestamp at time zone 'Asia/Kolkata'`;
  const [{ f: s }] = await db.query(`select fn_funnel($1, $2::date) as f`, [WS, day]);
  // Independent count straight from raw tables
  const [raw] = await db.query(`
    select
      (select count(distinct r.person_id) from registrations r join people p on p.person_id=r.person_id and p.workspace_id=r.workspace_id
        where r.workspace_id=$1 and p.person_type='external' and r.registered_at < ${cutoff}) as regs,
      (select count(distinct p.person_id) from people p where p.workspace_id=$1 and p.person_type='external' and p.first_seen_at < ${cutoff}) as ident,
      (select count(distinct c.person_id) from checkins c join people p on p.person_id=c.person_id and p.workspace_id=c.workspace_id
        where c.workspace_id=$1 and p.person_type='external' and c.result='admitted' and c.verification='verified' and c.occurred_at < ${cutoff}) as att,
      (select coalesce(sum(m),0) from (select distinct on (activity_id) marketing_spend_inr m from daily_marketing where workspace_id=$1 and activity_date <= $2::date order by activity_id) d) as spend`, [WS, day]);
  console.log(`  ${day}: identified ${s.identified_people}, registered ${s.registered_people}, confirmed ${s.status_confirmed}, attended ${s.attended_total}, spend ${s.spend_inr}`);
  check(`${day} registered matches raw cutoff count`, s.registered_people, Number(raw.regs));
  check(`${day} identified matches raw cutoff count`, s.identified_people, Number(raw.ident));
  check(`${day} attended matches raw cutoff count`, s.attended_total, Number(raw.att));
  check(`${day} spend matches raw cutoff sum`, s.spend_inr, Number(raw.spend));
  const [{ n }] = await db.query(`select count(*)::int n from fn_regs($1,$2::date) where registered_at >= ${cutoff} or status_at >= ${cutoff}`, [WS, day]);
  check(`${day} no registration or status after cutoff`, n, 0);
}
if (true) {
  const [{ f: s }] = await db.query(`select fn_funnel($1, '2025-04-11') as f`, [WS]);
  check('2025-04-11 (before event) attended is 0', s.attended_total, 0);
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'}`);
await db.close();
process.exit(failures ? 1 : 0);
