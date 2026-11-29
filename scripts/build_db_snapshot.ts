// Builds a ready-made PGlite database (both workspaces seeded) for the static
// GitHub Pages site, so visitors load it in seconds instead of seeding in the browser.
// Usage: npx tsx scripts/build_db_snapshot.ts  ->  snapshot/arambh-db.tar.gz
import fs from 'node:fs';
import path from 'node:path';
import { PGlite, types } from '@electric-sql/pglite';
import type { Db } from '../server/db.js';
import { readSql } from '../server/db.js';
import { importCampusFest } from '../server/seed/campusfest.js';
import { generateArambh } from '../server/seed/arambh.js';

const pg = new PGlite({ parsers: { [types.DATE]: (v: string) => v, [types.INT8]: (v: string) => Number(v), [types.NUMERIC]: (v: string) => Number(v) } });
await pg.waitReady;
const db: Db = {
  async query(sql, params) { return (await pg.query(sql, params as any[])).rows as any[]; },
  async exec(sql) { await pg.exec(sql); },
  async readonlyQuery(sql) { return (await pg.query(sql)).rows as any[]; },
  async close() { await pg.close(); },
};
await db.exec(readSql('schema.sql'));
await db.exec(readSql('functions.sql'));
await importCampusFest(db, fs.readFileSync(path.resolve('data/Attendee_Dataset.xlsx')));
await generateArambh(db, { seed: 2027 });
await db.exec('vacuum analyze');
const file = await pg.dumpDataDir('gzip');
fs.writeFileSync('snapshot/arambh-db.tar.gz', Buffer.from(await file.arrayBuffer()));
console.log('snapshot/arambh-db.tar.gz', (fs.statSync('snapshot/arambh-db.tar.gz').size / 1e6).toFixed(1), 'MB');
await pg.close();
