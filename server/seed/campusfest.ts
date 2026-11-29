// Loads the provided CampusFest 2025 xlsx into workspace 'campusfest'.
// Rows are loaded as given: duplicate source IDs are kept in the raw tables and
// removed only inside the analytics functions.
import * as XLSX from 'xlsx';
import type { Db } from '../db.js';
import { bulkInsert, serialToIst, serialToDate, blank, clearWorkspace } from './util.js';
import { seedRules } from './rules.js';

export const CAMPUSFEST = 'campusfest';

function sheet(wb: XLSX.WorkBook, name: string): Record<string, any>[] {
  const ws = wb.Sheets[name];
  if (!ws) throw new Error(`Sheet "${name}" not found in workbook`);
  return XLSX.utils.sheet_to_json(ws, { defval: null, raw: true });
}

/** data: the raw bytes of Attendee_Dataset.xlsx */
export async function importCampusFest(db: Db, data: ArrayBuffer | Uint8Array, opts: { keepTasks?: boolean } = {}) {
  const wb = XLSX.read(data);
  const ws = CAMPUSFEST;
  const ev = sheet(wb, 'Event')[0];

  await db.query(
    `insert into workspaces (id, name, kind, simulated, description, event_name, history_start, history_end,
       event_starts_at, event_ends_at, campaign_start, default_as_of, timezone, currency, fictional, budget_note)
     values ($1,$2,'provided',false,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     on conflict (id) do update set name=excluded.name, description=excluded.description, event_name=excluded.event_name,
       history_start=excluded.history_start, history_end=excluded.history_end, event_starts_at=excluded.event_starts_at,
       event_ends_at=excluded.event_ends_at, campaign_start=excluded.campaign_start, default_as_of=excluded.default_as_of,
       timezone=excluded.timezone, currency=excluded.currency, fictional=excluded.fictional, budget_note=excluded.budget_note`,
    [ws, 'CampusFest 2025 (provided data)', 'The original Challenge A dataset, loaded unchanged from Attendee_Dataset.xlsx.',
      ev.event_name, serialToDate(ev.history_start), serialToDate(ev.history_end),
      serialToIst(ev.event_starts_at), serialToIst(ev.event_ends_at), serialToDate(ev.history_start),
      serialToDate(ev.history_end), ev.timezone, ev.currency, !!ev.fictional,
      'Budget comes from the versioned Targets sheet. Campaign level budgets are not in the source data.'],
  );

  await clearWorkspace(db, ws);
  if (!opts.keepTasks) await db.query(`delete from tasks where workspace_id = $1`, [ws]);

  await bulkInsert(db, 'targets',
    ['workspace_id', 'effective_at', 'identified_external_people_goal', 'registration_goal', 'unique_external_visitors_goal', 'marketing_budget_inr', 'target_version'],
    sheet(wb, 'Targets').map((r) => [ws, serialToIst(r.effective_at), r.identified_external_people_goal, r.registration_goal, r.unique_external_visitors_goal, r.marketing_budget_inr, r.target_version]));

  await bulkInsert(db, 'campaigns',
    ['workspace_id', 'campaign_id', 'campaign_name', 'channel', 'target_audience', 'objective', 'owner_name', 'owner_id', 'created_at', 'planned_start_at', 'planned_end_at', 'status'],
    sheet(wb, 'Campaigns').map((r) => [ws, r.campaign_id, r.campaign_name, r.channel, r.target_audience, r.objective, r.owner_name, r.owner_id,
      serialToIst(r.created_at), serialToIst(r.planned_start_at), serialToIst(r.planned_end_at), 'done']));

  await bulkInsert(db, 'daily_marketing',
    ['workspace_id', 'activity_id', 'campaign_id', 'campaign_name', 'owner_name', 'owner_id', 'activity_date', 'impressions', 'clicks', 'reported_reach', 'landing_page_sessions', 'registration_starts', 'marketing_spend_inr', 'platform'],
    sheet(wb, 'Daily Marketing').map((r) => [ws, r.activity_id, blank(r.campaign_id), r.campaign_name, r.owner_name, r.owner_id, serialToDate(r.activity_date),
      r.impressions, r.clicks, r.reported_reach, r.landing_page_sessions, r.registration_starts, r.marketing_spend_inr, r.platform]));

  await bulkInsert(db, 'people',
    ['workspace_id', 'person_id', 'person_name', 'person_type', 'first_seen_at', 'first_touch_source', 'first_campaign_id', 'first_campaign_name', 'owner_name', 'owner_id'],
    sheet(wb, 'People').map((r) => [ws, r.person_id, r.person_name, r.person_type, serialToIst(r.first_seen_at), r.first_touch_source, blank(r.first_campaign_id), blank(r.first_campaign_name), blank(r.owner_name), blank(r.owner_id)]));

  await bulkInsert(db, 'interactions',
    ['workspace_id', 'interaction_id', 'person_id', 'person_name', 'campaign_id', 'campaign_name', 'owner_name', 'owner_id', 'occurred_at', 'event_type', 'detail'],
    sheet(wb, 'Interest and Engagement').map((r) => [ws, r.interaction_id, r.person_id, r.person_name, blank(r.campaign_id), blank(r.campaign_name), blank(r.owner_name), blank(r.owner_id), serialToIst(r.occurred_at), r.event_type, r.detail]));

  await bulkInsert(db, 'registrations',
    ['workspace_id', 'registration_id', 'person_id', 'person_name', 'campaign_id', 'campaign_name', 'owner_name', 'owner_id', 'registered_at'],
    sheet(wb, 'Registrations').map((r) => [ws, r.registration_id, r.person_id, r.person_name, blank(r.campaign_id), blank(r.campaign_name), blank(r.owner_name), blank(r.owner_id), serialToIst(r.registered_at)]));

  await bulkInsert(db, 'registration_history',
    ['workspace_id', 'history_id', 'registration_id', 'person_id', 'person_name', 'campaign_id', 'campaign_name', 'owner_name', 'owner_id', 'effective_at', 'status'],
    sheet(wb, 'Registration History').map((r) => [ws, r.history_id, r.registration_id, r.person_id, r.person_name, blank(r.campaign_id), blank(r.campaign_name), blank(r.owner_name), blank(r.owner_id), serialToIst(r.effective_at), r.status]));

  await bulkInsert(db, 'checkins',
    ['workspace_id', 'event_id', 'person_id', 'person_name', 'registration_id', 'campaign_id', 'campaign_name', 'owner_name', 'owner_id', 'occurred_at', 'result', 'verification', 'source'],
    sheet(wb, 'Check-ins').map((r) => [ws, r.event_id, r.person_id, r.person_name, blank(r.registration_id), blank(r.campaign_id), blank(r.campaign_name), blank(r.owner_name), blank(r.owner_id), serialToIst(r.occurred_at), r.result, r.verification, r.source]));

  await seedRules(db, ws);
  await db.exec('analyze');
  await db.query(`insert into audit_log (workspace_id, actor, action, table_name, row_key, after) values ($1,'system','reset','*',null,$2)`,
    [ws, JSON.stringify({ source: 'Attendee_Dataset.xlsx' })]);
}
