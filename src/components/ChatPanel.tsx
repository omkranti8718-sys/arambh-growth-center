// AI Growth Analyst chat. Answers come from tool calls on live data; writes need Confirm.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../state';
import { Button, inputCls } from './ui';

type Msg = { role: 'user' | 'assistant'; text: string; trace?: any[]; drafts?: any[]; stamp?: string };

const CHIPS = [
  'How are we doing against target?',
  'Which campaign is the biggest problem?',
  'Why?',
  'What should we do?',
  'Create a task for that',
  'Which billboard worked best?',
];

function load(key: string): any { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } }
function save(key: string, v: any) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ } }

export default function ChatPanel({ docked }: { docked?: boolean }) {
  const { ws, asOf, attribution, bump } = useApp();
  const key = `agc.chat.${ws}`;
  const [session, setSession] = useState<string>(() => load(`${key}.sid`) || crypto.randomUUID());
  const [msgs, setMsgs] = useState<Msg[]>(() => load(`${key}.msgs`) || []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [hasKey, setHasKey] = useState(true);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { setSession(load(`${key}.sid`) || crypto.randomUUID()); setMsgs(load(`${key}.msgs`) || []); }, [key]);
  useEffect(() => { save(`${key}.sid`, session); save(`${key}.msgs`, msgs.slice(-40)); end.current?.scrollIntoView({ block: 'end' }); }, [msgs, session, key]);
  useEffect(() => { fetch('/api/chat/status').then((r) => r.json()).then((j) => setHasKey(j.has_key)).catch(() => {}); }, []);

  const send = async (m: string) => {
    if (!m.trim() || busy) return;
    setText(''); setBusy(true);
    setMsgs((x) => [...x, { role: 'user', text: m }]);
    try {
      const r = await fetch(`/api/chat?ws=${ws}&as_of=${asOf}&attribution=${attribution}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session_id: session, message: m }) });
      const j = await r.json();
      setMsgs((x) => [...x, { role: 'assistant', text: j.reply ?? j.error, trace: j.trace, drafts: j.drafts, stamp: `${ws} · as of ${asOf} IST · ${attribution}` }]);
      if (j.trace?.some((t: any) => t.tool === 'create_task' && t.output?.saved)) bump();
    } catch (e: any) {
      setMsgs((x) => [...x, { role: 'assistant', text: `Request failed: ${e.message}` }]);
    }
    setBusy(false);
  };
  const reset = () => { setMsgs([]); setSession(crypto.randomUUID()); };

  return (
    <div className="flex flex-col w-full h-full min-h-0">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-line">
        <div>
          <div className="text-sm font-semibold">AI Growth Analyst</div>
          <div className="text-[11px] text-muted">Data as of {asOf} IST</div>
        </div>
        <button className="text-xs text-muted hover:text-ink" onClick={reset}>New chat</button>
      </div>
      {!hasKey && <KeyBox onSaved={() => setHasKey(true)} />}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
        {msgs.length === 0 && (
          <div className="text-sm text-muted">Ask about targets, campaigns, problems or what to do next. I only answer from this workspace's data.</div>
        )}
        {msgs.map((m, i) => m.role === 'user'
          ? <div key={i} className="flex justify-end"><div className="bg-accent text-white text-sm rounded-lg px-3 py-2 max-w-[85%]">{m.text}</div></div>
          : <Answer key={i} m={m} session={session} onSaved={bump} />)}
        {busy && <div className="text-sm text-muted">Checking the data…</div>}
        <div ref={end} />
      </div>
      <div className="border-t border-line p-3 space-y-2">
        <div className="flex flex-wrap gap-1">
          {CHIPS.map((c) => <button key={c} onClick={() => send(c)} disabled={busy} className="text-[11px] border border-line rounded-full px-2 py-0.5 text-muted hover:text-accent hover:border-accent">{c}</button>)}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <input className={`${inputCls} flex-1`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask a question" aria-label="Message" />
          <Button kind="primary" type="submit" disabled={busy}>Send</Button>
        </form>
      </div>
      {docked && null}
    </div>
  );
}

function KeyBox({ onSaved }: { onSaved: () => void }) {
  const [k, setK] = useState('');
  if (import.meta.env.VITE_STATIC !== '1') {
    return <div className="m-3 text-xs bg-slate-50 border border-line rounded p-2">No Gemini key yet. Add GEMINI_API_KEY to .env and restart the server.</div>;
  }
  return (
    <form className="m-3 text-xs bg-slate-50 border border-line rounded p-2 space-y-1.5" onSubmit={(e) => { e.preventDefault(); if (!k.trim()) return; try { localStorage.setItem('agc.gemini_key', k.trim()); } catch { /* ignore */ } onSaved(); }}>
      <div>The analyst needs a free Gemini API key (aistudio.google.com). It is saved only in this browser.</div>
      <div className="flex gap-2"><input className={`${inputCls} flex-1`} type="password" placeholder="Paste Gemini API key" value={k} onChange={(e) => setK(e.target.value)} aria-label="Gemini API key" /><Button small kind="primary" type="submit">Save</Button></div>
    </form>
  );
}

function Answer({ m, session, onSaved }: { m: Msg; session: string; onSaved: () => void }) {
  return (
    <div className="text-sm">
      <Markdown text={m.text} />
      {m.drafts?.map((d) => <DraftCard key={d.draft_id} d={d} session={session} onSaved={onSaved} />)}
      {m.trace && m.trace.length > 0 && (
        <details className="mt-2">
          <summary className="text-xs text-accent cursor-pointer">How I got this ({m.trace.length} tool calls)</summary>
          <div className="mt-1 space-y-1.5">
            {m.trace.map((t, i) => (
              <div key={i} className="text-[11px] bg-slate-50 border border-line rounded p-2">
                <div className="font-medium">{t.tool}({JSON.stringify(t.input)})</div>
                <pre className="whitespace-pre-wrap break-all text-muted max-h-40 overflow-y-auto">{JSON.stringify(t.output, null, 1).slice(0, 3000)}</pre>
              </div>
            ))}
          </div>
        </details>
      )}
      {m.stamp && <div className="text-[10px] text-muted mt-1">{m.stamp}</div>}
    </div>
  );
}

function DraftCard({ d, session, onSaved }: { d: any; session: string; onSaved: () => void }) {
  const { ws } = useApp();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState<any>(d.draft);
  const [state, setState] = useState<'open' | 'saved' | 'error'>('open');
  const [msg, setMsg] = useState('');
  const confirm = async () => {
    const r = await fetch(`/api/chat/confirm?ws=${ws}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draft_id: d.draft_id, edits: v, session_id: session }) });
    const j = await r.json();
    if (j.saved) { setState('saved'); setMsg(d.kind === 'create_task' ? `Task #${j.result.id} saved. See Tasks.` : `Campaign ${j.result.campaign_id} is now ${j.result.status}.`); onSaved(); }
    else { setState('error'); setMsg(j.error || 'Not saved'); }
  };
  const isTask = d.kind === 'create_task';
  return (
    <div className="mt-2 border border-accent/40 bg-accent-soft/40 rounded-md p-3">
      <div className="text-xs font-semibold text-accent mb-1">{isTask ? 'Task draft: needs your confirmation' : 'Status change draft: needs your confirmation'}</div>
      {edit ? (
        <div className="grid gap-1.5">
          {(isTask ? ['title', 'owner', 'due_date', 'priority', 'campaign_id'] : ['campaign_id', 'status', 'reason']).map((k) => (
            <label key={k} className="text-[11px] text-muted">{k}<input className={`${inputCls} w-full`} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
          ))}
        </div>
      ) : isTask ? (
        <div className="text-xs space-y-0.5"><div className="font-medium text-sm">{v.title}</div><div>Owner {v.owner} · due {v.due_date} · {v.priority ?? 'medium'} · {v.campaign_id ?? 'no campaign'}</div>{v.evidence && <div className="text-muted">Evidence: {v.evidence}</div>}</div>
      ) : (
        <div className="text-xs">Set {v.campaign_id} to <b>{v.status}</b>. {v.reason}</div>
      )}
      {state === 'open'
        ? <div className="flex gap-2 mt-2"><Button small kind="primary" onClick={confirm}>Confirm</Button><Button small onClick={() => setEdit(!edit)}>{edit ? 'Done editing' : 'Edit'}</Button></div>
        : <div className={`text-xs mt-2 ${state === 'saved' ? 'text-emerald-700' : 'text-rose-700'}`}>{msg}</div>}
    </div>
  );
}

// Minimal Markdown: headings, bold, lists, tables, paragraphs.
function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
    p.startsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : p.startsWith('`') ? <code key={i} className="text-xs bg-slate-100 px-1 rounded">{p.slice(1, -1)}</code> : p);
}
export function Markdown({ text }: { text: string }) {
  const lines = (text || '').split('\n');
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.trim().startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        if (!/^\s*\|?\s*:?-{2,}/.test(lines[i].replace(/\|/g, '|'))) rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
        i++;
      }
      i--;
      const [head, ...body] = rows.filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
      out.push(
        <div key={i} className="overflow-x-auto my-2"><table className="text-xs w-full border border-line">
          <thead><tr className="bg-slate-50">{head?.map((c, j) => <th key={j} className="text-left px-2 py-1 font-medium">{inline(c)}</th>)}</tr></thead>
          <tbody>{body.map((r, k) => <tr key={k} className="border-t border-line">{r.map((c, j) => <td key={j} className="px-2 py-1 num">{inline(c)}</td>)}</tr>)}</tbody>
        </table></div>);
    } else if (/^#{1,4}\s/.test(l)) out.push(<div key={i} className="font-semibold mt-2">{inline(l.replace(/^#+\s/, ''))}</div>);
    else if (/^\s*([-*]|\d+\.)\s/.test(l)) out.push(<div key={i} className="pl-3 relative"><span className="absolute left-0">•</span>{inline(l.replace(/^\s*([-*]|\d+\.)\s/, ''))}</div>);
    else if (l.trim()) out.push(<p key={i} className="my-1">{inline(l)}</p>);
  }
  return <div>{out}</div>;
}
