// Creates the schema and seeds both workspaces. Safe to run again (it resets them).
import path from 'node:path';
import { getDb, applySchema } from '../server/db.js';
import { importCampusFest } from '../server/seed/campusfest.js';
import { generateArambh } from '../server/seed/arambh.js';

const db = await getDb();
await applySchema(db);
await importCampusFest(db, (await import('node:fs')).readFileSync(path.resolve('data/Attendee_Dataset.xlsx')));
console.log('CampusFest 2025 loaded');
console.log('Arambh 2027 generated', await generateArambh(db, { seed: 2027 }));
await db.close();
