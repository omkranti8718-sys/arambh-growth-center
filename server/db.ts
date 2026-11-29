// Database access. One small interface so the app runs on an embedded Postgres
// (PGlite, stored in ./.pgdata) for local work, or on a real Postgres such as
// Supabase when DATABASE_URL is set. Both run the same SQL files.
import fs from 'node:fs';
import path from 'node:path';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  /** Runs one query inside a read-only transaction on a single connection. */
  readonlyQuery<T = any>(sql: string): Promise<T[]>;
  close(): Promise<void>;
}

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

let cached: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  if (!cached) cached = open();
  return cached;
}

async function open(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: pg } = await import('pg');
    // Return dates and numerics as strings; we convert where needed.
    pg.types.setTypeParser(1082, (v: string) => v); // date
    pg.types.setTypeParser(20, (v: string) => Number(v)); // int8
    pg.types.setTypeParser(1700, (v: string) => Number(v)); // numeric
    const pool = new pg.Pool({ connectionString: url, max: 3, ssl: url.includes('localhost') ? false : { rejectUnauthorized: false } });
    return {
      async query(sql, params) { return (await pool.query(sql, params as any[])).rows; },
      async exec(sql) { await pool.query(sql); },
      async readonlyQuery(sql) {
        const client = await pool.connect();
        try {
          await client.query('begin transaction read only');
          await client.query(`set local statement_timeout = '5s'`);
          return (await client.query(sql)).rows;
        } finally { await client.query('rollback').catch(() => {}); client.release(); }
      },
      async close() { await pool.end(); },
    };
  }
  const { PGlite, types } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR || path.join(ROOT, '.pgdata');
  const pg = new PGlite(dir, {
    parsers: {
      [types.DATE]: (v: string) => v,
      [types.INT8]: (v: string) => Number(v),
      [types.NUMERIC]: (v: string) => Number(v),
    },
  });
  await pg.waitReady;
  return {
    async query(sql, params) { return (await pg.query(sql, params as any[])).rows as any[]; },
    async exec(sql) { await pg.exec(sql); },
    async readonlyQuery(sql) {
      return pg.transaction(async (tx) => {
        await tx.exec('set transaction read only');
        return (await tx.query(sql)).rows as any[];
      });
    },
    async close() { await pg.close(); },
  };
}

export function readSql(name: string): string {
  return fs.readFileSync(path.join(ROOT, 'db', name), 'utf8');
}

export async function applySchema(db: Db) {
  await db.exec(readSql('schema.sql'));
  await db.exec(readSql('functions.sql'));
}
