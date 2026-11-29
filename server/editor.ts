// Data editor: whitelisted tables and columns, every write goes to the audit log
// and bumps the data version so cached benchmarks are recomputed.
import type { Db } from './db.js';
import { bumpDataVersion } from './analytics.js';

type TableDef = { key: string; cols: string[]; orderBy: string; searchCols?: string[] };

export const TABLES: Record<string, TableDef> = {
  campaigns: { key: 'campaign_id', orderBy: 'campaign_id', searchCols: ['campaign_name', 'owner_name', 'channel'],
    cols: ['campaign_id', 'campaign_name', 'channel', 'bet', 'status', 'owner_name', 'owner_id', 'budget_inr', 'target_regs', 'target_attendees', 'planned_start_at', 'planned_end_at', 'target_audience', 'objective', 'notes'] },
  targets: { key: 'row_id', orderBy: 'effective_at, row_id',
    cols: ['row_id', 'effective_at', 'target_version', 'scenario', 'identified_external_people_goal', 'registration_goal', 'unique_external_visitors_goal', 'marketing_budget_inr'] },
  daily_marketing: { key: 'row_id', orderBy: 'activity_date desc, campaign_id, row_id', searchCols: ['campaign_id', 'activity_id', 'platform'],
    cols: ['row_id', 'activity_id', 'campaign_id', 'activity_date', 'marketing_spend_inr', 'impressions', 'clicks', 'reported_reach', 'landing_page_sessions', 'registration_starts', 'platform'] },
  people: { key: 'row_id', orderBy: 'person_id, row_id', searchCols: ['person_id', 'person_name', 'person_type', 'first_campaign_id'],
    cols: ['row_id', 'person_id', 'person_name', 'person_type', 'first_seen_at', 'first_touch_source', 'first_campaign_id', 'sub_unit_type', 'sub_unit_id'] },
  registrations: { key: 'row_id', orderBy: 'registered_at desc, row_id', searchCols: ['registration_id', 'person_id', 'person_name', 'campaign_id'],
    cols: ['row_id', 'registration_id', 'person_id', 'person_name', 'campaign_id', 'registered_at', 'showup_group'] },
  registration_history: { key: 'row_id', orderBy: 'effective_at desc, row_id', searchCols: ['registration_id', 'person_id', 'status', 'history_id'],
    cols: ['row_id', 'history_id', 'registration_id', 'person_id', 'campaign_id', 'effective_at', 'status'] },
  checkins: { key: 'row_id', orderBy: 'occurred_at desc, row_id', searchCols: ['event_id', 'person_id', 'campaign_id', 'result'],
    cols: ['row_id', 'event_id', 'person_id', 'registration_id', 'campaign_id', 'occurred_at', 'result', 'verification', 'source'] },
  interactions: { key: 'row_id', orderBy: 'occurred_at desc, row_id', searchCols: ['interaction_id', 'person_id', 'event_type', 'campaign_id'],
    cols: ['row_id', 'interaction_id', 'person_id', 'campaign_id', 'occurred_at', 'event_type', 'detail'] },
  chapters: { key: 'chapter_id', orderBy: 'chapter_id', searchCols: ['college_name', 'chapter_lead'],
    cols: ['chapter_id', 'campaign_id', 'college_name', 'chapter_lead', 'events_held', 'grant_inr', 'cycles_below_30'] },
  fellows: { key: 'fellow_id', orderBy: 'fellow_id', searchCols: ['name', 'college', 'cohort'],
    cols: ['fellow_id', 'campaign_id', 'name', 'college', 'cohort', 'weeks_active', 'duplicate_signups'] },
  locations: { key: 'location_id', orderBy: 'location_id', searchCols: ['area', 'site_name'],
    cols: ['location_id', 'campaign_id', 'area', 'site_name', 'qr_scans', 'spend_inr'] },
  startup_applications: { key: 'application_id', orderBy: 'applied_at desc', searchCols: ['startup_name', 'college', 'stage'],
    cols: ['application_id', 'campaign_id', 'startup_name', 'college', 'stage', 'applied_at'] },
  threshold_rules: { key: 'id', orderBy: 'applies_to, id',
    cols: ['id', 'rule_key', 'label', 'applies_to', 'metric', 'direction', 'scale_at', 'stop_at', 'min_sample', 'scale_action', 'change_action', 'stop_action', 'enabled'] },
  rice_bets: { key: 'id', orderBy: 'rank, id', cols: ['id', 'rank', 'bet', 'reach', 'impact', 'confidence', 'effort', 'attendees', 'budget_inr', 'decision'] },
  tasks: { key: 'id', orderBy: 'id', searchCols: ['title', 'owner_name', 'campaign_id', 'status'],
    cols: ['id', 'title', 'description', 'campaign_id', 'owner_name', 'due_date', 'status', 'priority', 'source', 'linked_insight', 'evidence', 'created_at', 'updated_at'] },
};

function def(table: string) {
  const d = TABLES[table];
  if (!d) throw new HttpError(400, `Table ${table} is not editable`);
  return d;
}

export class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function audit(db: Db, ws: string, actor: string, action: string, table: string, key: unknown, before: unknown, after: unknown) {
  await db.query(`insert into audit_log (workspace_id, actor, action, table_name, row_key, before, after) values ($1,$2,$3,$4,$5,$6,$7)`,
    [ws, actor, action, table, key == null ? null : String(key), before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null]);
}

export async function listRows(db: Db, ws: string, table: string, q: { limit?: number; offset?: number; search?: string }) {
  const d = def(table);
  const p: unknown[] = [ws]; const where = ['workspace_id = $1'];
  if (q.search && d.searchCols) { p.push(`%${q.search}%`); where.push('(' + d.searchCols.map((c) => `${c}::text ilike $${p.length}`).join(' or ') + ')'); }
  const limit = Math.min(500, q.limit ?? 50), offset = q.offset ?? 0;
  const rows = await db.query(`select ${d.cols.join(', ')} from ${table} where ${where.join(' and ')} order by ${d.orderBy} limit ${limit} offset ${offset}`, p);
  const [{ n }] = await db.query(`select count(*)::int n from ${table} where ${where.join(' and ')}`, p);
  return { table, key: d.key, columns: d.cols, rows, total: n, limit, offset };
}

function clean(d: TableDef, values: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (!d.cols.includes(k) || k === 'row_id' || (k === 'id' && d.key === 'id') || k === 'created_at' || k === 'updated_at') continue;
    out[k] = v === '' ? null : v;
  }
  return out;
}

export async function updateRow(db: Db, ws: string, table: string, key: string, values: Record<string, unknown>, actor = 'user') {
  const d = def(table);
  const [before] = await db.query(`select * from ${table} where workspace_id = $1 and ${d.key}::text = $2`, [ws, key]);
  if (!before) throw new HttpError(404, `${table} ${key} not found`);
  const v = clean(d, values);
  delete v[d.key];
  if (!Object.keys(v).length) throw new HttpError(400, 'Nothing to update');
  const sets = Object.keys(v).map((k, i) => `${k} = $${i + 3}`);
  if (table === 'tasks') sets.push('updated_at = now()');
  const [after] = await db.query(`update ${table} set ${sets.join(', ')} where workspace_id = $1 and ${d.key}::text = $2 returning *`, [ws, key, ...Object.values(v)]);
  await audit(db, ws, actor, 'update', table, key, before, after);
  bumpDataVersion();
  return after;
}

export async function insertRow(db: Db, ws: string, table: string, values: Record<string, unknown>, actor = 'user') {
  const d = def(table);
  const v = clean(d, values);
  if (d.key !== 'row_id' && d.key !== 'id' && values[d.key] != null) v[d.key] = values[d.key];
  const cols = ['workspace_id', ...Object.keys(v)];
  const [after] = await db.query(`insert into ${table} (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning *`, [ws, ...Object.values(v)]);
  await audit(db, ws, actor, 'insert', table, after[d.key], null, after);
  bumpDataVersion();
  return after;
}

export async function deleteRow(db: Db, ws: string, table: string, key: string, actor = 'user') {
  const d = def(table);
  const [before] = await db.query(`delete from ${table} where workspace_id = $1 and ${d.key}::text = $2 returning *`, [ws, key]);
  if (!before) throw new HttpError(404, `${table} ${key} not found`);
  await audit(db, ws, actor, 'delete', table, key, before, null);
  bumpDataVersion();
  return before;
}

/** Bulk delete by a filter on one column (for example delete 50 check-ins of one campaign). */
export async function deleteWhere(db: Db, ws: string, table: string, column: string, value: string, limit: number, actor = 'user') {
  const d = def(table);
  if (!d.cols.includes(column)) throw new HttpError(400, `Unknown column ${column}`);
  const rows = await db.query(`delete from ${table} where workspace_id = $1 and ${d.key} in (select ${d.key} from ${table} where workspace_id = $1 and ${column}::text = $2 order by ${d.key} limit $3) returning *`, [ws, value, Math.min(limit, 5000)]);
  await audit(db, ws, actor, 'delete', table, `${column}=${value} (${rows.length} rows)`, rows.slice(0, 200), null);
  bumpDataVersion();
  return { deleted: rows.length };
}

// ---------- convenience actions ----------
const now = () => new Date().toISOString();

export async function addRegistration(db: Db, ws: string, b: { person_id?: string; person_name?: string; campaign_id: string; registered_at?: string; status?: string }) {
  const at = b.registered_at || now();
  const [camp] = await db.query(`select * from campaigns where workspace_id = $1 and campaign_id = $2`, [ws, b.campaign_id]);
  if (!camp) throw new HttpError(400, `Unknown campaign ${b.campaign_id}`);
  let pid = b.person_id;
  if (!pid) {
    const [{ n }] = await db.query(`select count(*)::int n from people where workspace_id = $1`, [ws]);
    pid = `M${String(n + 1).padStart(5, '0')}`;
    await insertRow(db, ws, 'people', { person_id: pid, person_name: b.person_name || 'Manual entry', person_type: 'external', first_seen_at: at, first_touch_source: 'campaign', first_campaign_id: b.campaign_id });
  }
  const rid = `MR${Date.now().toString(36).toUpperCase()}`;
  const reg = await insertRow(db, ws, 'registrations', { registration_id: rid, person_id: pid, person_name: b.person_name || null, campaign_id: b.campaign_id, registered_at: at });
  await db.query(`update registrations set campaign_name = $1, owner_name = $2, owner_id = $3 where row_id = $4`, [camp.campaign_name, camp.owner_name, camp.owner_id, reg.row_id]);
  const hist = await insertRow(db, ws, 'registration_history', { history_id: `MH${Date.now().toString(36).toUpperCase()}`, registration_id: rid, person_id: pid, campaign_id: b.campaign_id, effective_at: at, status: b.status || 'confirmed' });
  return { registration: reg, history: hist };
}

export async function changeStatus(db: Db, ws: string, b: { registration_id: string; status: string; effective_at?: string }) {
  if (!['interested', 'confirmed', 'cancelled', 'waitlisted'].includes(b.status)) throw new HttpError(400, 'status must be interested, confirmed, cancelled or waitlisted');
  const [r] = await db.query(`select * from registrations where workspace_id = $1 and registration_id = $2 limit 1`, [ws, b.registration_id]);
  if (!r) throw new HttpError(404, `Registration ${b.registration_id} not found`);
  return insertRow(db, ws, 'registration_history', { history_id: `MH${Date.now().toString(36).toUpperCase()}`, registration_id: r.registration_id, person_id: r.person_id, campaign_id: r.campaign_id, effective_at: b.effective_at || now(), status: b.status });
}

export async function addCheckin(db: Db, ws: string, b: { person_id: string; occurred_at?: string; result?: string; verification?: string; source?: string }) {
  const [r] = await db.query(`select * from registrations where workspace_id = $1 and person_id = $2 order by registered_at limit 1`, [ws, b.person_id]);
  return insertRow(db, ws, 'checkins', { event_id: `MC${Date.now().toString(36).toUpperCase()}`, person_id: b.person_id, registration_id: r?.registration_id ?? null,
    campaign_id: r?.campaign_id ?? null, occurred_at: b.occurred_at || now(), result: b.result || 'admitted', verification: b.verification || 'verified', source: b.source || 'manual' });
}

export async function getAudit(db: Db, ws: string, limit = 100, table?: string, key?: string) {
  const p: unknown[] = [ws]; let w = 'workspace_id = $1';
  if (table) { p.push(table); w += ` and table_name = $${p.length}`; }
  if (key) { p.push(key); w += ` and row_key = $${p.length}`; }
  return db.query(`select * from audit_log where ${w} order by id desc limit ${Math.min(limit, 500)}`, p);
}
