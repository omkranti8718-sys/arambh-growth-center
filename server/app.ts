// HTTP API. The same app runs on Node locally (server/index.ts) and on Vercel (api/).
import { Hono } from 'hono';
import path from 'node:path';
import { getDb, applySchema } from './db.js';
import * as A from './analytics.js';
import * as E from './editor.js';
import { importCampusFest, CAMPUSFEST } from './seed/campusfest.js';
import { generateArambh, ARAMBH } from './seed/arambh.js';
import { chat, confirmDraft, noteConfirmation } from './chat.js';

export const app = new Hono().basePath('/api');

let ready: Promise<void> | null = null;
/** Creates the schema and seeds both workspaces on first run. */
async function ensureReady() {
  ready ??= (async () => {
    const db = await getDb();
    await applySchema(db);
    const ws = await db.query(`select id from workspaces`);
    if (!ws.find((w: any) => w.id === CAMPUSFEST)) await importCampusFest(db, xlsxPath());
    if (!ws.find((w: any) => w.id === ARAMBH)) await generateArambh(db, { seed: 2027 });
  })().catch((e) => { ready = null; throw e; });
  return ready;
}
const xlsxPath = () => process.env.DATASET_PATH || path.resolve(process.cwd(), 'data/Attendee_Dataset.xlsx');

app.use('*', async (c, next) => { await ensureReady(); await next(); });

app.onError((err, c) => {
  const status = err instanceof E.HttpError ? err.status : 500;
  if (status === 500) console.error(err);
  return c.json({ error: err.message }, status as any);
});

async function ctxFrom(c: any): Promise<A.Ctx> {
  const db = await getDb();
  const ws = c.req.query('ws') || CAMPUSFEST;
  const w = await A.getWorkspace(db, ws);
  const asOf = c.req.query('as_of') || w.default_as_of;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new E.HttpError(400, 'as_of must be YYYY-MM-DD');
  const attribution = c.req.query('attribution') === 'first_touch' ? 'first_touch' : 'registration';
  return { ws, asOf, attribution };
}

// ---- read ----
app.get('/health', (c) => c.json({ ok: true }));
app.get('/workspaces', async (c) => c.json(await A.listWorkspaces(await getDb())));
app.get('/context', async (c) => c.json(await A.getContext(await getDb(), await ctxFrom(c))));
app.get('/overview', async (c) => {
  const db = await getDb(); const ctx = await ctxFrom(c);
  const [ov, path] = await Promise.all([A.getOverview(db, ctx), A.getTargetPath(db, ctx, 'registrations')]);
  return c.json({ ...ov, target_path: path });
});
app.get('/funnel', async (c) => c.json(await A.getFunnel(await getDb(), await ctxFrom(c), c.req.query('campaign_id') || null)));
app.get('/campaigns', async (c) => c.json(await A.getCampaignMetrics(await getDb(), await ctxFrom(c))));
app.get('/campaigns/:id', async (c) => {
  const db = await getDb(); const ctx = await ctxFrom(c); const id = c.req.param('id');
  const all = await A.getCampaignMetrics(db, ctx);
  const camp = all.find((x: any) => x.campaign_id === id);
  if (!camp) throw new E.HttpError(404, `Campaign ${id} not found`);
  const [funnel, regs, spend, tasks, audit] = await Promise.all([
    A.getFunnel(db, ctx, id),
    A.getTimeseries(db, ctx, 'registrations', { campaignId: id }),
    A.getTimeseries(db, ctx, 'spend', { campaignId: id }),
    A.getTasks(db, ctx.ws, { campaign_id: id }),
    E.getAudit(db, ctx.ws, 50, 'campaigns', id),
  ]);
  const subType = camp.channel === 'college_partners' && ctx.ws !== CAMPUSFEST ? 'chapters' : camp.channel === 'ambassadors' && ctx.ws !== CAMPUSFEST ? 'fellows'
    : camp.channel === 'offline_pr' ? 'locations' : camp.channel === 'startup_league' ? 'applications' : null;
  const subunits = subType ? await A.getSubunits(db, ctx, subType) : null;
  const flags = subType ? (await A.getFlags(db, ctx, all)).subunits.filter((s: any) => s.campaign_id === id) : [];
  return c.json({ campaign: camp, funnel, daily: { registrations: regs.series, spend: spend.series }, tasks, audit, subunits: subunits && { type: subType, rows: subunits, flags } });
});
app.get('/timeseries', async (c) => {
  const q = c.req.query();
  return c.json(await A.getTimeseries(await getDb(), await ctxFrom(c), q.metric || 'registrations', { campaignId: q.campaign_id || null, from: q.from, to: q.to, granularity: q.granularity as any, cumulative: q.cumulative === 'true' }));
});
app.get('/insights', async (c) => c.json(await A.getInsights(await getDb(), await ctxFrom(c))));
app.get('/bottlenecks', async (c) => c.json(await A.getBottlenecks(await getDb(), await ctxFrom(c))));
app.get('/flags', async (c) => c.json(await A.getFlags(await getDb(), await ctxFrom(c))));
app.get('/projection', async (c) => c.json(await A.getProjection(await getDb(), await ctxFrom(c))));
app.get('/data-quality', async (c) => c.json(await A.getDataQuality(await getDb(), await ctxFrom(c))));
app.get('/benchmarks', async (c) => c.json(await A.getBenchmarks(await getDb())));
app.get('/decisions', async (c) => {
  const db = await getDb(); const ctx = await ctxFrom(c);
  const camps = await A.getCampaignMetrics(db, ctx);
  const flags = await A.getFlags(db, ctx, camps);
  return c.json({ flags, rules: await A.getRules(db, ctx.ws), rice: await db.query(`select * from rice_bets where workspace_id = $1 order by rank`, [ctx.ws]),
    campaigns: camps.map((x: any) => ({ campaign_id: x.campaign_id, campaign_name: x.campaign_name, spend_inr: x.spend_inr, budget_inr: x.budget_inr,
      cost_per_attendee: x.cost_per_attendee ?? x.cost_per_projected_attendee_to_date, projected_attendees: x.projected_attendees })) });
});
app.post('/simulate', async (c) => {
  const b = await c.req.json();
  return c.json(await A.simulateReallocation(await getDb(), await ctxFrom(c), b.from_campaign, b.to_campaign, Number(b.amount_inr)));
});
app.post('/compare', async (c) => {
  const b = await c.req.json();
  return c.json(await A.comparePeriods(await getDb(), await ctxFrom(c), b.metric, b.period_a, b.period_b));
});

// ---- tasks ----
app.get('/tasks', async (c) => {
  const ctx = await ctxFrom(c); const q = c.req.query();
  return c.json(await A.getTasks(await getDb(), ctx.ws, { owner: q.owner, campaign_id: q.campaign_id, status: q.status, overdue_as_of: q.overdue === 'true' ? ctx.asOf : undefined }));
});
app.post('/tasks', async (c) => c.json(await E.insertRow(await getDb(), (await ctxFrom(c)).ws, 'tasks', await c.req.json())));
app.patch('/tasks/:id', async (c) => c.json(await E.updateRow(await getDb(), (await ctxFrom(c)).ws, 'tasks', c.req.param('id'), await c.req.json())));
app.delete('/tasks/:id', async (c) => c.json(await E.deleteRow(await getDb(), (await ctxFrom(c)).ws, 'tasks', c.req.param('id'))));

// ---- data editor ----
app.get('/data/:table', async (c) => {
  const q = c.req.query();
  return c.json(await E.listRows(await getDb(), (await ctxFrom(c)).ws, c.req.param('table'), { limit: Number(q.limit) || 50, offset: Number(q.offset) || 0, search: q.search }));
});
app.post('/data/:table', async (c) => c.json(await E.insertRow(await getDb(), (await ctxFrom(c)).ws, c.req.param('table'), await c.req.json())));
app.patch('/data/:table/:key', async (c) => c.json(await E.updateRow(await getDb(), (await ctxFrom(c)).ws, c.req.param('table'), c.req.param('key'), await c.req.json())));
app.delete('/data/:table/:key', async (c) => c.json(await E.deleteRow(await getDb(), (await ctxFrom(c)).ws, c.req.param('table'), c.req.param('key'))));
app.post('/data/:table/delete-where', async (c) => {
  const b = await c.req.json();
  return c.json(await E.deleteWhere(await getDb(), (await ctxFrom(c)).ws, c.req.param('table'), b.column, String(b.value), Number(b.limit) || 50));
});
app.post('/actions/add-registration', async (c) => c.json(await E.addRegistration(await getDb(), (await ctxFrom(c)).ws, await c.req.json())));
app.post('/actions/change-status', async (c) => c.json(await E.changeStatus(await getDb(), (await ctxFrom(c)).ws, await c.req.json())));
app.post('/actions/add-checkin', async (c) => c.json(await E.addCheckin(await getDb(), (await ctxFrom(c)).ws, await c.req.json())));
app.get('/audit', async (c) => c.json(await E.getAudit(await getDb(), (await ctxFrom(c)).ws, Number(c.req.query('limit')) || 100)));

app.post('/reset', async (c) => {
  const db = await getDb(); const ws = c.req.query('ws') || CAMPUSFEST;
  const b = await c.req.json().catch(() => ({}));
  if (ws === CAMPUSFEST) await importCampusFest(db, xlsxPath());
  else if (ws === ARAMBH) await generateArambh(db, { seed: Number(b.seed) || 2027, simulateEventDay: !!b.simulate_event_day });
  else throw new E.HttpError(400, 'Unknown workspace');
  A.bumpDataVersion();
  return c.json({ ok: true, workspace: ws });
});

// ---- AI analyst ----
app.post('/chat', async (c) => {
  const b = await c.req.json();
  if (!b.message?.trim()) throw new E.HttpError(400, 'message is required');
  return c.json(await chat(await getDb(), await ctxFrom(c), String(b.session_id || 'default'), String(b.message).slice(0, 2000)));
});
app.post('/chat/confirm', async (c) => {
  const b = await c.req.json(); const db = await getDb(); const ctx = await ctxFrom(c);
  const res: any = await confirmDraft(db, ctx.ws, String(b.draft_id), b.edits);
  if (res.saved && b.session_id) await noteConfirmation(db, String(b.session_id), `[I clicked Confirm on draft ${b.draft_id}. Saved: ${JSON.stringify(res.result).slice(0, 300)}]`);
  return c.json(res);
});
app.get('/chat/status', (c) => c.json({ has_key: !!process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || 'gemini-3-flash-preview' }));
