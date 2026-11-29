// Default threshold rules (from Slide 3 of the strategy deck). Users can edit them.
// Each rule: a metric computed per campaign, a direction, and two cut points.
//   higher_better: value >= scale_at -> Scale, value < stop_at -> Stop, otherwise Change
//   lower_better:  value <= scale_at -> Scale, value > stop_at -> Stop, otherwise Change
import type { Db } from '../db.js';
import { bulkInsert } from './util.js';

type Rule = [rule_key: string, label: string, applies_to: string, metric: string, direction: string,
  scale_at: number, stop_at: number, min_sample: number, scale: string, change: string, stop: string];

const CAMPUSFEST_RULES: Rule[] = [
  ['cpa_vs_benchmark', 'Cost per attendee vs best partner campaign', '*', 'cpa_ratio_vs_benchmark', 'lower_better', 1.5, 3, 30,
    'Within 1.5x of the benchmark: scale', '1.5x to 3x of the benchmark: change creative, targeting or follow-up', 'Above 3x of the benchmark: stop and move budget'],
  ['show_rate', 'Show rate (registered to attended)', '*', 'show_rate', 'higher_better', 0.75, 0.55, 30,
    'Show rate 75% or more: scale', '55% to 75%: add reminders and confirmation nudges', 'Below 55%: stop or rebuild the follow-up'],
];

const ARAMBH_RULES: Rule[] = [
  ['chapters_regs', 'Regs per active chapter', 'A01', 'regs_per_chapter', 'higher_better', 60, 30, 5,
    '60 or more regs per chapter: add 25 colleges', '30 to 60: send kits and speaker support', 'Below 30 for two cycles: stop the grant'],
  ['fellows_weekly', 'Regs per fellow per week', 'A02', 'regs_per_fellow_week', 'higher_better', 5, 2, 10,
    '5 or more per week: raise top tier rewards', '2 to 5: leaderboard and new rewards', 'Below 2: review the cohort'],
  ['fellows_verified', 'Verified conversion of fellow sign-ups', 'A02', 'fellow_verified_rate', 'higher_better', 0.6, 0.4, 10,
    'Verified rate 60% or more: keep', '40% to 60%: audit sign-ups', 'Below 40%: remove the fellow'],
  ['pitch_apps', 'Startup applications by T-10 weeks', 'A04', 'applications', 'higher_better', 1500, 800, 1,
    '1,500 or more: add expo slots', '800 to 1,500: incubator outreach', 'Below 800: finals only, smaller expo'],
  ['showup_lift', 'Show-up lift vs holdout (points)', 'A05', 'showup_lift_pts', 'higher_better', 5, 2, 30,
    'Lift of 5 points or more: roll out to all', '2 to 5 points: change message or channel', 'Below 2 points: move budget'],
  ['pro_location_cpa', 'Cost per projected attendee by location', 'A06', 'cost_per_projected_attendee', 'lower_better', 800, 1500, 30,
    'Below Rs 800: double the location', 'Rs 800 to 1,500: change creative or timing', 'Above Rs 1,500: stop the location'],
  ['cpa_vs_chapters', 'Cost per projected attendee vs Chapters', 'A07', 'cpa_ratio_vs_benchmark', 'lower_better', 1.5, 3, 30,
    'Within 1.5x of Chapters: scale', '1.5x to 3x: change', 'Above 3x: stop'],
  ['cpa_vs_chapters', 'Cost per projected attendee vs Chapters', 'A08', 'cpa_ratio_vs_benchmark', 'lower_better', 1.5, 3, 30,
    'Within 1.5x of Chapters: scale', '1.5x to 3x: change', 'Above 3x: stop'],
  ['cpa_vs_chapters', 'Cost per projected attendee vs Chapters', 'A03', 'cpa_ratio_vs_benchmark', 'lower_better', 1.5, 3, 30,
    'Within 1.5x of Chapters: scale', '1.5x to 3x: change', 'Above 3x: stop'],
];

export async function seedRules(db: Db, ws: string) {
  await db.query(`delete from threshold_rules where workspace_id = $1`, [ws]);
  const rules = ws === 'campusfest' ? CAMPUSFEST_RULES : ARAMBH_RULES;
  await bulkInsert(db, 'threshold_rules',
    ['workspace_id', 'rule_key', 'label', 'applies_to', 'metric', 'direction', 'scale_at', 'stop_at', 'min_sample', 'scale_action', 'change_action', 'stop_action'],
    rules.map((r) => [ws, ...r]));

  await db.query(`delete from rice_bets where workspace_id = $1`, [ws]);
  // RICE: reach (people per campaign window), impact (0.25 to 3), confidence (0 to 1), effort (person-months).
  await bulkInsert(db, 'rice_bets',
    ['workspace_id', 'rank', 'bet', 'reach', 'impact', 'confidence', 'effort', 'attendees', 'budget_inr', 'decision'],
    [
      [ws, 1, 'Arambh Chapters', 3000, 3, 0.8, 6, 2550, 900000, 'Double down'],
      [ws, 2, 'Fellows + Referral engine', 4100, 2, 0.8, 5, 3135, 1000000, 'Double down'],
      [ws, 3, 'Startup Pitch League + Expo', 1600, 2, 0.6, 4, 1280, 400000, 'Run'],
      [ws, 4, 'Show-up Engine', 14100, 0.5, 0.7, 2, 1100, 500000, 'Double down'],
      [ws, 5, 'Professionals Push', 2000, 1, 0.5, 4, 1000, 1200000, 'Run, stop weak locations'],
    ]);
}
