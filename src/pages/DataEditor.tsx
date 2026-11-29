import { useState } from 'react';
import { useApi, useApp, useMutate } from '../state';
import { Button, Card, ErrorBox, Field, Loading, PageHeader, fmt, inputCls } from '../components/ui';
import { diff } from './CampaignDetail';

const TABLES = [
  ['campaigns', 'Campaigns'], ['targets', 'Targets'], ['daily_marketing', 'Daily marketing'], ['registrations', 'Registrations'],
  ['registration_history', 'Registration status history'], ['checkins', 'Check-ins'], ['people', 'People'], ['interactions', 'Interactions'],
  ['chapters', 'Chapters'], ['fellows', 'Fellows'], ['locations', 'Locations'], ['startup_applications', 'Startup applications'],
] as const;

export default function DataEditor() {
  const [table, setTable] = useState('daily_marketing');
  const [tab, setTab] = useState<'table' | 'actions' | 'audit'>('table');
  const { workspace } = useApp();
  return (
    <div className="space-y-4">
      <PageHeader title="Data editor">
        <ResetButton />
      </PageHeader>
      <p className="text-sm text-muted">Every change saves to the database, recomputes the analytics and the analyst's answers right away, and is written to the audit log with before and after values. {workspace?.kind === 'provided' ? 'Use "Reset to original data" to reload the provided xlsx.' : 'Use "Regenerate" to rebuild the simulated data from its seed.'}</p>
      <div className="flex gap-1 border-b border-line">
        {([['table', 'Edit tables'], ['actions', 'Quick actions'], ['audit', 'Audit log']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-2 text-sm -mb-px border-b-2 ${tab === k ? 'border-accent text-accent font-medium' : 'border-transparent text-muted'}`}>{l}</button>
        ))}
      </div>
      {tab === 'table' && <>
        <div className="flex flex-wrap gap-1">
          {TABLES.map(([k, l]) => <button key={k} onClick={() => setTable(k)} className={`text-xs px-2.5 py-1 rounded-md border ${table === k ? 'bg-accent text-white border-accent' : 'bg-white border-line text-muted hover:text-ink'}`}>{l}</button>)}
        </div>
        <TableEditor key={table} table={table} />
      </>}
      {tab === 'actions' && <QuickActions />}
      {tab === 'audit' && <Audit />}
    </div>
  );
}

function ResetButton() {
  const { ws, workspace, bump } = useApp();
  const [busy, setBusy] = useState(false);
  const [eventDay, setEventDay] = useState(false);
  const reset = async () => {
    const what = workspace?.kind === 'provided' ? 'Reload the original Attendee_Dataset.xlsx? All edits and tasks in this workspace are replaced.' : 'Regenerate the simulated Arambh data from seed 2027? All edits and tasks in this workspace are replaced.';
    if (!confirm(what)) return;
    setBusy(true);
    await fetch(`/api/reset?ws=${ws}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ simulate_event_day: eventDay }) });
    setBusy(false); bump();
  };
  return (
    <div className="flex items-center gap-3">
      {workspace?.kind === 'simulated' && <label className="text-xs text-muted flex items-center gap-1"><input type="checkbox" checked={eventDay} onChange={(e) => setEventDay(e.target.checked)} />Simulate through event day (adds check-ins)</label>}
      <Button kind="danger" onClick={reset} disabled={busy}>{busy ? 'Working…' : workspace?.kind === 'provided' ? 'Reset to original data' : 'Regenerate'}</Button>
    </div>
  );
}

function TableEditor({ table }: { table: string }) {
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const { data, error } = useApi<any>(`data/${table}`, { search, offset: String(offset), limit: '50' });
  const mutate = useMutate();
  const [edits, setEdits] = useState<Record<string, Record<string, any>>>({});
  const [adding, setAdding] = useState<Record<string, any> | null>(null);
  const [msg, setMsg] = useState('');
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const key = data.key;
  const editable = (c: string) => !['row_id', 'id', key, 'created_at', 'updated_at'].includes(c);
  const save = async (row: any) => {
    try { await mutate('PATCH', `data/${table}/${row[key]}`, edits[row[key]]); setEdits({ ...edits, [row[key]]: undefined as any }); setMsg(`Saved ${table} ${row[key]}. Analytics updated.`); }
    catch (e: any) { setMsg(e.message); }
  };
  const del = async (row: any) => {
    if (!confirm(`Delete this ${table} row (${row[key]})? It is kept in the audit log; use Reset to restore original data.`)) return;
    try { await mutate('DELETE', `data/${table}/${row[key]}`); setMsg(`Deleted ${row[key]}.`); } catch (e: any) { setMsg(e.message); }
  };
  const add = async () => {
    try { await mutate('POST', `data/${table}`, adding); setAdding(null); setMsg('Row added. Analytics updated.'); } catch (e: any) { setMsg(e.message); }
  };
  const show = (v: any) => (v == null ? '' : typeof v === 'boolean' ? String(v) : String(v));
  return (
    <Card title={`${table} · ${fmt.int(data.total)} rows`} actions={<>
      <input className={inputCls} placeholder="Search" value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} />
      <Button small onClick={() => setAdding({})}>Add row</Button>
    </>}>
      {msg && <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1 mb-2">{msg}</div>}
      {adding && (
        <div className="border border-line rounded-md p-3 mb-3 bg-slate-50">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {data.columns.filter((c: string) => c !== 'row_id' && c !== 'id').map((c: string) => (
              <Field key={c} label={c}><input className={inputCls} value={adding[c] ?? ''} onChange={(e) => setAdding({ ...adding, [c]: e.target.value })} /></Field>
            ))}
          </div>
          <p className="text-xs text-muted mt-2">Timestamps need an offset, for example 2025-04-12T10:00:00+05:30. Dates are YYYY-MM-DD.</p>
          <div className="flex gap-2 mt-2"><Button kind="primary" small onClick={add}>Insert</Button><Button small onClick={() => setAdding(null)}>Cancel</Button></div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="text-xs w-full">
          <thead><tr className="text-muted border-b border-line">{data.columns.map((c: string) => <th key={c} className="text-left font-medium px-1.5 py-1.5 whitespace-nowrap">{c}</th>)}<th /></tr></thead>
          <tbody>
            {data.rows.map((r: any) => {
              const e = edits[r[key]] ?? {};
              return (
                <tr key={r[key]} className="border-b border-line/60">
                  {data.columns.map((c: string) => (
                    <td key={c} className="px-1 py-0.5">
                      {editable(c) ? (
                        <input className={`w-full min-w-[110px] px-1 py-0.5 rounded border ${c in e ? 'border-accent bg-accent-soft' : 'border-transparent hover:border-line'} num`}
                          value={c in e ? e[c] : show(r[c])} onChange={(ev) => setEdits({ ...edits, [r[key]]: { ...e, [c]: ev.target.value } })} />
                      ) : <span className="px-1 text-muted num">{show(r[c])}</span>}
                    </td>
                  ))}
                  <td className="px-1 whitespace-nowrap">
                    {Object.keys(e).length > 0 && <Button small kind="primary" onClick={() => save(r)}>Save</Button>}
                    <button className="text-rose-700 ml-1" onClick={() => del(r)} aria-label="Delete row">Delete</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2 mt-2 text-xs text-muted">
        <Button small disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous</Button>
        <span>{offset + 1} to {Math.min(offset + 50, data.total)} of {fmt.int(data.total)}</span>
        <Button small disabled={offset + 50 >= data.total} onClick={() => setOffset(offset + 50)}>Next</Button>
      </div>
    </Card>
  );
}

function QuickActions() {
  const mutate = useMutate();
  const { data: camps } = useApi<any[]>('campaigns');
  const [msg, setMsg] = useState('');
  const [reg, setReg] = useState({ campaign_id: '', person_name: '', status: 'confirmed', registered_at: '' });
  const [st, setSt] = useState({ registration_id: '', status: 'cancelled', effective_at: '' });
  const [ci, setCi] = useState({ person_id: '', occurred_at: '', result: 'admitted', verification: 'verified', source: 'manual' });
  const [bulk, setBulk] = useState({ table: 'checkins', column: 'campaign_id', value: '', limit: 50 });
  const run = async (fn: () => Promise<any>, ok: (r: any) => string) => { try { const r = await fn(); setMsg(ok(r)); } catch (e: any) { setMsg(`Error: ${e.message}`); } };
  return (
    <div className="space-y-4">
      {msg && <div className="text-sm bg-emerald-50 border border-emerald-200 text-emerald-900 rounded px-3 py-2">{msg}</div>}
      <div className="grid xl:grid-cols-2 gap-4">
        <Card title="Add a registration">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Campaign"><select className={inputCls} value={reg.campaign_id} onChange={(e) => setReg({ ...reg, campaign_id: e.target.value })}><option value="">Choose</option>{camps?.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_id} {c.campaign_name}</option>)}</select></Field>
            <Field label="Person name (new external person)"><input className={inputCls} value={reg.person_name} onChange={(e) => setReg({ ...reg, person_name: e.target.value })} /></Field>
            <Field label="Status"><select className={inputCls} value={reg.status} onChange={(e) => setReg({ ...reg, status: e.target.value })}>{['confirmed', 'interested', 'waitlisted', 'cancelled'].map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Registered at (blank = now)"><input className={inputCls} placeholder="2025-04-01T10:00:00+05:30" value={reg.registered_at} onChange={(e) => setReg({ ...reg, registered_at: e.target.value })} /></Field>
          </div>
          <div className="mt-2"><Button kind="primary" small disabled={!reg.campaign_id} onClick={() => run(() => mutate('POST', 'actions/add-registration', reg), (r) => `Added registration ${r.registration.registration_id} for ${r.registration.person_id}. Note: a record dated after the snapshot only shows when the snapshot date is moved forward.`)}>Add registration</Button></div>
        </Card>
        <Card title="Change a registration status">
          <div className="grid grid-cols-3 gap-2">
            <Field label="Registration ID"><input className={inputCls} placeholder="R0001" value={st.registration_id} onChange={(e) => setSt({ ...st, registration_id: e.target.value })} /></Field>
            <Field label="New status"><select className={inputCls} value={st.status} onChange={(e) => setSt({ ...st, status: e.target.value })}>{['confirmed', 'interested', 'waitlisted', 'cancelled'].map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Effective at (blank = now)"><input className={inputCls} value={st.effective_at} onChange={(e) => setSt({ ...st, effective_at: e.target.value })} /></Field>
          </div>
          <div className="mt-2"><Button kind="primary" small disabled={!st.registration_id} onClick={() => run(() => mutate('POST', 'actions/change-status', st), (r) => `New status version ${r.history_id}: ${r.status}.`)}>Add status version</Button></div>
        </Card>
        <Card title="Add a check-in">
          <div className="grid grid-cols-3 gap-2">
            <Field label="Person ID"><input className={inputCls} placeholder="E0001" value={ci.person_id} onChange={(e) => setCi({ ...ci, person_id: e.target.value })} /></Field>
            <Field label="Occurred at (blank = now)"><input className={inputCls} placeholder="2025-04-12T11:00:00+05:30" value={ci.occurred_at} onChange={(e) => setCi({ ...ci, occurred_at: e.target.value })} /></Field>
            <Field label="Result"><select className={inputCls} value={ci.result} onChange={(e) => setCi({ ...ci, result: e.target.value })}>{['admitted', 'denied', 'pending'].map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Verification"><select className={inputCls} value={ci.verification} onChange={(e) => setCi({ ...ci, verification: e.target.value })}>{['verified', 'unverified'].map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Source"><select className={inputCls} value={ci.source} onChange={(e) => setCi({ ...ci, source: e.target.value })}>{['manual', 'scanner'].map((s) => <option key={s}>{s}</option>)}</select></Field>
          </div>
          <div className="mt-2"><Button kind="primary" small disabled={!ci.person_id} onClick={() => run(() => mutate('POST', 'actions/add-checkin', ci), (r) => `Added check-in ${r.event_id}.`)}>Add check-in</Button></div>
        </Card>
        <Card title="Bulk delete rows (for testing)">
          <div className="grid grid-cols-4 gap-2">
            <Field label="Table"><select className={inputCls} value={bulk.table} onChange={(e) => setBulk({ ...bulk, table: e.target.value })}>{['checkins', 'registrations', 'registration_history', 'daily_marketing', 'interactions'].map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Where column"><input className={inputCls} value={bulk.column} onChange={(e) => setBulk({ ...bulk, column: e.target.value })} /></Field>
            <Field label="Equals"><input className={inputCls} placeholder="C02" value={bulk.value} onChange={(e) => setBulk({ ...bulk, value: e.target.value })} /></Field>
            <Field label="Max rows"><input className={inputCls} type="number" value={bulk.limit} onChange={(e) => setBulk({ ...bulk, limit: Number(e.target.value) })} /></Field>
          </div>
          <div className="mt-2"><Button kind="danger" small disabled={!bulk.value} onClick={() => confirm(`Delete up to ${bulk.limit} ${bulk.table} rows where ${bulk.column} = ${bulk.value}?`) && run(() => mutate('POST', `data/${bulk.table}/delete-where`, bulk), (r) => `Deleted ${r.deleted} rows. All analytics now use the changed data.`)}>Delete rows</Button></div>
        </Card>
      </div>
    </div>
  );
}

function Audit() {
  const { data } = useApi<any[]>('audit', { limit: '200' });
  if (!data) return <Loading what="audit log" />;
  return (
    <Card title={`Audit log (latest ${data.length})`}>
      <div className="overflow-x-auto"><table className="text-xs w-full">
        <thead><tr className="text-muted border-b border-line"><th className="text-left p-1.5">When</th><th className="text-left p-1.5">Who</th><th className="text-left p-1.5">Action</th><th className="text-left p-1.5">Table</th><th className="text-left p-1.5">Row</th><th className="text-left p-1.5">Change</th></tr></thead>
        <tbody>{data.map((a) => (
          <tr key={a.id} className="border-b border-line/60 align-top">
            <td className="p-1.5 whitespace-nowrap">{new Date(a.at).toLocaleString('en-IN')}</td><td className="p-1.5">{a.actor}</td><td className="p-1.5">{a.action}</td>
            <td className="p-1.5">{a.table_name}</td><td className="p-1.5">{a.row_key}</td>
            <td className="p-1.5 max-w-[520px]">{a.action === 'update' ? diff(a.before, a.after) : a.action === 'insert' ? <span className="text-muted">{JSON.stringify(a.after).slice(0, 160)}</span> : a.action === 'delete' ? <span className="text-muted">{JSON.stringify(a.before).slice(0, 160)}</span> : JSON.stringify(a.after)}</td>
          </tr>))}
        </tbody>
      </table></div>
    </Card>
  );
}
