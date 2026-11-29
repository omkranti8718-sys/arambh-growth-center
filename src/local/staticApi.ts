// Static mode (GitHub Pages): the whole API runs inside the browser.
// The database is PGlite (Postgres in WebAssembly) saved in IndexedDB, so each
// visitor's edits stay in their browser across reloads. Calls to /api/* are
// answered by the same Hono app the Node server uses.
import { PGlite, types } from '@electric-sql/pglite';
import schemaSql from '../../db/schema.sql?raw';
import functionsSql from '../../db/functions.sql?raw';
import datasetUrl from '../../data/Attendee_Dataset.xlsx?url';
import type { Db } from '../../server/db';
import { setRuntime } from '../../server/runtime';
import { app } from '../../server/app';

export const KEY_STORAGE = 'agc.gemini_key';

let dbPromise: Promise<Db> | null = null;
function getDb(): Promise<Db> {
  dbPromise ??= (async () => {
    const parsers = { [types.DATE]: (v: string) => v, [types.INT8]: (v: string) => Number(v), [types.NUMERIC]: (v: string) => Number(v) };
    // Saved in IndexedDB when the browser allows it; otherwise (private windows, blocked storage)
    // fall back to an in-memory database so the site still works, without keeping edits after reload.
    let pg: PGlite;
    try {
      pg = new PGlite('idb://arambh-growth-center', { parsers });
      await Promise.race([pg.waitReady, new Promise((_, no) => setTimeout(() => no(new Error('idb timeout')), 15000))]);
    } catch (e) {
      console.warn('IndexedDB unavailable, using an in-memory database', e);
      pg = new PGlite({ parsers });
      await pg.waitReady;
    }
    const db: Db = {
      async query(sql, params) { return (await pg.query(sql, params as any[])).rows as any[]; },
      async exec(sql) { await pg.exec(sql); },
      async readonlyQuery(sql) {
        return pg.transaction(async (tx) => { await tx.exec('set transaction read only'); return (await tx.query(sql)).rows as any[]; });
      },
      async close() { await pg.close(); },
    };
    return db;
  })();
  return dbPromise;
}

setRuntime({
  getDb,
  async applySchema(db) { await db.exec(schemaSql); await db.exec(functionsSql); },
  async loadDataset() { return new Uint8Array(await (await fetch(datasetUrl)).arrayBuffer()); },
  env(name) {
    if (name === 'GEMINI_API_KEY') {
      try { const k = localStorage.getItem(KEY_STORAGE); if (k) return k; } catch { /* ignore */ }
      return import.meta.env.VITE_GEMINI_API_KEY || undefined;
    }
    if (name === 'GEMINI_MODEL') return import.meta.env.VITE_GEMINI_MODEL || undefined;
    return undefined;
  },
});

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const u = new URL(raw, location.href);
  if (u.origin !== location.origin || !u.pathname.startsWith('/api/')) return realFetch(input as any, init);
  const req = input instanceof Request && !init ? new Request(`http://local${u.pathname}${u.search}`, input) : new Request(`http://local${u.pathname}${u.search}`, init);
  return app.fetch(req);
};
