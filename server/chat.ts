// AI Growth Analyst. The LLM plans and writes; every number comes from a tool that
// runs SQL or code (server/analytics.ts). Writes need explicit user confirmation.
import type { Db } from './db.js';
import * as A from './analytics.js';
import { insertRow, updateRow } from './editor.js';
import { runtime } from './runtime.js';

// ---------- provider (swappable) ----------
type Part = { text?: string; functionCall?: { name: string; args: any }; functionResponse?: { name: string; response: any } };
type Content = { role: 'user' | 'model'; parts: Part[] };
interface Provider { generate(system: string, contents: Content[], tools: any[]): Promise<Part[]> }

function gemini(): Provider {
  const key = runtime().env('GEMINI_API_KEY');
  // Try the configured model first; fall back when a model is busy or unavailable.
  const models = [...new Set([runtime().env('GEMINI_MODEL') || 'gemini-3-flash-preview', 'gemini-flash-latest', 'gemini-2.5-flash-lite'])];
  return {
    async generate(system, contents, tools) {
      if (!key) throw new Error('NO_KEY');
      let last = '';
      for (let attempt = 0; attempt < models.length * 2; attempt++) {
        const model = models[attempt % models.length];
        if (runtime().env('CHAT_DEBUG')) console.log('gemini call', model, 'attempt', attempt);
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
            signal: AbortSignal.timeout(40000),
            body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, tools: [{ functionDeclarations: tools }],
              generationConfig: { temperature: 0.2 } }),
          });
          const j: any = await r.json().catch(() => ({}));
          if (r.ok) return j.candidates?.[0]?.content?.parts ?? [{ text: 'No answer returned.' }];
          last = j.error?.message || `Gemini error ${r.status}`;
          if (r.status === 400 || r.status === 401 || r.status === 403) throw new Error(last);
        } catch (e: any) {
          if (/API key|PERMISSION|INVALID_ARGUMENT/i.test(e.message)) throw e;
          last = e.message;
        }
        await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
      }
      throw new Error(last || 'All models failed');
    },
  };
}

// ---------- tools ----------
const S = (props: Record<string, any>, required: string[] = []) => ({ type: 'object', properties: props, required });
const str = (d: string) => ({ type: 'string', description: d });
const num = (d: string) => ({ type: 'number', description: d });
const DATE = 'YYYY-MM-DD, end of that day IST. Omit to use the active snapshot.';

export const TOOLS = [
  { name: 'get_context', description: 'Active workspace, snapshot date, event date, days to event, attribution model, target version. Call first.', parameters: S({}) },
  { name: 'get_funnel', description: 'Funnel counts and conversion rates (overall or one campaign).', parameters: S({ as_of: str(DATE), campaign_id: str('e.g. C02 or A07') }) },
  { name: 'get_campaign_metrics', description: 'Full KPI table per campaign: spend, budget, people, regs, confirmed, attendees, show rate, cost per reg / attendee, projected attendees, flag.', parameters: S({ as_of: str(DATE), campaign_ids: { type: 'array', items: { type: 'string' } }, attribution: str('registration or first_touch') }) },
  { name: 'get_targets', description: 'Target version in force (and all versions).', parameters: S({ as_of: str(DATE) }) },
  { name: 'get_pacing', description: 'Actual vs target and pacing index for identified, registered, attendees, spend.', parameters: S({ as_of: str(DATE) }) },
  { name: 'get_timeseries', description: 'Daily or weekly trend of a metric.', parameters: S({ metric: str('identified, registrations, attendees, spend, sessions, impressions, clicks, registration_start_events, opted_out'), campaign_id: str(''), from: str('YYYY-MM-DD'), to: str('YYYY-MM-DD'), granularity: str('day or week'), cumulative: { type: 'boolean' } }, ['metric']) },
  { name: 'compare_periods', description: 'Compare a metric between two date ranges and find which campaign drove the change.', parameters: S({ metric: str('registrations, identified, attendees, spend, sessions, opted_out'), a_from: str(''), a_to: str(''), b_from: str(''), b_to: str('') }, ['metric', 'a_from', 'a_to', 'b_from', 'b_to']) },
  { name: 'get_bottlenecks', description: 'Biggest drop-off step overall and per campaign.', parameters: S({ as_of: str(DATE) }) },
  { name: 'get_insights', description: 'Auto-generated insights computed by code (bottlenecks, pace, budget, opt-outs, flags).', parameters: S({}) },
  { name: 'get_flags', description: 'Threshold engine output: scale / change / stop per campaign with rules and evidence, plus sub-unit flags.', parameters: S({}) },
  { name: 'get_projection', description: 'Projected attendees on event day with method, range and per-campaign detail.', parameters: S({}) },
  { name: 'simulate_reallocation', description: 'Projected effect of moving budget between two campaigns (linear assumption).', parameters: S({ from_campaign: str(''), to_campaign: str(''), amount_inr: num('') }, ['from_campaign', 'to_campaign', 'amount_inr']) },
  { name: 'get_tasks', description: 'Tasks filtered by owner, campaign, status or overdue.', parameters: S({ owner: str(''), campaign_id: str(''), status: str('todo, in_progress, done, blocked'), overdue: { type: 'boolean' } }) },
  { name: 'get_subunits', description: 'Chapters, fellows, locations or startup applications with live counts.', parameters: S({ type: str('chapters, fellows, locations, applications') }, ['type']) },
  { name: 'get_data_quality', description: 'Duplicates, denied / pending check-ins, vendor credits, people by type.', parameters: S({ as_of: str(DATE) }) },
  { name: 'run_readonly_sql', description: 'Read-only SELECT for questions no other tool covers. Tables: campaigns, daily_marketing, people, interactions, registrations, registration_history, checkins, targets, tasks, chapters, fellows, locations, startup_applications. Always filter workspace_id. Remember dedupe and snapshot rules; prefer the fn_* functions: fn_regs(ws, date), fn_attendees(ws, date), fn_daily(ws, date), fn_people(ws, date), fn_interactions(ws, date). Max 200 rows.', parameters: S({ query: str('one SELECT statement') }, ['query']) },
  { name: 'calculate', description: 'Evaluate arithmetic exactly, e.g. "93000/340". Use for every calculation.', parameters: S({ expression: str('') }, ['expression']) },
  { name: 'propose_task', description: 'Draft a task. Does NOT save. The user sees a confirmation card.', parameters: S({ title: str(''), description: str(''), campaign_id: str(''), owner: str(''), due_date: str('YYYY-MM-DD'), priority: str('low, medium, high'), evidence: str('numbers and tool names behind it') }, ['title', 'owner', 'due_date']) },
  { name: 'propose_campaign_status', description: 'Draft a campaign status change (planned, active, paused, stopped, done). Does NOT save.', parameters: S({ campaign_id: str(''), status: str(''), reason: str('') }, ['campaign_id', 'status']) },
  { name: 'create_task', description: 'Save a drafted task or status change. Only after the user explicitly said yes / confirm to that draft.', parameters: S({ draft_id: str('') }, ['draft_id']) },
];

const cap = (x: unknown, n = 9000) => { const s = JSON.stringify(x); return s.length > n ? s.slice(0, n) + '... [truncated]' : s; };

function safeCalc(expr: string) {
  if (!/^[\d\s+\-*/().,%eE]+$/.test(expr)) throw new Error('Only numbers and + - * / ( ) % are allowed');
  // eslint-disable-next-line no-new-func
  const v = Function(`"use strict"; return (${expr.replace(/,/g, '')});`)();
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('Not a finite number');
  return Math.round(v * 1e6) / 1e6;
}

async function readonlySql(db: Db, q: string) {
  const s = q.trim().replace(/;+\s*$/, '');
  if (!/^(select|with)\b/i.test(s) || s.includes(';')) throw new Error('Only one SELECT statement is allowed');
  if (/\b(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|call|do|set|vacuum|analyze|lock|pg_sleep|audit_log|chat_)\w*/i.test(s)) throw new Error('Statement uses a blocked keyword or table');
  const rows = await db.readonlyQuery(`select * from (${s}) _q limit 200`);
  return { rows, row_count: rows.length };
}

const YES = /^\s*(yes|y|haan|ha|han|confirm|confirmed|ok|okay|sure|go ahead|do it|create it|save it|please do)\b/i;

export async function runTool(db: Db, ctx: A.Ctx, name: string, a: any, lastUser: string) {
  const c = (asOf?: string, attribution?: string): A.Ctx => ({ ...ctx, asOf: asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : ctx.asOf, attribution: attribution === 'first_touch' ? 'first_touch' : attribution === 'registration' ? 'registration' : ctx.attribution });
  switch (name) {
    case 'get_context': return A.getContext(db, ctx);
    case 'get_funnel': { const f: any = await A.getFunnel(db, c(a.as_of), a.campaign_id || null); return { ...f, steps: undefined, stages: f.steps.map((s: any) => [s.label, s.value, s.conversion_from_previous]) }; }
    case 'get_campaign_metrics': {
      const rows = await A.getCampaignMetrics(db, c(a.as_of, a.attribution));
      return rows.filter((r: any) => !a.campaign_ids?.length || a.campaign_ids.includes(r.campaign_id)).map((r: any) => ({
        campaign_id: r.campaign_id, name: r.campaign_name, channel: r.channel, owner: r.owner_name, status: r.status, spend_inr: r.spend_inr, budget_inr: r.budget_inr,
        budget_used: r.budget_used, people: r.people, regs: r.regs, confirmed: r.confirmed, cancelled: r.cancelled, waitlisted: r.waitlisted, interested: r.interested,
        attendees: r.attendees, people_to_reg: r.people_to_reg, reg_to_confirmed: r.reg_to_confirmed, show_rate: r.show_rate, cost_per_reg: r.cost_per_reg,
        cost_per_attendee: r.cost_per_attendee, cost_per_projected_attendee_to_date: r.cost_per_projected_attendee_to_date, projected_attendees: r.projected_attendees,
        opted_out: r.opted_out, opt_out_rate: r.opt_out_rate, email_sent: r.email_sent, email_opened: r.email_opened, active_days: r.active_days,
        thin_evidence: r.thin_evidence, flag: r.flag?.flag }));
    }
    case 'get_targets': return A.getTargets(db, c(a.as_of));
    case 'get_pacing': return A.getPacing(db, c(a.as_of));
    case 'get_timeseries': return A.getTimeseries(db, ctx, a.metric, { campaignId: a.campaign_id || null, from: a.from, to: a.to, granularity: a.granularity === 'week' ? 'week' : 'day', cumulative: !!a.cumulative });
    case 'compare_periods': return A.comparePeriods(db, ctx, a.metric, { from: a.a_from, to: a.a_to }, { from: a.b_from, to: a.b_to });
    case 'get_bottlenecks': return A.getBottlenecks(db, c(a.as_of));
    case 'get_insights': return (await A.getInsights(db, ctx)).map((i: any) => ({ kind: i.kind, severity: i.severity, campaign_id: i.campaign_id, text: i.text, numbers: i.numbers }));
    case 'get_flags': { const f = await A.getFlags(db, ctx); const counts: any = {}; for (const s of f.subunits) { const k = `${s.type}:${s.flag}`; counts[k] = (counts[k] ?? 0) + 1; }
      return { campaigns: Object.values(f.byCampaign), subunit_flag_counts: counts, stop_subunits: f.subunits.filter((s: any) => s.flag === 'stop'), benchmark: f.benchmark, note: f.note }; }
    case 'get_projection': return A.getProjection(db, ctx);
    case 'simulate_reallocation': return A.simulateReallocation(db, ctx, a.from_campaign, a.to_campaign, Number(a.amount_inr));
    case 'get_tasks': return A.getTasks(db, ctx.ws, { owner: a.owner, campaign_id: a.campaign_id, status: a.status, overdue_as_of: a.overdue ? ctx.asOf : undefined });
    case 'get_subunits': return A.getSubunits(db, ctx, a.type);
    case 'get_data_quality': return A.getDataQuality(db, c(a.as_of));
    case 'run_readonly_sql': return readonlySql(db, String(a.query));
    case 'calculate': return { expression: a.expression, result: safeCalc(String(a.expression)) };
    case 'propose_task':
    case 'propose_campaign_status': {
      const id = `D${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 99)}`;
      const kind = name === 'propose_task' ? 'create_task' : 'update_campaign_status';
      await db.query(`insert into task_drafts (id, workspace_id, kind, payload) values ($1,$2,$3,$4)`, [id, ctx.ws, kind, JSON.stringify(a)]);
      return { draft_id: id, kind, draft: a, saved: false, note: 'Shown to the user as a confirmation card. Not saved until they confirm.' };
    }
    case 'create_task': {
      if (!YES.test(lastUser)) return { error: 'Not saved: the user has not confirmed. Ask them to click Confirm or reply yes.' };
      return confirmDraft(db, ctx.ws, String(a.draft_id));
    }
  }
  return { error: `Unknown tool ${name}` };
}

export async function confirmDraft(db: Db, ws: string, draftId: string, edits?: any) {
  const [d] = await db.query(`select * from task_drafts where id = $1 and workspace_id = $2`, [draftId, ws]);
  if (!d) return { error: 'Draft not found' };
  if (d.used) return { error: 'This draft was already saved' };
  const p = { ...d.payload, ...(edits ?? {}) };
  let result: any;
  if (d.kind === 'create_task') {
    result = await insertRow(db, ws, 'tasks', { title: p.title, description: p.description, campaign_id: p.campaign_id || null, owner_name: p.owner,
      due_date: p.due_date || null, priority: ['low', 'medium', 'high'].includes(p.priority) ? p.priority : 'medium', status: 'todo', source: 'ai',
      linked_insight: p.description, evidence: p.evidence }, 'ai');
  } else {
    result = await updateRow(db, ws, 'campaigns', p.campaign_id, { status: p.status, notes: p.reason }, 'ai');
  }
  await db.query(`update task_drafts set used = true where id = $1`, [draftId]);
  return { saved: true, kind: d.kind, result };
}

// ---------- system prompt ----------
function system(ctx: A.Ctx, today: string) {
  return `You are the AI Growth Analyst inside Arambh Growth Center, the growth team's command center for attendee growth.
Active workspace: ${ctx.ws}. Snapshot: end of day ${ctx.asOf} IST. Attribution: ${ctx.attribution}. Real-world date: ${today}.
Rules:
- Never invent numbers and never do arithmetic in your head. Every number must come from a tool result or the calculate tool.
- Start a conversation by calling get_context. Prefer the specific tools; use run_readonly_sql only when nothing else fits.
- Answer format (Markdown, short): 1-2 sentence direct answer first. Then a small table of the numbers used. Then "**Why**" (diagnosis). Then "**Recommended next step**". End with one line: "Workspace, snapshot date, attribution; tools used".
- Label statements as Evidence (from a tool, name it) or Assumption (A). Never mix them.
- If the data cannot answer (billboards, Instagram reel ROI, revenue, sponsorship, which college / IIT Bombay attendees, weather, who will win), say "The data can't answer this because ..." then say what is missing and any proxy available.
- If n < 30 or a campaign has fewer than 7 active days, say the evidence is thin.
- Never present summed reach, impressions or email opens as unique people or extra attendance.
- Walk-ins attend without a registration and are unattributed. Show rate = registered attendees / registered people.
- If the question is ambiguous, ask one short question or state the assumption you made.
- To create a task or change a campaign status: call propose_task / propose_campaign_status (pick a sensible owner from the campaign owner and a due date). Then tell the user to click Confirm on the card. Only call create_task after the user replies yes. Never claim something is saved unless create_task returned saved: true.
- Reply in the user's language (English or Hinglish). Use simple words.`;
}

// ---------- chat loop ----------
export async function chat(db: Db, ctx: A.Ctx, sessionId: string, message: string) {
  await db.query(`insert into chat_sessions (id, workspace_id) values ($1,$2) on conflict (id) do nothing`, [sessionId, ctx.ws]);
  const past = await db.query(`select content from chat_messages where session_id = $1 order by id desc limit 40`, [sessionId]);
  const history: Content[] = past.reverse().map((r: any) => r.content);
  // Gemini needs history to start with a user text turn.
  while (history.length && !(history[0].role === 'user' && history[0].parts.some((p) => p.text))) history.shift();
  const userTurn: Content = { role: 'user', parts: [{ text: `[workspace ${ctx.ws}, snapshot ${ctx.asOf}, attribution ${ctx.attribution}] ${message}` }] };
  const contents: Content[] = [...history, userTurn];
  const newTurns: Content[] = [userTurn];
  const trace: any[] = [];
  const drafts: any[] = [];
  const provider = gemini();
  const sys = system(ctx, new Date().toISOString().slice(0, 10));
  let reply = '';
  try {
    for (let step = 0; step < 10; step++) {
      const parts = await provider.generate(sys, contents, TOOLS);
      const modelTurn: Content = { role: 'model', parts };
      contents.push(modelTurn); newTurns.push(modelTurn);
      const calls = parts.filter((p) => p.functionCall);
      if (!calls.length) { reply = parts.map((p) => p.text ?? '').join('').trim(); break; }
      const responses: Part[] = [];
      for (const p of calls) {
        const { name, args } = p.functionCall!;
        let out: any;
        try { out = await runTool(db, ctx, name, args ?? {}, message); } catch (e: any) { out = { error: e.message }; }
        trace.push({ tool: name, input: args ?? {}, output: out });
        if (out?.draft_id) drafts.push(out);
        const json = JSON.stringify(out ?? null);
        responses.push({ functionResponse: { name, response: { result: json.length > 9000 ? { truncated_json: json.slice(0, 9000) } : out } } });
      }
      const toolTurn: Content = { role: 'user', parts: responses };
      contents.push(toolTurn); newTurns.push(toolTurn);
    }
    if (!reply) reply = 'I could not finish this within the step limit. Please ask a narrower question.';
  } catch (e: any) {
    if (e.message === 'NO_KEY') return { reply: 'The analyst needs a Gemini API key. Add GEMINI_API_KEY to the .env file (free from Google AI Studio) and restart the server.', trace, drafts, error: 'no_key' };
    return { reply: `The model call failed: ${e.message}`, trace, drafts, error: 'model' };
  }
  // Save the turns (tool outputs trimmed) so follow-up questions keep their context.
  for (const t of newTurns) {
    const slim = { ...t, parts: t.parts.map((p) => (p.functionResponse ? { functionResponse: { name: p.functionResponse.name, response: { result: cap(p.functionResponse.response, 2500) } } } : p)) };
    await db.query(`insert into chat_messages (session_id, role, content) values ($1,$2,$3)`, [sessionId, t.role, JSON.stringify(slim)]);
  }
  return { reply, trace, drafts, context: { ws: ctx.ws, as_of: ctx.asOf, attribution: ctx.attribution } };
}

/** Tell the model about a confirmation made from the UI, so follow-ups know it happened. */
export async function noteConfirmation(db: Db, sessionId: string, text: string) {
  await db.query(`insert into chat_sessions (id) values ($1) on conflict (id) do nothing`, [sessionId]);
  await db.query(`insert into chat_messages (session_id, role, content) values ($1,'user',$2)`, [sessionId, JSON.stringify({ role: 'user', parts: [{ text }] })]);
  await db.query(`insert into chat_messages (session_id, role, content) values ($1,'model',$2)`, [sessionId, JSON.stringify({ role: 'model', parts: [{ text: 'Noted.' }] })]);
}
