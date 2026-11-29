// Loads the provided dataset into the 'campusfest' workspace.
// Usage: npx tsx scripts/import_xlsx.ts [path/to/Attendee_Dataset.xlsx]
import path from 'node:path';
import { getDb, applySchema } from '../server/db.js';
import { importCampusFest } from '../server/seed/campusfest.js';

const file = process.argv[2] || path.resolve('data/Attendee_Dataset.xlsx');
const db = await getDb();
await applySchema(db);
const t = Date.now();
await importCampusFest(db, (await import('node:fs')).readFileSync(file));
console.log(`Imported ${file} into workspace campusfest in ${Date.now() - t} ms`);
await db.close();
