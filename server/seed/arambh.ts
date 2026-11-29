// Generates the simulated Arambh 2027 workspace from a seed.
// Same schema as the provided dataset, plus sub-units (chapters, fellows, locations,
// startup applications). Data runs from 1 Aug 2026 to the "today" date (default
// 15 Dec 2026). No check-ins unless simulateEventDay is on.
//
// Planted stories (so the dashboard and analyst have something real to find):
//   * Chapters: strong overall, but 12 of 50 chapters are inactive (< 30 regs).
//   * Fellows: good volume, but Cohort C has many unverified / duplicate sign-ups.
//   * Professionals: BKC and Powai are healthy; the Andheri cafe cluster is above
//     Rs 1,500 per projected attendee.
//   * Paid social: spending ahead of budget pace, weak registration to confirmation.
//   * Pitch League: 1,050 applications by mid-December (change zone).
//   * Show-up Engine: started 6 Dec with a 10% holdout; early lift is about 3 points.
//   * Data hygiene: vendor credits, duplicate import rows, internal and test people,
//     cancel then reconfirm status changes.
import type { Db } from '../db.js';
import { bulkInsert, clearWorkspace } from './util.js';
import { seedRules } from './rules.js';

export const ARAMBH = 'arambh2027';

// ---------- seeded random ----------
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- IST date helpers (we keep IST wall clock in a UTC Date) ----------
const DAY = 86400000;
const d0 = (s: string) => Date.parse(s + 'T00:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19) + '+05:30';
const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Ishaan', 'Kabir', 'Arjun', 'Reyansh', 'Sai', 'Rohan', 'Krish', 'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Isha', 'Kavya', 'Meera', 'Riya', 'Tara', 'Nisha', 'Pranav', 'Siddharth', 'Neha', 'Pooja', 'Rahul', 'Sneha', 'Varun', 'Zoya', 'Farhan', 'Aisha', 'Omkar', 'Tanvi', 'Yash', 'Shreya', 'Harsh', 'Manav', 'Leena', 'Akash', 'Ishita', 'Dev'];
const LAST = ['Sharma', 'Patil', 'Iyer', 'Mehta', 'Shah', 'Kulkarni', 'Desai', 'Joshi', 'Nair', 'Rao', 'Gupta', 'Kapoor', 'Verma', 'Chandra', 'Agarwal', 'Pillai', 'Khan', 'Deshmukh', 'Malhotra', 'Bose', 'Menon', 'Reddy', 'Jain', 'Sawant', 'Pawar'];
const COLLEGES = ['VJTI', 'SPIT', 'DJ Sanghvi', 'KJ Somaiya', 'Thadomal Shahani', 'Sardar Patel CoE', 'Fr. Agnel', 'NMIMS', 'Jai Hind College', 'St. Xavier\'s', 'HR College', 'Mithibai', 'NM College', 'Ruia College', 'Ruparel College', 'KC College', 'Wilson College', 'Sophia College', 'SIES', 'VESIT', 'Atharva CoE', 'Rizvi CoE', 'Thakur CoE', 'Xavier Inst. of Engg', 'MPSTME', 'ICT Mumbai', 'Welingkar', 'JBIMS', 'SIMSREE', 'KJ Somaiya Mgmt', 'Podar College', 'Jhunjhunwala College', 'Vaze College', 'Bhavans College', 'Elphinstone College', 'Sydenham College', 'Lala Lajpatrai', 'MCC Mulund', 'Datta Meghe CoE', 'Pillai CoE', 'Terna CoE', 'Bharati Vidyapeeth', 'DY Patil Nerul', 'Shah & Anchor', 'Vidyalankar', 'Don Bosco', 'Rajiv Gandhi IT', 'Universal CoE', 'Saraswati CoE', 'Watumull Inst.'];

type Camp = {
  id: string; name: string; channel: string; bet: string; owner: string; ownerId: string; status: string;
  budget: number; start: string; audience: string; objective: string;
  regs: number;        // registrations by the default snapshot
  spend: number;       // net spend by the default snapshot
  confirm: number; cancel: number; waitlist: number; // eventual status probabilities
  extraIdent: number;  // identified but not registered, as a share of regs
  optOut: number; curve: number;
};

const CAMPS: Camp[] = [
  { id: 'A01', name: 'Arambh Chapters', channel: 'college_partners', bet: 'Bet 1', owner: 'Meera Iyer', ownerId: 'T03', status: 'active', budget: 900000, start: '2026-08-01',
    audience: 'Students in Mumbai colleges reached through their own entrepreneurship chapter', objective: 'Run chapter events all year and bring chapter members to Arambh finals',
    regs: 1950, spend: 560000, confirm: 0.9, cancel: 0.04, waitlist: 0.02, extraIdent: 0.22, optOut: 0.03, curve: 0.91 },
  { id: 'A02', name: 'Arambh Fellows', channel: 'ambassadors', bet: 'Bet 2', owner: 'Dev Malhotra', ownerId: 'T06', status: 'active', budget: 700000, start: '2026-08-15',
    audience: 'Students reached by campus fellows (ambassadors)', objective: 'Tiered rewards for fellows who bring verified registrations',
    regs: 1050, spend: 430000, confirm: 0.86, cancel: 0.05, waitlist: 0.02, extraIdent: 0.25, optOut: 0.04, curve: 0.98 },
  { id: 'A03', name: 'Referral Engine', channel: 'referrals', bet: 'Bet 2', owner: 'Dev Malhotra', ownerId: 'T06', status: 'active', budget: 300000, start: '2026-09-01',
    audience: 'Friends of registrants through unique invite links', objective: 'Every registrant invites friends; reward on verified attendance',
    regs: 560, spend: 150000, confirm: 0.88, cancel: 0.04, waitlist: 0.02, extraIdent: 0.3, optOut: 0.03, curve: 1.26 },
  { id: 'A04', name: 'Startup Pitch League + Expo', channel: 'startup_league', bet: 'Bet 3', owner: 'Kabir Shah', ownerId: 'T07', status: 'active', budget: 400000, start: '2026-08-01',
    audience: 'Student and early stage founders across Mumbai', objective: 'Applications, online pitches, finals live on stage at Arambh, plus an expo',
    regs: 640, spend: 220000, confirm: 0.89, cancel: 0.03, waitlist: 0.02, extraIdent: 0.35, optOut: 0.02, curve: 0.84 },
  { id: 'A05', name: 'Show-up Engine', channel: 'retention', bet: 'Bet 4', owner: 'Arjun Verma', ownerId: 'T04', status: 'active', budget: 500000, start: '2026-12-06',
    audience: 'Everyone who has registered', objective: 'Raise show rate from 70% to 78% with nudges, a refundable deposit and entry slots',
    regs: 0, spend: 40000, confirm: 0, cancel: 0, waitlist: 0, extraIdent: 0, optOut: 0, curve: 1 },
  { id: 'A06', name: 'Professionals Push', channel: 'offline_pr', bet: 'Bet 5', owner: 'Riya Kapoor', ownerId: 'T08', status: 'active', budget: 1200000, start: '2026-09-15',
    audience: 'Working professionals near BKC, Powai, Andheri and Ghatkopar', objective: 'QR tracked activations in corporate parks and cafes, plus LinkedIn',
    regs: 0 /* from locations */, spend: 0 /* from locations */, confirm: 0.8, cancel: 0.08, waitlist: 0.02, extraIdent: 0.5, optOut: 0.05, curve: 1.05 },
  { id: 'A07', name: 'Paid Social + Creators (capped test)', channel: 'paid_social', bet: 'Test', owner: 'Nisha Rao', ownerId: 'T05', status: 'active', budget: 1000000, start: '2026-09-01',
    audience: 'Students and young professionals on Instagram and YouTube', objective: 'Test only. Scale if cost per attendee comes within 1.5x of Chapters',
    regs: 1200, spend: 860000, confirm: 0.58, cancel: 0.12, waitlist: 0.02, extraIdent: 0.45, optOut: 0.12, curve: 0.77 },
  { id: 'A08', name: 'Organic + Media Barter + Communities', channel: 'organic', bet: 'Support', owner: 'Arjun Verma', ownerId: 'T04', status: 'active', budget: 200000, start: '2026-08-01',
    audience: 'Startup communities, media partners and search traffic', objective: 'Low cost reach through barter deals and community posts',
    regs: 430, spend: 110000, confirm: 0.85, cancel: 0.05, waitlist: 0.02, extraIdent: 0.3, optOut: 0.04, curve: 0.91 },
];

// Base plan per campaign from the Slide 1 model: [registrations, attendees].
const PLAN: Record<string, [number, number]> = {
  A01: [3000, 2550], A02: [2600, 1950], A03: [1500, 1185], A04: [1600, 1280], A06: [2000, 1000], A07: [2400, 1200], A08: [1000, 700],
};

const LOCATIONS = [
  // id, area, site, qr scans, regs, spend (by default snapshot)
  ['L01', 'BKC', 'BKC corporate park, G Block', 1900, 300, 110000],
  ['L02', 'BKC', 'BKC Jio World Centre activation', 1500, 220, 90000],
  ['L03', 'BKC', 'BKC co-working spaces', 900, 140, 50000],
  ['L04', 'Powai', 'Hiranandani business park', 1700, 260, 95000],
  ['L05', 'Powai', 'Powai startup co-working hubs', 1200, 210, 70000],
  ['L06', 'Powai', 'Powai lake cafes', 700, 90, 45000],
  ['L07', 'Andheri', 'Andheri East SEEPZ / MIDC parks', 1300, 170, 85000],
  ['L08', 'Andheri', 'Andheri West cafe cluster', 1400, 100, 120000],
  ['L09', 'Andheri', 'Andheri Chakala offices', 800, 110, 50000],
  ['L10', 'Ghatkopar', 'Ghatkopar R City business towers', 600, 80, 40000],
  ['L11', 'Ghatkopar', 'Ghatkopar metro station kiosks', 500, 55, 30000],
] as const;

export interface ArambhOptions { seed?: number; today?: string; simulateEventDay?: boolean }

export async function generateArambh(db: Db, opts: ArambhOptions = {}) {
  const seed = opts.seed ?? 2027;
  const rnd = mulberry32(seed);
  const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  const between = (a: number, b: number) => a + rnd() * (b - a);
  const int = (a: number, b: number) => Math.floor(between(a, b + 1));
  const ws = ARAMBH;
  const today = opts.simulateEventDay ? '2027-02-06' : (opts.today ?? '2026-12-15');
  const TODAY = d0(today);
  const DEFAULT_TODAY = d0('2026-12-15');
  // When simulating to event day, volumes grow past mid December along the same curves.
  const growth = (TODAY - d0('2026-08-01')) / (DEFAULT_TODAY - d0('2026-08-01')); // spend and scans grow linearly
  const regGrowth = Math.pow(growth, 1.85); // registrations accelerate toward event day (matches the run-rate projection)

  await db.query(
    `insert into workspaces (id, name, kind, simulated, description, event_name, history_start, history_end,
       event_starts_at, event_ends_at, campaign_start, default_as_of, timezone, currency, fictional, budget_note)
     values ($1,'Arambh 2027 (simulated plan)','simulated',true,$2,'Arambh 2027','2026-08-01',$3,
       '2027-02-06T09:00:00+05:30','2027-02-06T20:00:00+05:30','2026-08-01',$4,'Asia/Kolkata','INR',true,$5)
     on conflict (id) do update set history_end=excluded.history_end, default_as_of=excluded.default_as_of,
       description=excluded.description, budget_note=excluded.budget_note`,
    [ws, `Simulated data for our own plan, generated with seed ${seed}. Not real results.`, today, today,
      'Acquisition budget is ₹47L across seven campaigns. The Show-up Engine has a separate ₹5L reserve, so total planned spend is ₹52L.'],
  );
  await clearWorkspace(db, ws);
  await db.query(`delete from tasks where workspace_id = $1`, [ws]);

  // ---------- targets ----------
  await bulkInsert(db, 'targets',
    ['workspace_id', 'effective_at', 'identified_external_people_goal', 'registration_goal', 'unique_external_visitors_goal', 'marketing_budget_inr', 'target_version', 'scenario'],
    [[ws, '2026-08-01T09:00:00+05:30', 17400, 14100, 10000, 4700000, 'Arambh base plan', 'base'],
     [ws, '2026-08-01T09:00:00+05:30', 25800, 20900, 15000, 6600000, 'Arambh stretch plan', 'stretch']]);

  // ---------- campaigns ----------
  await bulkInsert(db, 'campaigns',
    ['workspace_id', 'campaign_id', 'campaign_name', 'channel', 'target_audience', 'objective', 'owner_name', 'owner_id', 'created_at', 'planned_start_at', 'planned_end_at', 'bet', 'status', 'budget_inr', 'notes', 'target_regs', 'target_attendees'],
    CAMPS.map((c) => [ws, c.id, c.name, c.channel, c.audience, c.objective, c.owner, c.ownerId, '2026-07-20T10:00:00+05:30',
      c.start + 'T09:00:00+05:30', '2027-02-06T20:00:00+05:30', c.bet, c.status, c.budget,
      c.id === 'A05' ? 'Held as a separate ₹5L reserve, outside the ₹47L acquisition budget.' : null,
      PLAN[c.id]?.[0] ?? null, PLAN[c.id]?.[1] ?? null]));

  // ---------- sub-units ----------
  const chapters = COLLEGES.map((college, i) => {
    const inactive = i % 4 === 3 && i < 48; // 12 inactive chapters
    return { id: `CH${String(i + 1).padStart(2, '0')}`, college, lead: `${pick(FIRST)} ${pick(LAST)}`, inactive,
      events: inactive ? int(0, 1) : int(2, 6), weight: inactive ? between(0.15, 0.6) : between(1.0, 2.4) };
  });
  await bulkInsert(db, 'chapters', ['workspace_id', 'chapter_id', 'campaign_id', 'college_name', 'chapter_lead', 'events_held', 'grant_inr', 'cycles_below_30'],
    chapters.map((c) => [ws, c.id, 'A01', c.college, c.lead, c.events, 15000, c.inactive ? 1 : 0]));

  const cohorts = [['Cohort A', '2026-08-15', 8], ['Cohort B', '2026-09-15', 9], ['Cohort C', '2026-10-15', 8], ['Cohort D', '2026-11-10', 5]] as const;
  const fellows: { id: string; cohort: string; start: number; weight: number; fake: boolean; college: string; name: string }[] = [];
  for (const [cohort, start, n] of cohorts) {
    for (let k = 0; k < n; k++) {
      fellows.push({ id: `F${String(fellows.length + 1).padStart(3, '0')}`, cohort, start: d0(start), college: pick(COLLEGES),
        name: `${pick(FIRST)} ${pick(LAST)}`, weight: between(0.4, 1.8), fake: cohort === 'Cohort C' && rnd() < 0.7 });
    }
  }
  await bulkInsert(db, 'fellows', ['workspace_id', 'fellow_id', 'campaign_id', 'name', 'college', 'cohort', 'weeks_active', 'duplicate_signups'],
    fellows.map((f) => [ws, f.id, 'A02', f.name, f.college, f.cohort, Math.max(1, Math.round((TODAY - f.start) / (7 * DAY))), f.fake ? int(6, 14) : int(0, 1)]));

  await bulkInsert(db, 'locations', ['workspace_id', 'location_id', 'campaign_id', 'area', 'site_name', 'qr_scans', 'spend_inr'],
    LOCATIONS.map((l) => [ws, l[0], 'A06', l[1], l[2], Math.round(l[3] * growth), Math.round(l[5] * growth)]));

  // ---------- people, registrations, history, interactions ----------
  const people: unknown[][] = [];
  const regs: unknown[][] = [];
  const hist: unknown[][] = [];
  const inter: unknown[][] = [];
  const daily = new Map<string, { identified: number; starts: number }>(); // key campaign|date
  let pid = 0, rid = 0, hid = 0, iid = 0;
  const addDaily = (cid: string, ms: number, k: 'identified' | 'starts') => {
    const key = cid + '|' + dateOf(ms);
    const v = daily.get(key) ?? { identified: 0, starts: 0 };
    v[k]++; daily.set(key, v);
  };
  const addInter = (p: string, name: string, c: Camp, ms: number, type: string, detail: string) => {
    if (ms >= TODAY + DAY) return;
    inter.push([ws, `AI${String(++iid).padStart(6, '0')}`, p, name, c.id, c.name, c.owner, c.ownerId, iso(ms), type, detail]);
  };
  const SHOWUP_START = d0('2026-12-06');

  // Day weights along a rising curve from campaign start to "today".
  const dayCurve = (startMs: number, power: number) => {
    const days: number[] = []; const w: number[] = [];
    for (let t = startMs; t <= TODAY; t += DAY) { days.push(t); w.push(Math.pow((t - startMs) / DAY + 4, power)); }
    const sum = w.reduce((a, b) => a + b, 0);
    return { days, cum: w.map(((s) => (x: number) => (s += x / sum))(0)) };
  };
  const sampleDay = (curve: { days: number[]; cum: number[] }) => {
    const u = rnd(); let i = curve.cum.findIndex((c) => c >= u); if (i < 0) i = curve.days.length - 1;
    return curve.days[i];
  };

  type Sub = { type: string | null; id: string | null; fake?: boolean };
  const makePerson = (c: Camp, sub: Sub, registers: boolean, curve: { days: number[]; cum: number[] }) => {
    const p = `P${String(++pid).padStart(5, '0')}`;
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    const regDay = sampleDay(curve);
    const regMs = regDay + int(9, 22) * 3600000 + int(0, 59) * 60000;
    const seenMs = Math.max(d0(c.start), regMs - int(0, 14) * DAY - int(0, 300) * 60000);
    people.push([ws, p, name, 'external', iso(seenMs), 'campaign', c.id, c.name, c.owner, c.ownerId, sub.type, sub.id]);
    addDaily(c.id, seenMs, 'identified');
    addInter(p, name, c, seenMs, 'page_visit', 'Viewed the Arambh information page after identifying themselves.');
    if (rnd() < 0.5) addInter(p, name, c, seenMs + 600000, 'brochure_download', 'Downloaded the Arambh agenda.');
    const startsForm = registers || rnd() < 0.3;
    if (startsForm) {
      const sMs = registers ? regMs - int(2, 30) * 60000 : seenMs + int(1, 48) * 3600000;
      addInter(p, name, c, sMs, 'registration_start', 'Started the registration form.');
      if (sMs < TODAY + DAY) addDaily(c.id, sMs, 'starts');
    }
    if (rnd() < (registers ? 0.3 : 0.45)) {
      const e = seenMs + int(1, 5) * DAY;
      addInter(p, name, c, e, 'nurture_email_sent', 'Received a nurture email.');
      if (rnd() < 0.68) { addInter(p, name, c, e + 7200000, 'nurture_email_opened', 'Opened a nurture email.');
        if (rnd() < 0.35) addInter(p, name, c, e + 7400000, 'nurture_email_clicked', 'Clicked a link in a nurture email.'); }
    }
    if (rnd() < c.optOut) addInter(p, name, c, seenMs + int(2, 20) * DAY, 'opted_out', 'Opted out of event emails.');
    if (rnd() < 0.05) addInter(p, name, c, seenMs + int(1, 10) * DAY, 'event_question_submitted', 'Asked a question about the event.');
    if (!registers || regMs >= TODAY + DAY) return;

    const r = `AR${String(++rid).padStart(5, '0')}`;
    const group = regMs < SHOWUP_START + DAY * 9 ? (rnd() < 0.1 ? 'holdout' : 'treated') : null;
    regs.push([ws, r, p, name, c.id, c.name, c.owner, c.ownerId, iso(regMs), group]);
    const h = (ms: number, status: string) => { if (ms < TODAY + DAY) hist.push([ws, `AH${String(++hid).padStart(6, '0')}`, r, p, name, c.id, c.name, c.owner, c.ownerId, iso(ms), status]); };
    h(regMs, 'interested');
    let confirm = c.confirm, cancel = c.cancel;
    if (sub.fake) { confirm = 0.3; cancel = 0.1; }               // fake / duplicate sign-ups rarely verify
    if (group === 'holdout') confirm -= 0.02;                    // no Show-up nudges
    const u = rnd();
    const confirmMs = regMs + int(2, 120) * 3600000;
    if (u < confirm) {
      h(confirmMs, 'confirmed');
      if (rnd() < 0.03) { const cx = confirmMs + int(3, 20) * DAY; h(cx, 'cancelled'); h(cx + int(1, 6) * DAY, 'confirmed'); }
    } else if (u < confirm + cancel) {
      h(confirmMs, 'confirmed'); h(confirmMs + int(2, 30) * DAY, 'cancelled');
    } else if (u < confirm + cancel + c.waitlist) {
      h(confirmMs, 'waitlisted');
    } // else stays interested (never verified)
  };

  for (const c of CAMPS) {
    if (c.id === 'A05') continue;
    const curve = dayCurve(d0(c.start), c.curve);
    const extra = (n: number, sub: Sub) => { for (let k = 0; k < Math.round(n * c.extraIdent); k++) makePerson(c, sub, false, curve); };
    if (c.id === 'A01') {
      const totalW = chapters.reduce((a, ch) => a + ch.weight, 0);
      for (const ch of chapters) {
        const n = ch.inactive ? int(6, 26) : Math.round((c.regs - 12 * 16) * (ch.weight / (totalW - chapters.filter((x) => x.inactive).reduce((a, x) => a + x.weight, 0))) * regGrowth);
        for (let k = 0; k < n; k++) makePerson(c, { type: 'chapter', id: ch.id }, true, curve);
        extra(n, { type: 'chapter', id: ch.id });
      }
    } else if (c.id === 'A02') {
      const totalW = fellows.reduce((a, f) => a + f.weight * Math.max(1, (TODAY - f.start) / (7 * DAY)), 0);
      for (const f of fellows) {
        const weeks = Math.max(1, (TODAY - f.start) / (7 * DAY));
        const n = Math.round(c.regs * regGrowth * (f.weight * weeks) / totalW);
        const fc = dayCurve(f.start, 1.1);
        for (let k = 0; k < n; k++) makePerson(c, { type: 'fellow', id: f.id, fake: f.fake && rnd() < 0.75 }, true, fc);
        for (let k = 0; k < Math.round(n * c.extraIdent); k++) makePerson(c, { type: 'fellow', id: f.id }, false, fc);
      }
    } else if (c.id === 'A06') {
      for (const l of LOCATIONS) {
        const n = Math.round(l[4] * 0.8 * regGrowth);
        for (let k = 0; k < n; k++) makePerson(c, { type: 'location', id: l[0] }, true, curve);
        extra(n, { type: 'location', id: l[0] });
      }
    } else {
      const n = Math.round(c.regs * regGrowth);
      for (let k = 0; k < n; k++) makePerson(c, { type: null, id: null }, true, curve);
      extra(n, { type: null, id: null });
    }
  }

  // Internal, staff and test people. They must never count in external KPIs.
  const a08 = CAMPS.find((c) => c.id === 'A08')!;
  for (const [type, n, src] of [['internal', 30, 'internal_registration'], ['staff', 8, 'event_access'], ['test', 6, 'internal_registration']] as const) {
    for (let k = 0; k < n; k++) {
      const p = `${type[0].toUpperCase()}${String(k + 1).padStart(4, '0')}`;
      const ms = d0('2026-08-05') + int(0, 120) * DAY;
      people.push([ws, p, `${pick(FIRST)} ${pick(LAST)}`, type, iso(ms), src, null, null, null, null, null, null]);
      if (type !== 'staff' && k % 3 !== 2) {
        const r = `AR${String(++rid).padStart(5, '0')}`;
        regs.push([ws, r, p, 'Internal user', a08.id, a08.name, a08.owner, a08.ownerId, iso(ms + 3600000), null]);
        hist.push([ws, `AH${String(++hid).padStart(6, '0')}`, r, p, 'Internal user', a08.id, a08.name, a08.owner, a08.ownerId, iso(ms + 3600000), 'confirmed']);
      }
    }
  }

  // Import copies (same stable ID repeated). Analytics must count these once.
  for (let k = 0; k < 5; k++) hist.push([...hist[int(0, hist.length - 1)]]);
  for (let k = 0; k < 6; k++) inter.push([...inter[int(0, inter.length - 1)]]);

  await bulkInsert(db, 'people', ['workspace_id', 'person_id', 'person_name', 'person_type', 'first_seen_at', 'first_touch_source', 'first_campaign_id', 'first_campaign_name', 'owner_name', 'owner_id', 'sub_unit_type', 'sub_unit_id'], people);
  await bulkInsert(db, 'registrations', ['workspace_id', 'registration_id', 'person_id', 'person_name', 'campaign_id', 'campaign_name', 'owner_name', 'owner_id', 'registered_at', 'showup_group'], regs);
  await bulkInsert(db, 'registration_history', ['workspace_id', 'history_id', 'registration_id', 'person_id', 'person_name', 'campaign_id', 'campaign_name', 'owner_name', 'owner_id', 'effective_at', 'status'], hist);
  await bulkInsert(db, 'interactions', ['workspace_id', 'interaction_id', 'person_id', 'person_name', 'campaign_id', 'campaign_name', 'owner_name', 'owner_id', 'occurred_at', 'event_type', 'detail'], inter);

  // ---------- startup applications ----------
  const apps: unknown[][] = [];
  const appCurve = dayCurve(d0('2026-08-01'), 1.25);
  const nApps = Math.round(1050 * Math.min(growth, 1.45));
  for (let k = 0; k < nApps; k++) {
    const ms = sampleDay(appCurve) + int(9, 23) * 3600000;
    const u = rnd();
    const stage = u < 0.57 ? 'applied' : u < 0.86 ? 'screened' : u < 0.97 ? 'pitched_online' : 'finalist';
    apps.push([ws, `SA${String(k + 1).padStart(4, '0')}`, 'A04', `${pick(['Agri', 'Fin', 'Health', 'Ed', 'Climate', 'Mobility', 'Retail', 'Deep'])}${pick(['Nest', 'Loop', 'Spark', 'Bridge', 'Grid', 'Pulse', 'Leaf', 'Kart'])} ${int(1, 99)}`, pick(COLLEGES), stage, iso(ms)]);
  }
  await bulkInsert(db, 'startup_applications', ['workspace_id', 'application_id', 'campaign_id', 'startup_name', 'college', 'stage', 'applied_at'], apps);

  // ---------- daily marketing ----------
  const dm: unknown[][] = [];
  const locSpend = LOCATIONS.reduce((a, l) => a + l[5], 0);
  for (const c of CAMPS) {
    const startMs = d0(c.start);
    if (startMs > TODAY) continue;
    const curve = dayCurve(startMs, c.id === 'A07' ? 0.6 : c.curve * 0.8); // paid social spends early and fast
    const total = Math.round((c.id === 'A06' ? locSpend : c.spend) * growth);
    // Random daily weights along the curve, normalised so the days add up exactly to the total.
    const raw = curve.days.map((_, i) => (curve.cum[i] - (i ? curve.cum[i - 1] : 0)) * between(0.7, 1.3));
    const rawSum = raw.reduce((a, b) => a + b, 0);
    const amounts = raw.map((w) => Math.round((total * w) / rawSum / 100) * 100);
    amounts[amounts.length - 1] += total - amounts.reduce((a, b) => a + b, 0);
    curve.days.forEach((day, i) => {
      const id = daily.get(c.id + '|' + dateOf(day)) ?? { identified: 0, starts: 0 };
      const spend = amounts[i];
      const sessions = Math.round((id.identified / 0.14) * between(0.85, 1.15)) + (c.id === 'A05' ? 0 : int(5, 25));
      const imprMult = c.channel === 'paid_social' ? 55 : c.channel === 'offline_pr' ? 12 : 25;
      const impressions = Math.round(sessions * imprMult * between(0.8, 1.2));
      dm.push([ws, `AD-${c.id}-${dateOf(day).replaceAll('-', '')}`, c.id, c.name, c.owner, c.ownerId, dateOf(day),
        impressions, Math.round(sessions * between(1.05, 1.4)), Math.round(impressions * between(0.45, 0.65)), sessions,
        Math.round(id.starts * between(1.1, 1.5)), spend, c.channel === 'paid_social' ? 'paid platform' : 'campaign link analytics']);
    });
  }
  // Vendor credits (negative spend posted on their own date) and import copies.
  const credit = (cid: string, date: string, amt: number) => {
    const c = CAMPS.find((x) => x.id === cid)!;
    if (d0(date) <= TODAY) dm.push([ws, `AD-${cid}-${date.replaceAll('-', '')}-CR`, cid, c.name, c.owner, c.ownerId, date, 0, 0, 0, 0, 0, -amt, 'marketing ledger adjustment']);
  };
  credit('A07', '2026-11-20', 12000); credit('A06', '2026-12-02', 8000); credit('A01', '2026-10-18', 5000);
  for (let k = 0; k < 3; k++) dm.push([...dm[int(0, dm.length - 1)]]);
  await bulkInsert(db, 'daily_marketing', ['workspace_id', 'activity_id', 'campaign_id', 'campaign_name', 'owner_name', 'owner_id', 'activity_date', 'impressions', 'clicks', 'reported_reach', 'landing_page_sessions', 'registration_starts', 'marketing_spend_inr', 'platform'], dm);

  // ---------- optional event day ----------
  if (opts.simulateEventDay) {
    const showBy: Record<string, number> = { A01: 0.85, A02: 0.75, A03: 0.79, A04: 0.8, A06: 0.5, A07: 0.5, A08: 0.7 };
    const latest = await db.query(`select * from fn_regs($1, '2027-02-06')`, [ws]);
    const ch: unknown[][] = []; let eid = 0;
    const evStart = d0('2027-02-06') + 9 * 3600000;
    for (const r of latest) {
      let p = (showBy[r.reg_campaign_id] ?? 0.7) * (r.status === 'confirmed' ? 1.08 : 0.35);
      const reg = regs.find((x) => x[1] === r.registration_id);
      if (reg && reg[9] === 'treated') p += 0.06;
      if (rnd() < Math.min(p, 0.97)) {
        const ms = evStart + int(0, 300) * 60000;
        ch.push([ws, `ACK${String(++eid).padStart(6, '0')}`, r.person_id, null, r.registration_id, r.reg_campaign_id, null, null, null, iso(ms), 'admitted', 'verified', rnd() < 0.9 ? 'scanner' : 'manual']);
        if (rnd() < 0.5) ch.push([ws, `ACK${String(++eid).padStart(6, '0')}`, r.person_id, null, r.registration_id, r.reg_campaign_id, null, null, null, iso(ms + int(60, 240) * 60000), 'admitted', 'verified', 'scanner']);
      } else if (rnd() < 0.02) {
        ch.push([ws, `ACK${String(++eid).padStart(6, '0')}`, r.person_id, null, r.registration_id, r.reg_campaign_id, null, null, null, iso(evStart), 'denied', 'verified', 'scanner']);
      }
    }
    // Walk-ins: about 6.1% of attendees (CampusFest ratio).
    const walk = Math.round(ch.length * 0.04);
    for (let k = 0; k < walk; k++) {
      const p = `W${String(k + 1).padStart(4, '0')}`; const ms = evStart + int(0, 400) * 60000;
      await db.query(`insert into people (workspace_id, person_id, person_name, person_type, first_seen_at, first_touch_source) values ($1,$2,$3,'external',$4,'walk_in')`, [ws, p, `${pick(FIRST)} ${pick(LAST)}`, iso(ms)]);
      ch.push([ws, `ACK${String(++eid).padStart(6, '0')}`, p, null, null, null, null, null, null, iso(ms), 'admitted', 'verified', 'manual']);
    }
    await bulkInsert(db, 'checkins', ['workspace_id', 'event_id', 'person_id', 'person_name', 'registration_id', 'campaign_id', 'campaign_name', 'owner_name', 'owner_id', 'occurred_at', 'result', 'verification', 'source'], ch);
  }

  await seedRules(db, ws);
  await seedTasks(db, ws);
  await db.query(`insert into audit_log (workspace_id, actor, action, table_name, after) values ($1,'system','reset','*',$2)`,
    [ws, JSON.stringify({ generator: 'generate_arambh', seed, today, simulateEventDay: !!opts.simulateEventDay })]);
  await db.exec('analyze');
  return { people: people.length, registrations: regs.length, history: hist.length, interactions: inter.length, daily: dm.length, applications: apps.length };
}

async function seedTasks(db: Db, ws: string) {
  await bulkInsert(db, 'tasks', ['workspace_id', 'title', 'description', 'campaign_id', 'owner_name', 'due_date', 'status', 'priority', 'source'], [
    [ws, 'Sign 10 more college chapters in Navi Mumbai', 'Pilot showed strong regs per chapter. Extend to Navi Mumbai colleges.', 'A01', 'Meera Iyer', '2026-12-20', 'in_progress', 'high', 'manual'],
    [ws, 'Send speaker kits to low activity chapters', 'Chapters under 30 regs get a speaker and an event kit.', 'A01', 'Meera Iyer', '2026-12-18', 'todo', 'medium', 'manual'],
    [ws, 'Launch fellow leaderboard v2', 'Weekly leaderboard with new reward tiers.', 'A02', 'Dev Malhotra', '2026-12-12', 'done', 'medium', 'manual'],
    [ws, 'Incubator outreach for Pitch League', 'Contact SINE, Riidl and NMIMS incubators to lift applications.', 'A04', 'Kabir Shah', '2026-12-22', 'todo', 'high', 'manual'],
    [ws, 'Set up WhatsApp reminder flow', 'Show-up Engine: T-30, T-7 and T-1 reminders, holdout excluded.', 'A05', 'Arjun Verma', '2026-12-10', 'done', 'high', 'manual'],
    [ws, 'Book January BKC activation slots', 'Two more weekday lunch slots at BKC G Block.', 'A06', 'Riya Kapoor', '2027-01-05', 'todo', 'medium', 'manual'],
    [ws, 'Refresh creator briefs', 'Creators to push confirmation, not just sign-ups.', 'A07', 'Nisha Rao', '2026-12-08', 'blocked', 'medium', 'manual'],
  ]);
}
