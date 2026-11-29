// Shared analytics. The dashboard API and the AI analyst's tools both call these
// functions, so every number on screen and in chat comes from the same code.
// Counting happens in SQL (db/functions.sql). This file adds the derived math:
// rates, pacing, projection, the threshold engine, insights and simulations.
import type { Db } from './db.js';

export type Attribution = 'registration' | 'first_touch';
export interface Ctx { ws: string; asOf: string; attribution: Attribution }

const DAY = 86400000;
const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
const div = (a: number, b: number) => (b ? a / b : null);
const dayNum = (d: string) => Date.parse(d + 'T00:00:00Z') / DAY;
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const istDate = (ts: string | Date) => new Date(new Date(ts).getTime() + 5.5 * 3600000).toISOString().slice(0, 10);

export const BENCHMARK_WS = 'campusfest';
export const BENCHMARK_AS_OF = '2025-04-20';

// ---------------------------------------------------------------- workspace / context
export async function getWorkspace(db: Db, ws: string) {
  const [w] = await db.query(`select * from workspaces where id = $1`, [ws]);
  if (!w) throw new Error(`Unknown workspace ${ws}`);
  return w;
}

export async function listWorkspaces(db: Db) {
  return db.query(`select id, name, kind, simulated, default_as_of, history_start, history_end, event_starts_at from workspaces order by kind`);
}

export async function getContext(db: Db, ctx: Ctx) {
  const w = await getWorkspace(db, ctx.ws);
  const eventDate = istDate(w.event_starts_at);
  const [t] = await db.query(`select * from fn_targets_at($1, $2)`, [ctx.ws, ctx.asOf]);
  const daysToEvent = dayNum(eventDate) - dayNum(ctx.asOf);
  return {
    workspace_id: w.id, workspace_name: w.name, simulated: w.simulated, description: w.description,
    snapshot_date: ctx.asOf, snapshot_meaning: `End of day ${ctx.asOf} in Asia/Kolkata (IST). Records after that are excluded.`,
    event_name: w.event_name, event_date: eventDate, event_starts_at: w.event_starts_at,
    days_to_event: daysToEvent, event_has_happened: daysToEvent < 0 || (daysToEvent === 0 && false),
    data_range: { from: w.history_start, to: w.history_end }, campaign_window_start: w.campaign_start,
    attribution: ctx.attribution,
    attribution_meaning: ctx.attribution === 'first_touch'
      ? 'First touch: registrations and attendees credited to the person\'s first campaign (people.first_campaign_id).'
      : 'Registration campaign (default): registrations and attendees credited to the campaign recorded on the registration. Identified people always use first touch.',
    target_version: t?.target_version ?? null, budget_note: w.budget_note, currency: 'INR',
  };
}

// ---------------------------------------------------------------- funnel / targets
async function getFunnelRaw(db: Db, ctx: Ctx, campaignId?: string | null) {
  const [{ f }] = await db.query(`select fn_funnel($1, $2, $3, $4) as f`, [ctx.ws, ctx.asOf, campaignId ?? null, ctx.attribution]);
  const steps = [
    { key: 'landing_page_sessions', label: 'Landing page sessions', value: f.landing_page_sessions, unit: 'events', note: 'Events, not people' },
    { key: 'identified_people', label: 'Identified people', value: campaignId ? f.identified_people : f.identified_via_campaign, unit: 'people',
      note: campaignId ? 'External people whose first campaign is this one' : 'External people identified through a campaign (walk-ins shown separately)' },
    { key: 'registration_started_people', label: 'Started registration', value: f.registration_started_people, unit: 'people' },
    { key: 'registered_people', label: 'Registered', value: f.registered_people, unit: 'people' },
    { key: 'status_confirmed', label: 'Confirmed (latest status)', value: f.status_confirmed, unit: 'people' },
    { key: 'attended_registered', label: 'Attended (verified)', value: f.attended_registered, unit: 'people' },
  ];
  const conv = steps.map((s, i) => ({ ...s, conversion_from_previous: i ? (div(s.value, steps[i - 1].value) === null ? null : r4(s.value / steps[i - 1].value)) : null }));
  return {
    ...f,
    steps: conv,
    rates: {
      identified_to_registered: r4n(div(f.registered_people, campaignId ? f.identified_people : f.identified_via_campaign)),
      registered_to_confirmed: r4n(div(f.status_confirmed, f.registered_people)),
      registered_to_attended: r4n(div(f.attended_registered, f.registered_people)),
      cost_per_registration: r2n(div(f.spend_inr, f.registered_people)),
      cost_per_attendee_all: r2n(div(f.spend_inr, f.attended_total)),
      cost_per_attendee_registered: r2n(div(f.spend_inr, f.attended_registered)),
    },
    notes: [
      'Sessions are anonymous events, not unique people.',
      'Registered to attended counts only attendees who had a registration. Walk-ins attend without one and are reported separately.',
    ],
  };
}
const r4n = (x: number | null) => (x === null ? null : r4(x));
const r2n = (x: number | null) => (x === null ? null : r2(x));

export async function getTargets(db: Db, ctx: Ctx) {
  const base = (await db.query(`select * from fn_targets_at($1, $2, 'base')`, [ctx.ws, ctx.asOf]))[0] ?? null;
  const stretch = (await db.query(`select * from fn_targets_at($1, $2, 'stretch')`, [ctx.ws, ctx.asOf]))[0] ?? null;
  const all = await db.query(`select target_version, scenario, effective_at, identified_external_people_goal, registration_goal,
      unique_external_visitors_goal, marketing_budget_inr from targets where workspace_id = $1 order by effective_at, row_id`, [ctx.ws]);
  return { in_force: base, stretch, all_versions: all, rule: 'The latest target version with effective_at on or before the end of the snapshot day is in force.' };
}

// ---------------------------------------------------------------- benchmarks
const CHANNEL_SHOW: Record<string, { cf?: string; assumed?: number; note?: string }> = {
  college_partners: { cf: 'college_partners' },
  ambassadors: { cf: 'ambassadors' },
  referrals: { cf: 'referrals' },
  paid_social: { cf: 'paid_social' },
  creators: { cf: 'creators' },
  organic: { assumed: 0.7, note: '(A) Strategy model uses 70%, below CampusFest Organic Search 78% and Community Groups 82.5%, because media barter traffic is colder.' },
  community: { cf: 'community' },
  startup_league: { assumed: 0.8, note: '(A) No CampusFest equivalent. Founders who pitch on stage are assumed to come.' },
  offline_pr: { assumed: 0.5, note: '(A) No CampusFest equivalent. Working professionals on a Saturday, set equal to paid social (50%).' },
};

// Benchmarks are reused a lot; cache them until any data changes.
let dataVersion = 0;
let benchCache: { v: string; val: any } | null = null;
export function bumpDataVersion() { dataVersion++; memo.clear(); versionCheck.at = 0; }

// Results are cached per (function, workspace, snapshot, attribution, data version).
// The data version is the latest audit_log id, read from the database at most once
// a second, so every server instance sees edits made through any other instance.
// Entries also expire after 60 seconds to cover edits made outside the app.
const memo = new Map<string, { at: number; p: Promise<any> }>();
let versionCheck = { at: 0, v: '' };
async function currentVersion(db: Db) {
  if (Date.now() - versionCheck.at < 1000) return versionCheck.v;
  const [r] = await db.query(`select coalesce(max(id), 0) as v from audit_log`);
  versionCheck = { at: Date.now(), v: `${r.v}.${dataVersion}` };
  return versionCheck.v;
}
async function cached<T>(name: string, ctx: Ctx, extra: string, fn: () => Promise<T>, db?: Db): Promise<T> {
  const v = db ? await currentVersion(db) : String(dataVersion);
  const k = `${name}|${ctx.ws}|${ctx.asOf}|${ctx.attribution}|${extra}|${v}`;
  const hit = memo.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.p;
  if (memo.size > 500) memo.clear();
  const p = fn().catch((e) => { memo.delete(k); throw e; });
  memo.set(k, { at: Date.now(), p });
  return p;
}

export async function getBenchmarks(db: Db): Promise<{ byChannel: Record<string, { show_rate: number; source: string }>; overall_show_rate: number; walk_in_share: number; walk_in_source: string; regCurve: { points: number[]; source: string } }> {
  const v = await currentVersion(db);
  if (benchCache && benchCache.v === v) return benchCache.val;
  const val = await computeBenchmarks(db);
  benchCache = { v, val };
  return val;
}

async function computeBenchmarks(db: Db) {
  const rows = await db.query(`select channel, campaign_id, campaign_name, regs, attendees from fn_campaign_metrics($1, $2, 'registration')`, [BENCHMARK_WS, BENCHMARK_AS_OF]);
  const [{ f }] = await db.query(`select fn_funnel($1, $2) as f`, [BENCHMARK_WS, BENCHMARK_AS_OF]);
  const byChannel: Record<string, { show_rate: number; source: string }> = {};
  for (const r of rows) if (r.regs > 0) byChannel[r.channel] = { show_rate: r4(r.attendees / r.regs), source: `CampusFest 2025 ${r.campaign_id} ${r.campaign_name}: ${r.attendees} / ${r.regs}` };
  return {
    byChannel,
    overall_show_rate: r4(f.attended_registered / f.registered_people),
    walk_in_share: f.attended_total ? r4(f.attended_walk_in / f.attended_total) : 0,
    walk_in_source: `CampusFest 2025: ${f.attended_walk_in} walk-ins / ${f.attended_total} attendees (A: assumes the same share)`,
    regCurve: await registrationCurve(db),
  };
}

function showRateFor(channel: string, bench: Awaited<ReturnType<typeof getBenchmarks>>) {
  const m = CHANNEL_SHOW[channel];
  if (m?.cf && bench.byChannel[m.cf]) return { rate: bench.byChannel[m.cf].show_rate, source: bench.byChannel[m.cf].source, assumption: false };
  if (m?.assumed !== undefined) return { rate: m.assumed, source: m.note!, assumption: true };
  return { rate: bench.overall_show_rate, source: `(A) CampusFest overall show rate ${(bench.overall_show_rate * 100).toFixed(2)}%`, assumption: true };
}

// Historical cumulative registration curve from CampusFest: share of final registrations
// by share of the campaign window elapsed (window = first activity to event day).
async function registrationCurve(db: Db) {
  const w = await getWorkspace(db, BENCHMARK_WS);
  const start = w.campaign_start as string;
  const ev = istDate(w.event_starts_at);
  const series = await db.query(`select day, value from fn_timeseries($1, $2, 'registrations')`, [BENCHMARK_WS, BENCHMARK_AS_OF]);
  const total = series.reduce((a: number, r: any) => a + Number(r.value), 0);
  const span = dayNum(ev) - dayNum(start);
  const pts: number[] = new Array(101).fill(0);
  for (const r of series) {
    const f = Math.min(1, Math.max(0, (dayNum(r.day) - dayNum(start)) / span));
    pts[Math.ceil(f * 100)] += Number(r.value) / total;
  }
  for (let i = 1; i <= 100; i++) pts[i] += pts[i - 1];
  return { points: pts.map(r4), source: `CampusFest 2025 registrations by day, ${start} to ${ev}` };
}

function curveShare(curve: { points: number[] }, f: number) {
  if (f <= 0) return 0; if (f >= 1) return 1;
  const x = f * 100, i = Math.floor(x), t = x - i;
  return curve.points[i] * (1 - t) + curve.points[Math.min(100, i + 1)] * t;
}

// ---------------------------------------------------------------- campaign table
async function getCampaignMetricsRaw(db: Db, ctx: Ctx, opts: { withFlags?: boolean }) {
  const rows = await db.query(`select * from fn_campaign_metrics($1, $2, $3)`, [ctx.ws, ctx.asOf, ctx.attribution]);
  const bench = await getBenchmarks(db);
  const proj = await projectionByCampaign(db, ctx, rows, bench);
  const hasAttendance = rows.some((r: any) => r.attendees > 0);
  const out = rows.map((r: any) => {
    const p = proj.byCampaign[r.campaign_id];
    const show = hasAttendance ? div(r.attendees, r.regs) : null;
    const benchShow = showRateFor(r.channel, bench);
    const attendeesForCost = hasAttendance ? r.attendees : (r.regs * (benchShow.rate ?? 0));
    return {
      ...r,
      budget_used: r.budget_inr ? r4(r.spend_inr / r.budget_inr) : null,
      people_to_reg: r4n(div(r.regs, r.people)),
      reg_to_confirmed: r4n(div(r.confirmed, r.regs)),
      show_rate: show === null ? null : r4(show),
      cost_per_reg: r2n(div(r.spend_inr, r.regs)),
      cost_per_attendee: hasAttendance ? r2n(div(r.spend_inr, r.attendees)) : null,
      cost_per_projected_attendee_to_date: hasAttendance ? null : r2n(div(r.spend_inr, attendeesForCost)),
      opt_out_rate: r4n(div(r.opted_out, r.people)),
      expected_show_rate: benchShow.rate, expected_show_rate_source: benchShow.source,
      projected_regs: p?.projected_regs ?? null, projected_attendees: p?.projected_attendees ?? null,
      target_regs: r.target_regs ?? null, target_attendees: r.target_attendees ?? null,
      thin_evidence: r.regs < 30 || r.active_days < 7,
    };
  });
  if (opts.withFlags) {
    const flags = await getFlags(db, ctx, out);
    for (const c of out) (c as any).flag = flags.byCampaign[c.campaign_id] ?? { flag: 'none', rules: [] };
  }
  return out;
}

// ---------------------------------------------------------------- projection
async function projectionByCampaign(db: Db, ctx: Ctx, rows: any[], bench: Awaited<ReturnType<typeof getBenchmarks>>) {
  const w = await getWorkspace(db, ctx.ws);
  const eventDate = istDate(w.event_starts_at);
  const remaining = Math.max(0, dayNum(eventDate) - dayNum(ctx.asOf));
  const from = addDays(ctx.asOf, -13);
  const daily = await db.query(
    `select c.campaign_id, t.day, t.value from campaigns c, lateral fn_timeseries($1, $2, 'registrations', c.campaign_id, $3) t
     where c.workspace_id = $1 and t.day >= $4`, [ctx.ws, ctx.asOf, ctx.attribution, from]);
  const hasAttendance = rows.some((r: any) => r.attendees > 0);
  const byCampaign: Record<string, any> = {};
  for (const r of rows) {
    const vals: number[] = [];
    const firstDay = r.first_activity && r.first_activity > from ? r.first_activity : from;
    const nDays = Math.max(1, dayNum(ctx.asOf) - dayNum(firstDay) + 1);
    for (let i = 0; i < nDays; i++) {
      const d = addDays(firstDay, i);
      vals.push(Number(daily.find((x: any) => x.campaign_id === r.campaign_id && x.day === d)?.value ?? 0));
    }
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - avg) ** 2, 0) / Math.max(1, vals.length - 1));
    const show = hasAttendance && r.regs >= 30
      ? { rate: r.attendees / r.regs, source: `Own data: ${r.attendees} / ${r.regs}`, assumption: false }
      : showRateFor(r.channel, bench);
    const pr = { base: r.regs + remaining * avg, low: r.regs + remaining * Math.max(0, avg - sd), high: r.regs + remaining * (avg + sd) };
    byCampaign[r.campaign_id] = {
      campaign_id: r.campaign_id, campaign_name: r.campaign_name, current_regs: r.regs, trailing_days: vals.length,
      trailing_avg_daily_regs: r2(avg), trailing_sd: r2(sd), remaining_days: remaining,
      projected_regs: Math.round(pr.base), projected_regs_low: Math.round(pr.low), projected_regs_high: Math.round(pr.high),
      show_rate_used: r4(show.rate), show_rate_source: show.source, show_rate_is_assumption: show.assumption,
      projected_attendees: Math.round(pr.base * show.rate), projected_attendees_low: Math.round(pr.low * show.rate),
      projected_attendees_high: Math.round(pr.high * show.rate), thin_evidence: vals.length < 7 || r.regs < 30,
    };
  }
  return { byCampaign, remaining, eventDate };
}

async function getProjectionRaw(db: Db, ctx: Ctx, scenario: 'base' | 'low' | 'high' | 'all') {
  const rows = await db.query(`select * from fn_campaign_metrics($1, $2, $3)`, [ctx.ws, ctx.asOf, ctx.attribution]);
  const bench = await getBenchmarks(db);
  const p = await projectionByCampaign(db, ctx, rows, bench);
  const f = await getFunnel(db, ctx);
  const t = await getTargets(db, ctx);
  const camps = Object.values(p.byCampaign);
  const sum = (k: string) => camps.reduce((a: number, c: any) => a + c[k], 0);
  const walkShare = bench.walk_in_share;
  const withWalkIns = (x: number) => Math.round(x / (1 - walkShare));
  const eventPassed = p.remaining === 0 && f.attended_total > 0;
  const res: any = {
    method: eventPassed
      ? 'The event is over at this snapshot, so the projection equals actual verified attendance.'
      : 'Projected registrations per campaign = current registrations + remaining days x trailing 14 day average daily registrations (low and high = average minus / plus 1 standard deviation). Projected attendees = projected registrations x expected show rate per campaign (own data after the event, otherwise the CampusFest benchmark for the same channel, or a stated assumption). Walk-ins are added at the CampusFest share of all attendees.',
    remaining_days: p.remaining, event_date: p.eventDate,
    walk_in_share: walkShare, walk_in_source: bench.walk_in_source,
    by_campaign: camps,
    current: { registrations: f.registered_people, attendees: f.attended_total },
    target_attendees: t.in_force?.unique_external_visitors_goal ?? null,
    stretch_attendees: t.stretch?.unique_external_visitors_goal ?? null,
  };
  if (eventPassed) {
    res.projected_attendees = { base: f.attended_total, low: f.attended_total, high: f.attended_total };
    res.projected_registrations = { base: f.registered_people, low: f.registered_people, high: f.registered_people };
  } else {
    res.projected_registrations = { base: sum('projected_regs'), low: sum('projected_regs_low'), high: sum('projected_regs_high') };
    res.projected_registered_attendees = { base: sum('projected_attendees'), low: sum('projected_attendees_low'), high: sum('projected_attendees_high') };
    res.projected_attendees = { base: withWalkIns(sum('projected_attendees')), low: withWalkIns(sum('projected_attendees_low')), high: withWalkIns(sum('projected_attendees_high')) };
  }
  if (res.target_attendees) {
    res.gap_to_target = res.projected_attendees.base - res.target_attendees;
    res.projected_pct_of_target = r4(res.projected_attendees.base / res.target_attendees);
  }
  if (scenario !== 'all') res.scenario_value = res.projected_attendees[scenario];
  return res;
}

// ---------------------------------------------------------------- pacing
async function getPacingRaw(db: Db, ctx: Ctx) {
  const w = await getWorkspace(db, ctx.ws);
  const bench = await getBenchmarks(db);
  const eventDate = istDate(w.event_starts_at);
  const start = w.campaign_start as string;
  const span = dayNum(eventDate) - dayNum(start);
  const elapsed = Math.min(1, Math.max(0, (dayNum(ctx.asOf) - dayNum(start)) / span));
  const curve = curveShare(bench.regCurve, elapsed);
  const f = await getFunnel(db, ctx);
  const t = (await getTargets(db, ctx)).in_force;
  const mk = (label: string, actual: number, target: number | null, useCurve: boolean) => {
    if (!target) return { label, actual, target: null };
    const share = useCurve ? curve : elapsed;
    return { label, actual, target, pct_of_target: r4(actual / target), expected_share_now: r4(share),
      expected_by_now: Math.round(target * share), pacing_index: share ? r4(actual / (target * share)) : null,
      pacing_linear: elapsed ? r4(actual / (target * elapsed)) : null };
  };
  return {
    method: 'Pacing index = actual / (target x expected share by now). Expected share follows the CampusFest 2025 cumulative registration curve (share of final registrations by share of the campaign window elapsed). Linear pacing uses elapsed days only. 1.00 means on pace.',
    campaign_window: { start, event_date: eventDate }, elapsed_share: r4(elapsed), curve_share: r4(curve), curve_source: bench.regCurve.source,
    identified: mk('Identified external people', f.identified_people, t?.identified_external_people_goal ?? null, true),
    registered: mk('Registered external people', f.registered_people, t?.registration_goal ?? null, true),
    attendees: { label: 'Verified external attendees', actual: f.attended_total, target: t?.unique_external_visitors_goal ?? null,
      pct_of_target: t?.unique_external_visitors_goal ? r4(f.attended_total / t.unique_external_visitors_goal) : null,
      note: elapsed < 1 ? 'Attendance only happens on event day. Use the projection before then.' : undefined },
    spend: { label: 'Marketing spend', actual: f.spend_inr, target: t?.marketing_budget_inr ?? null,
      pct_of_target: t?.marketing_budget_inr ? r4(f.spend_inr / t.marketing_budget_inr) : null,
      expected_share_now: r4(elapsed), pacing_linear: t?.marketing_budget_inr && elapsed ? r4(f.spend_inr / (t.marketing_budget_inr * elapsed)) : null,
      remaining_budget: t?.marketing_budget_inr != null ? t.marketing_budget_inr - f.spend_inr : null },
    target_version: t?.target_version ?? null,
  };
}

// ---------------------------------------------------------------- overview
export async function getOverview(db: Db, ctx: Ctx) {
  const [context, funnel, targets, pacing, projection] = await Promise.all([
    getContext(db, ctx), getFunnel(db, ctx), getTargets(db, ctx), getPacing(db, ctx), getProjection(db, ctx),
  ]);
  return { context, funnel, targets, pacing, projection };
}

// ---------------------------------------------------------------- time series
export async function getTimeseries(db: Db, ctx: Ctx, metric: string, opts: { campaignId?: string | null; from?: string; to?: string; granularity?: 'day' | 'week'; cumulative?: boolean } = {}) {
  const allowed = ['identified', 'registrations', 'attendees', 'spend', 'sessions', 'impressions', 'clicks', 'registration_start_events', 'opted_out'];
  if (!allowed.includes(metric)) throw new Error(`metric must be one of ${allowed.join(', ')}`);
  const w = await getWorkspace(db, ctx.ws);
  const to = opts.to && opts.to < ctx.asOf ? opts.to : ctx.asOf;
  const rows = await db.query(`select day, value from fn_timeseries($1, $2, $3, $4, $5)`, [ctx.ws, to, metric, opts.campaignId ?? null, ctx.attribution]);
  const from = opts.from ?? (w.campaign_start < w.history_start ? w.campaign_start : w.history_start);
  const map = new Map(rows.map((r: any) => [r.day, Number(r.value)]));
  let series: { period: string; value: number }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) series.push({ period: d, value: map.get(d) ?? 0 });
  // counts before "from" for cumulative
  const before = rows.filter((r: any) => r.day < from).reduce((a: number, r: any) => a + Number(r.value), 0);
  if (opts.granularity === 'week') {
    const wk: Record<string, number> = {};
    for (const s of series) { const n = dayNum(s.period); const monday = addDays(s.period, -((n + 3) % 7)); wk[monday] = (wk[monday] ?? 0) + s.value; }
    series = Object.entries(wk).map(([period, value]) => ({ period, value }));
  }
  if (opts.cumulative) { let acc = before; series = series.map((s) => ({ ...s, value: (acc += s.value) })); }
  return { metric, campaign_id: opts.campaignId ?? null, granularity: opts.granularity ?? 'day', cumulative: !!opts.cumulative,
    from, to, series, note: ['spend', 'sessions', 'impressions', 'clicks', 'registration_start_events'].includes(metric) ? 'Anonymous daily events (or INR), not unique people.' : 'Distinct external people, counted on the day of their first such event.' };
}

/** Cumulative actual vs target path for registrations / identified. */
export async function getTargetPath(db: Db, ctx: Ctx, metric: 'registrations' | 'identified' = 'registrations') {
  const w = await getWorkspace(db, ctx.ws);
  const bench = await getBenchmarks(db);
  const t = (await getTargets(db, ctx)).in_force;
  const goal = metric === 'registrations' ? t?.registration_goal : t?.identified_external_people_goal;
  const eventDate = istDate(w.event_starts_at);
  const start = w.campaign_start as string;
  const span = dayNum(eventDate) - dayNum(start);
  const actual = await getTimeseries(db, ctx, metric, { cumulative: true, from: start });
  const actualMap = new Map(actual.series.map((s) => [s.period, s.value]));
  const out: any[] = [];
  for (let d = start; d <= eventDate; d = addDays(d, 1)) {
    const f = (dayNum(d) - dayNum(start)) / span;
    out.push({ day: d, actual: d <= ctx.asOf ? actualMap.get(d) ?? null : null,
      target_curve: goal ? Math.round(goal * curveShare(bench.regCurve, f)) : null, target_linear: goal ? Math.round(goal * f) : null });
  }
  return { metric, goal, series: out, method: 'Target path = goal x CampusFest cumulative registration curve (and a linear path for comparison).' };
}

// ---------------------------------------------------------------- threshold engine
type Flag = 'scale' | 'change' | 'stop' | 'not_enough_data';
const FLAG_RANK: Record<string, number> = { stop: 3, change: 2, scale: 1, not_enough_data: 0 };

function evalRule(rule: any, value: number | null, n: number) {
  if (value === null || value === undefined || Number.isNaN(value)) return { flag: 'not_enough_data' as Flag, reason: 'No value yet for this metric.' };
  if (n < (rule.min_sample ?? 0)) return { flag: 'not_enough_data' as Flag, reason: `Sample is ${n}, below the minimum of ${rule.min_sample}.` };
  const hb = rule.direction === 'higher_better';
  if (hb ? value >= rule.scale_at : value <= rule.scale_at) return { flag: 'scale' as Flag, reason: rule.scale_action };
  if (hb ? value < rule.stop_at : value > rule.stop_at) return { flag: 'stop' as Flag, reason: rule.stop_action };
  return { flag: 'change' as Flag, reason: rule.change_action };
}

export async function getRules(db: Db, ws: string) {
  return db.query(`select * from threshold_rules where workspace_id = $1 order by applies_to, id`, [ws]);
}

export async function getFlags(db: Db, ctx: Ctx, campaigns?: any[]) {
  const camps = campaigns ?? await getCampaignMetrics(db, ctx, { withFlags: false });
  const rules = (await getRules(db, ctx.ws)).filter((r: any) => r.enabled);
  const hasAttendance = camps.some((c: any) => c.attendees > 0);
  // Benchmark for cost ratios: the college partner campaign (Chapters / College Partnerships).
  const benchCamp = camps.find((c: any) => c.channel === 'college_partners');
  const cpa = (c: any) => (hasAttendance ? c.cost_per_attendee : c.cost_per_projected_attendee_to_date);
  const benchCpa = benchCamp ? cpa(benchCamp) : null;
  const sub: Record<string, any> = {};
  const needSub = async (type: string) => (sub[type] ??= (await db.query(`select fn_subunits($1, $2, $3) x`, [ctx.ws, ctx.asOf, type]))[0].x);
  const bench = await getBenchmarks(db);
  const proShow = showRateFor('offline_pr', bench).rate;

  const byCampaign: Record<string, any> = {};
  const subunitFlags: any[] = [];
  for (const c of camps) {
    const applicable = rules.filter((r: any) => r.applies_to === c.campaign_id || r.applies_to === '*');
    const results: any[] = [];
    for (const rule of applicable) {
      let value: number | null = null, n = 0, detail = '';
      switch (rule.metric) {
        case 'cpa_ratio_vs_benchmark': {
          const v = cpa(c);
          value = v != null && benchCpa ? r2(v / benchCpa) : null;
          n = hasAttendance ? c.attendees : c.regs;
          detail = `${hasAttendance ? 'Cost per attendee' : 'Cost per projected attendee to date'} Rs ${v ?? 'n/a'} vs ${benchCamp?.campaign_name ?? 'benchmark'} Rs ${benchCpa ?? 'n/a'}`;
          if (benchCamp && benchCamp.campaign_id === c.campaign_id) detail += ' (this is the benchmark)';
          break;
        }
        case 'show_rate':
          value = hasAttendance ? c.show_rate : null; n = c.regs;
          detail = hasAttendance ? `${c.attendees} attended / ${c.regs} registered` : 'No attendance yet (event not held at this snapshot).';
          break;
        case 'regs_per_chapter': {
          const ch = await needSub('chapters');
          value = ch.length ? r2(ch.reduce((a: number, x: any) => a + x.regs, 0) / ch.length) : null; n = ch.length;
          const low = ch.filter((x: any) => x.regs < rule.stop_at);
          detail = `${ch.length} chapters, average ${value} regs each. ${low.length} chapters below ${rule.stop_at}.`;
          for (const x of ch) {
            let e = evalRule({ ...rule, min_sample: 0 }, x.regs, 1);
            if (e.flag === 'stop' && (x.cycles_below_30 ?? 0) < 2) e = { flag: 'change', reason: `Below ${rule.stop_at} for ${x.cycles_below_30 ?? 0} cycle(s); stop only after two cycles. ${rule.change_action}` };
            subunitFlags.push({ type: 'chapter', id: x.chapter_id, name: x.college_name, campaign_id: c.campaign_id, metric: 'regs', value: x.regs, ...e });
          }
          break;
        }
        case 'regs_per_fellow_week': {
          const fl = await needSub('fellows');
          const weeks = fl.reduce((a: number, x: any) => a + (x.weeks_active || 0), 0);
          value = weeks ? r2(fl.reduce((a: number, x: any) => a + x.regs, 0) / weeks) : null; n = fl.length;
          detail = `${fl.length} fellows, ${weeks} fellow-weeks.`;
          for (const x of fl) subunitFlags.push({ type: 'fellow', id: x.fellow_id, name: `${x.name} (${x.cohort})`, campaign_id: c.campaign_id, metric: 'regs_per_week', value: r2(x.regs / Math.max(1, x.weeks_active)), ...evalRule({ ...rule, min_sample: 0 }, x.regs / Math.max(1, x.weeks_active), 1) });
          break;
        }
        case 'fellow_verified_rate': {
          const fl = await needSub('fellows');
          const regs = fl.reduce((a: number, x: any) => a + x.regs, 0), conf = fl.reduce((a: number, x: any) => a + x.confirmed, 0);
          value = regs ? r4(conf / regs) : null; n = regs;
          const byCohort: Record<string, [number, number]> = {};
          for (const x of fl) { byCohort[x.cohort] ??= [0, 0]; byCohort[x.cohort][0] += x.confirmed; byCohort[x.cohort][1] += x.regs; }
          detail = 'Verified = registration confirmed. By cohort: ' + Object.entries(byCohort).map(([k, [cf, rg]]) => `${k} ${rg ? Math.round((cf / rg) * 100) : 0}% of ${rg}`).join(', ');
          for (const x of fl) if (x.regs >= 5) subunitFlags.push({ type: 'fellow', id: x.fellow_id, name: `${x.name} (${x.cohort})`, campaign_id: c.campaign_id, metric: 'verified_rate', value: r4(x.confirmed / x.regs), ...evalRule({ ...rule, min_sample: 0 }, x.confirmed / x.regs, 1) });
          break;
        }
        case 'applications': {
          const apps = await needSub('applications');
          value = apps.reduce((a: number, x: any) => a + Number(x.count), 0); n = value ?? 0;
          detail = 'By stage: ' + apps.map((x: any) => `${x.stage} ${x.count}`).join(', ');
          break;
        }
        case 'showup_lift_pts': {
          const [{ x }] = await db.query(`select fn_showup_test($1, $2) x`, [ctx.ws, ctx.asOf]);
          const useShow = (x.treated?.attended ?? 0) > 0;
          const key = useShow ? 'show_rate' : 'confirm_rate';
          if (x.treated && x.holdout) { value = r2((x.treated[key] - x.holdout[key]) * 100); n = x.holdout.registrations; }
          detail = x.treated && x.holdout
            ? `${useShow ? 'Show' : 'Confirm'} rate treated ${(x.treated[key] * 100).toFixed(1)}% (n=${x.treated.registrations}) vs holdout ${(x.holdout[key] * 100).toFixed(1)}% (n=${x.holdout.registrations}).`
            : 'No treated / holdout groups recorded yet.';
          break;
        }
        case 'cost_per_projected_attendee': {
          const locs = await needSub('locations');
          const att = (x: any) => (hasAttendance ? x.attended : x.regs * proShow);
          const spend = locs.reduce((a: number, x: any) => a + Number(x.spend_inr), 0), a = locs.reduce((s: number, x: any) => s + att(x), 0);
          value = a ? r2(spend / a) : null; n = locs.reduce((s: number, x: any) => s + x.regs, 0);
          detail = `Location spend Rs ${spend} / ${Math.round(a)} ${hasAttendance ? 'attendees' : `projected attendees (regs x ${proShow} show rate, A)`}.`;
          for (const x of locs) subunitFlags.push({ type: 'location', id: x.location_id, name: `${x.area}: ${x.site_name}`, campaign_id: c.campaign_id, metric: 'cost_per_projected_attendee', value: att(x) ? r2(x.spend_inr / att(x)) : null, ...evalRule({ ...rule, min_sample: 0 }, att(x) ? x.spend_inr / att(x) : null, 1) });
          break;
        }
        default:
          detail = `Unknown metric ${rule.metric}`;
      }
      const e = evalRule(rule, value, n);
      results.push({ rule_id: rule.id, rule_key: rule.rule_key, label: rule.label, metric: rule.metric, value, sample: n, direction: rule.direction,
        bands: rule.direction === 'higher_better'
          ? { scale: `>= ${rule.scale_at}`, change: `${rule.stop_at} to ${rule.scale_at}`, stop: `< ${rule.stop_at}` }
          : { scale: `<= ${rule.scale_at}`, change: `${rule.scale_at} to ${rule.stop_at}`, stop: `> ${rule.stop_at}` },
        flag: e.flag, action: e.reason, detail });
    }
    const worst = results.reduce((a: any, r: any) => (!a || FLAG_RANK[r.flag] > FLAG_RANK[a.flag] ? r : a), null);
    byCampaign[c.campaign_id] = { campaign_id: c.campaign_id, campaign_name: c.campaign_name, flag: worst?.flag ?? 'none', rules: results };
  }
  return { byCampaign, subunits: subunitFlags, benchmark: benchCamp ? { campaign_id: benchCamp.campaign_id, campaign_name: benchCamp.campaign_name, cost: benchCpa } : null,
    note: 'Overall flag is the most severe rule result for the campaign (stop > change > scale). Not enough data when the sample is below the rule minimum.' };
}

// ---------------------------------------------------------------- diagnosis
async function getBottlenecksRaw(db: Db, ctx: Ctx) {
  const camps = await getCampaignMetrics(db, ctx, { withFlags: false });
  const overall = await getFunnel(db, ctx);
  const hasAttendance = overall.attended_total > 0;
  const stepDefs = [
    { key: 'people_to_reg', label: 'Identified to registered', overall: overall.rates.identified_to_registered },
    { key: 'reg_to_confirmed', label: 'Registered to confirmed', overall: overall.rates.registered_to_confirmed },
    ...(hasAttendance ? [{ key: 'show_rate', label: 'Registered to attended', overall: overall.rates.registered_to_attended }] : []),
  ];
  const per = camps.filter((c: any) => c.regs > 0).map((c: any) => {
    const steps = stepDefs.map((s) => ({ step: s.label, rate: c[s.key], drop: c[s.key] == null ? null : r4(1 - c[s.key]), overall_rate: s.overall,
      gap_vs_overall_pts: c[s.key] == null || s.overall == null ? null : r2((c[s.key] - s.overall) * 100) }));
    const biggest = steps.filter((s) => s.drop != null).sort((a, b) => (b.drop! - a.drop!))[0];
    const worstVsOverall = steps.filter((s) => s.gap_vs_overall_pts != null).sort((a, b) => a.gap_vs_overall_pts! - b.gap_vs_overall_pts!)[0];
    return { campaign_id: c.campaign_id, campaign_name: c.campaign_name, regs: c.regs, steps, biggest_drop_step: biggest, weakest_vs_overall: worstVsOverall, thin_evidence: c.thin_evidence };
  });
  const overallSteps = overall.steps.slice(1).map((s: any) => ({ step: s.label, conversion: s.conversion_from_previous, drop: s.conversion_from_previous == null ? null : r4(1 - s.conversion_from_previous) }))
    .filter((s: any) => s.conversion != null && !(s.step.startsWith('Attended') && !hasAttendance));
  const overallBiggest = [...overallSteps].sort((a, b) => b.drop - a.drop)[0];
  return { overall_steps: overallSteps, overall_biggest_drop: overallBiggest, by_campaign: per,
    note: 'Drop = 1 - conversion for each step. Identified people use first touch; registration steps use the selected attribution.' };
}

export async function comparePeriods(db: Db, ctx: Ctx, metric: string, a: { from: string; to: string }, b: { from: string; to: string }) {
  const camps = await db.query(`select campaign_id, campaign_name from campaigns where workspace_id = $1 order by campaign_id`, [ctx.ws]);
  const maxTo = [a.to, b.to].sort().pop()!;
  const ctx2 = { ...ctx, asOf: maxTo > ctx.asOf ? ctx.asOf : maxTo };
  const sumIn = (series: any[], p: { from: string; to: string }) => series.filter((s) => s.period >= p.from && s.period <= p.to).reduce((x, s) => x + s.value, 0);
  const rows: any[] = [];
  for (const c of camps) {
    const ts = await getTimeseries(db, ctx2, metric, { campaignId: c.campaign_id, from: [a.from, b.from].sort()[0] });
    const va = sumIn(ts.series, a), vb = sumIn(ts.series, b);
    rows.push({ campaign_id: c.campaign_id, campaign_name: c.campaign_name, period_a: va, period_b: vb, change: vb - va });
  }
  const tot = await getTimeseries(db, ctx2, metric, { from: [a.from, b.from].sort()[0] });
  const ta = sumIn(tot.series, a), tb = sumIn(tot.series, b);
  const change = tb - ta;
  for (const r of rows) r.share_of_change = change ? r4(r.change / change) : null;
  rows.sort((x, y) => Math.abs(y.change) - Math.abs(x.change));
  return { metric, period_a: a, period_b: b, total_a: ta, total_b: tb, change, pct_change: ta ? r4(change / ta) : null,
    unattributed_change: change - rows.reduce((x, r) => x + r.change, 0),
    by_campaign: rows, main_driver: rows[0] ?? null,
    note: `Periods are inclusive IST dates, capped at the snapshot ${ctx.asOf}. Unattributed change comes from rows with no campaign (for example walk-ins).` };
}

async function getInsightsRaw(db: Db, ctx: Ctx) {
  const [camps, funnel, pacing, bottle, proj] = await Promise.all([
    getCampaignMetrics(db, ctx), getFunnel(db, ctx), getPacing(db, ctx), getBottlenecks(db, ctx), getProjection(db, ctx),
  ]);
  const hasAttendance = funnel.attended_total > 0;
  const pct = (x: number | null) => (x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
  const inr = (x: number | null) => (x == null ? 'n/a' : `Rs ${Math.round(x).toLocaleString('en-IN')}`);
  const out: any[] = [];
  const active = camps.filter((c: any) => c.regs >= 30);

  // 1. Main conversion bottleneck by campaign.
  if (hasAttendance) {
    const overall = funnel.rates.registered_to_attended!;
    for (const c of active.filter((c: any) => c.show_rate != null && c.show_rate < overall - 0.05).sort((a: any, b: any) => a.show_rate - b.show_rate)) {
      out.push({ kind: 'bottleneck', severity: 'high', campaign_id: c.campaign_id,
        title: `${c.campaign_name} loses more people between registration and attendance`,
        text: `Bottleneck: ${c.campaign_name} has a ${pct(c.show_rate)} show rate vs ${pct(overall)} overall. Cost per attendee is ${inr(c.cost_per_attendee)}.`,
        numbers: { show_rate: c.show_rate, overall_show_rate: overall, regs: c.regs, attendees: c.attendees, cost_per_attendee: c.cost_per_attendee,
          cancelled: c.cancelled, waitlisted: c.waitlisted, interested: c.interested, email_open_rate: div(c.email_opened, c.email_sent) } });
    }
  } else {
    const overall = funnel.rates.registered_to_confirmed!;
    for (const c of active.filter((c: any) => c.reg_to_confirmed != null && c.reg_to_confirmed < overall - 0.07).sort((a: any, b: any) => a.reg_to_confirmed - b.reg_to_confirmed)) {
      out.push({ kind: 'bottleneck', severity: 'high', campaign_id: c.campaign_id,
        title: `${c.campaign_name} has a weak registration to confirmation rate`,
        text: `Bottleneck: only ${pct(c.reg_to_confirmed)} of ${c.campaign_name} registrations are confirmed vs ${pct(overall)} overall. ${c.interested} are still unconfirmed and ${c.cancelled} cancelled. Confirmation is the best early signal of show-up before the event.`,
        numbers: { reg_to_confirmed: c.reg_to_confirmed, overall_reg_to_confirmed: overall, regs: c.regs, confirmed: c.confirmed, interested: c.interested, cancelled: c.cancelled } });
    }
  }
  // 2. Biggest drop-off step per campaign.
  for (const b of bottle.by_campaign) if (b.biggest_drop_step && b.regs >= 30)
    out.push({ kind: 'drop_off', severity: 'info', campaign_id: b.campaign_id, title: `${b.campaign_name}: biggest drop is "${b.biggest_drop_step.step}"`,
      text: `${b.campaign_name} loses ${pct(b.biggest_drop_step.drop)} at "${b.biggest_drop_step.step}" (overall ${pct(b.biggest_drop_step.overall_rate == null ? null : 1 - b.biggest_drop_step.overall_rate)} drop).`,
      numbers: b.biggest_drop_step });
  // 3. Pace.
  const reg = pacing.registered as any;
  if (reg.pacing_index != null && pacing.elapsed_share < 1)
    out.push({ kind: 'pace', severity: reg.pacing_index < 0.95 ? 'high' : 'info', campaign_id: null,
      title: reg.pacing_index < 0.95 ? 'Registrations are behind pace' : 'Registrations are on pace',
      text: `${reg.actual.toLocaleString('en-IN')} registrations vs ${reg.expected_by_now.toLocaleString('en-IN')} expected by now on the CampusFest curve (pacing index ${reg.pacing_index}). Projected attendees: ${proj.projected_attendees.base.toLocaleString('en-IN')} (range ${proj.projected_attendees.low.toLocaleString('en-IN')} to ${proj.projected_attendees.high.toLocaleString('en-IN')}) vs target ${proj.target_attendees?.toLocaleString('en-IN')}.`,
      numbers: { actual: reg.actual, expected_by_now: reg.expected_by_now, pacing_index: reg.pacing_index, projected: proj.projected_attendees, target: proj.target_attendees } });
  for (const c of camps.filter((c: any) => c.target_regs && c.projected_regs != null && c.regs > 0)) {
    const ratio = c.projected_regs / c.target_regs;
    if (ratio < 0.9) out.push({ kind: 'pace', severity: 'medium', campaign_id: c.campaign_id, title: `${c.campaign_name} is projected to miss its registration plan`,
      text: `${c.campaign_name} is projected at ${c.projected_regs.toLocaleString('en-IN')} registrations vs a plan of ${c.target_regs.toLocaleString('en-IN')} (${pct(ratio)}).`,
      numbers: { regs: c.regs, projected_regs: c.projected_regs, target_regs: c.target_regs } });
  }
  // 4. Budget pace.
  for (const c of camps.filter((c: any) => c.budget_inr && pacing.elapsed_share < 1)) {
    const exp = pacing.elapsed_share;
    if (c.budget_used > exp + 0.1) out.push({ kind: 'budget', severity: 'medium', campaign_id: c.campaign_id, title: `${c.campaign_name} is spending ahead of budget pace`,
      text: `${c.campaign_name} has used ${pct(c.budget_used)} of its ${inr(c.budget_inr)} budget with ${pct(exp)} of the campaign window gone. At this rate it runs out before event day.`,
      numbers: { spend: c.spend_inr, budget: c.budget_inr, budget_used: c.budget_used, window_elapsed: exp } });
  }
  // 5. Week over week drivers (registrations).
  const asOf = ctx.asOf;
  const cmp = await comparePeriods(db, ctx, 'registrations', { from: addDays(asOf, -13), to: addDays(asOf, -7) }, { from: addDays(asOf, -6), to: asOf });
  if (cmp.total_a + cmp.total_b > 0) out.push({ kind: 'change_driver', severity: 'info', campaign_id: cmp.main_driver?.campaign_id ?? null,
    title: `Registrations ${cmp.change >= 0 ? 'up' : 'down'} ${Math.abs(cmp.change)} week over week`,
    text: `Last 7 days: ${cmp.total_b} vs previous 7 days: ${cmp.total_a} (${cmp.pct_change == null ? 'n/a' : pct(cmp.pct_change)}). Biggest driver: ${cmp.main_driver?.campaign_name} (${cmp.main_driver?.change >= 0 ? '+' : ''}${cmp.main_driver?.change}).`,
    numbers: { total_a: cmp.total_a, total_b: cmp.total_b, by_campaign: cmp.by_campaign.slice(0, 3) } });
  // 6. Opt-out rate.
  const optOverall = div(camps.reduce((a: number, c: any) => a + c.opted_out, 0), camps.reduce((a: number, c: any) => a + c.people, 0));
  for (const c of active.filter((c: any) => c.opt_out_rate != null && optOverall != null && c.opt_out_rate > optOverall * 1.5))
    out.push({ kind: 'opt_out', severity: 'medium', campaign_id: c.campaign_id, title: `${c.campaign_name} has a high opt-out rate`,
      text: `${pct(c.opt_out_rate)} of people first reached by ${c.campaign_name} opted out of emails vs ${pct(optOverall)} overall.`,
      numbers: { opted_out: c.opted_out, people: c.people, opt_out_rate: c.opt_out_rate, overall: optOverall } });
  // 7. Best value.
  const costKey = hasAttendance ? 'cost_per_attendee' : 'cost_per_projected_attendee_to_date';
  const ranked = active.filter((c: any) => c[costKey] != null && c.spend_inr > 0).sort((a: any, b: any) => a[costKey] - b[costKey]);
  if (ranked.length >= 2) out.push({ kind: 'efficiency', severity: 'info', campaign_id: ranked[0].campaign_id,
    title: `${ranked[0].campaign_name} is the cheapest source of ${hasAttendance ? 'attendees' : 'projected attendees'}`,
    text: `${hasAttendance ? 'Cost per attendee' : 'Cost per projected attendee to date'}: ${ranked.map((c: any) => `${c.campaign_name} ${inr(c[costKey])}`).join(', ')}.`,
    numbers: ranked.map((c: any) => ({ campaign_id: c.campaign_id, value: c[costKey] })) });
  // 8. Threshold flags.
  for (const c of camps.filter((c: any) => c.flag && ['stop', 'change'].includes(c.flag.flag))) {
    const r = c.flag.rules.find((x: any) => x.flag === c.flag.flag);
    out.push({ kind: 'flag', severity: c.flag.flag === 'stop' ? 'high' : 'medium', campaign_id: c.campaign_id, title: `${c.campaign_name}: ${c.flag.flag.toUpperCase()} (${r.label})`,
      text: `${r.label} is ${r.value} (${r.detail}). Rule: ${r.action}`, numbers: { value: r.value, bands: r.bands, sample: r.sample } });
  }
  const order: Record<string, number> = { high: 0, medium: 1, info: 2 };
  out.sort((a, b) => order[a.severity] - order[b.severity]);
  return out.map((x, i) => ({ id: `${ctx.ws}-${ctx.asOf}-${i + 1}`, ...x }));
}

// ---------------------------------------------------------------- reallocation
export async function simulateReallocation(db: Db, ctx: Ctx, fromId: string, toId: string, amount: number) {
  const camps = await getCampaignMetrics(db, ctx, { withFlags: false });
  const a = camps.find((c: any) => c.campaign_id === fromId), b = camps.find((c: any) => c.campaign_id === toId);
  if (!a || !b) throw new Error('Unknown campaign id');
  const hasAttendance = camps.some((c: any) => c.attendees > 0);
  const cost = (c: any) => (hasAttendance ? c.cost_per_attendee : c.cost_per_projected_attendee_to_date);
  const ca = cost(a), cb = cost(b);
  if (!ca || !cb) return { error: 'One of the campaigns has no cost per attendee yet (no spend or no attendees), so the simulation cannot run.', from: a.campaign_id, to: b.campaign_id };
  const lost = amount / ca, gained = amount / cb;
  const proj = await getProjection(db, ctx);
  const warnings: string[] = [];
  if (a.budget_inr != null && amount > a.budget_inr - a.spend_inr) warnings.push(`Only Rs ${a.budget_inr - a.spend_inr} of ${a.campaign_name}'s budget is unspent, so moving Rs ${amount} needs money that is already spent.`);
  if (a.thin_evidence || b.thin_evidence) warnings.push('One campaign has thin evidence (fewer than 30 registrations or 7 active days).');
  if (amount > b.spend_inr) warnings.push(`The amount is larger than everything ${b.campaign_name} has spent so far (Rs ${b.spend_inr}). Returns will likely fall at that scale, so the linear estimate is optimistic.`);
  return {
    from: { campaign_id: a.campaign_id, campaign_name: a.campaign_name, marginal_cost_per_attendee: ca, attendees_lost: r2(lost) },
    to: { campaign_id: b.campaign_id, campaign_name: b.campaign_name, marginal_cost_per_attendee: cb, attendees_gained: r2(gained) },
    amount_inr: amount, net_attendee_change: Math.round(gained - lost),
    projected_attendees_before: proj.projected_attendees.base, projected_attendees_after: proj.projected_attendees.base + Math.round(gained - lost),
    basis: hasAttendance ? 'actual cost per verified attendee' : 'cost per projected attendee to date (spend / (registrations x expected show rate))',
    assumptions: [
      '(A) Linear: each extra rupee buys attendees at the campaign\'s average cost so far. No saturation.',
      '(A) Diminishing returns are likely when a campaign grows fast, so the gain is an upper bound.',
      '(A) Removing budget loses attendees at the source campaign\'s average cost.',
      hasAttendance ? 'Uses historical results; a real move only affects a future campaign.' : '(A) Show rates are benchmarks until event day.',
    ],
    warnings,
  };
}

// ---------------------------------------------------------------- tasks
export async function getTasks(db: Db, ws: string, f: { owner?: string; campaign_id?: string; status?: string; overdue_as_of?: string } = {}) {
  const where = ['workspace_id = $1']; const p: unknown[] = [ws];
  if (f.owner) { p.push(`%${f.owner}%`); where.push(`owner_name ilike $${p.length}`); }
  if (f.campaign_id) { p.push(f.campaign_id); where.push(`campaign_id = $${p.length}`); }
  if (f.status) { p.push(f.status); where.push(`status = $${p.length}`); }
  if (f.overdue_as_of) { p.push(f.overdue_as_of); where.push(`due_date < $${p.length} and status <> 'done'`); }
  return db.query(`select * from tasks where ${where.join(' and ')} order by case status when 'blocked' then 0 when 'in_progress' then 1 when 'todo' then 2 else 3 end, due_date nulls last, id`, p);
}

export async function getSubunits(db: Db, ctx: Ctx, type: string) {
  if (!['chapters', 'fellows', 'locations', 'applications'].includes(type)) throw new Error('type must be chapters, fellows, locations or applications');
  const [{ x }] = await db.query(`select fn_subunits($1, $2, $3) x`, [ctx.ws, ctx.asOf, type]);
  return x;
}

export async function getDataQuality(db: Db, ctx: Ctx) {
  const [{ q }] = await db.query(`select fn_data_quality($1, $2) q`, [ctx.ws, ctx.asOf]);
  return { ...q, checkin_duplicate_rows: q.checkin_rows - q.checkin_unique_ids, daily_duplicate_rows: q.daily_rows - q.daily_unique_ids,
    history_duplicate_rows: q.history_rows - q.history_unique_ids, interaction_duplicate_rows: q.interaction_rows - q.interaction_unique_ids };
}

export function getFunnel(db: Db, ctx: Ctx, campaignId?: string | null): ReturnType<typeof getFunnelRaw> { return cached('getFunnel', ctx, String(campaignId ?? ''), () => getFunnelRaw(db, ctx, campaignId), db); }

export function getPacing(db: Db, ctx: Ctx): ReturnType<typeof getPacingRaw> { return cached('getPacing', ctx, '', () => getPacingRaw(db, ctx), db); }

export function getInsights(db: Db, ctx: Ctx): ReturnType<typeof getInsightsRaw> { return cached('getInsights', ctx, '', () => getInsightsRaw(db, ctx), db); }

export function getBottlenecks(db: Db, ctx: Ctx): ReturnType<typeof getBottlenecksRaw> { return cached('getBottlenecks', ctx, '', () => getBottlenecksRaw(db, ctx), db); }

export function getCampaignMetrics(db: Db, ctx: Ctx, opts: { withFlags?: boolean } = { withFlags: true }): Promise<any[]> {
  const withFlags = opts.withFlags !== false;
  return cached('getCampaignMetrics', ctx, String(withFlags), () => getCampaignMetricsRaw(db, ctx, { withFlags }), db);
}

export function getProjection(db: Db, ctx: Ctx, scenario: 'base' | 'low' | 'high' | 'all' = 'all'): Promise<any> {
  return cached('getProjection', ctx, scenario, () => getProjectionRaw(db, ctx, scenario), db);
}
