// Global controls (workspace, snapshot date, attribution) and a data version
// that goes up after every write, so every page refetches.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type Attribution = 'registration' | 'first_touch';
export interface Workspace { id: string; name: string; kind: string; simulated: boolean; default_as_of: string; history_start: string; history_end: string; event_starts_at: string }

interface AppState {
  workspaces: Workspace[];
  ws: string; setWs: (ws: string) => void;
  asOf: string; setAsOf: (d: string) => void;
  attribution: Attribution; setAttribution: (a: Attribution) => void;
  version: number; bump: () => void;
  workspace: Workspace | undefined;
  chatOpen: boolean; setChatOpen: (b: boolean) => void;
}

const Ctx = createContext<AppState | null>(null);

function stored(key: string, fallback: string) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function store(key: string, v: string) { try { localStorage.setItem(key, v); } catch { /* ignore */ } }

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [ws, setWsRaw] = useState(stored('agc.ws', 'campusfest'));
  const [asOf, setAsOfRaw] = useState('');
  const [attribution, setAttributionRaw] = useState<Attribution>(stored('agc.attr', 'registration') as Attribution);
  const [version, setVersion] = useState(0);
  const [chatOpen, setChatOpen] = useState(stored('agc.chat', 'closed') === 'open');

  useEffect(() => {
    // Load workspaces once. The first request may also seed the database, so retry if the server is not ready.
    let stop = false;
    const load = (attempt = 0) => {
      fetch('/api/workspaces').then(async (r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((list: Workspace[]) => {
        if (stop) return;
        setWorkspaces(list);
        const w = list.find((x) => x.id === ws) ?? list[0];
        if (w) { setWsRaw(w.id); setAsOfRaw(stored(`agc.asof.${w.id}`, w.default_as_of)); }
      }).catch((e) => { console.error('Loading workspaces failed', e); (window as any).__agcLoadError = String(e?.message || e); if (!stop && attempt < 30) setTimeout(() => load(attempt + 1), 2000); });
    };
    load();
    return () => { stop = true; };
  }, []); // load once

  const setWs = useCallback((id: string) => {
    const w = workspaces.find((x) => x.id === id);
    setWsRaw(id); store('agc.ws', id);
    if (w) setAsOfRaw(stored(`agc.asof.${id}`, w.default_as_of));
  }, [workspaces]);
  const setAsOf = useCallback((d: string) => { setAsOfRaw(d); store(`agc.asof.${ws}`, d); }, [ws]);
  const setAttribution = useCallback((a: Attribution) => { setAttributionRaw(a); store('agc.attr', a); }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const setChat = useCallback((b: boolean) => { setChatOpen(b); store('agc.chat', b ? 'open' : 'closed'); }, []);

  return (
    <Ctx.Provider value={{ workspaces, ws, setWs, asOf, setAsOf, attribution, setAttribution, version, bump,
      workspace: workspaces.find((w) => w.id === ws), chatOpen, setChatOpen: setChat }}>
      {children}
    </Ctx.Provider>
  );
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}

/** Query string for the active context. */
export function useQs(extra: Record<string, string | undefined> = {}) {
  const { ws, asOf, attribution } = useApp();
  const p = new URLSearchParams({ ws, as_of: asOf, attribution });
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== '') p.set(k, v);
  return p.toString();
}

/** Fetch JSON for the current context; refetches when context or data version changes. */
export function useApi<T = any>(path: string | null, extra: Record<string, string | undefined> = {}) {
  const { asOf, version } = useApp();
  const qs = useQs(extra);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path || !asOf) return;
    let live = true;
    setLoading(true); setError(null);
    fetch(`/api/${path}${path.includes('?') ? '&' : '?'}${qs}`)
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; })
      .then((j) => { if (live) setData(j); })
      .catch((e) => { if (live) setError(String(e.message || e)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [path, qs, version, tick, asOf]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

/** Write helper: sends JSON, throws on error, bumps the data version. */
export function useMutate() {
  const { ws, bump } = useApp();
  return useCallback(async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`/api/${path}${path.includes('?') ? '&' : '?'}ws=${ws}`, {
      method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    bump();
    return j;
  }, [ws, bump]);
}
