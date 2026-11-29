// Generates the simulated Arambh 2027 workspace.
// Usage: npx tsx scripts/generate_arambh.ts --seed 2027 [--today 2026-12-15] [--event-day]
import { getDb, applySchema } from '../server/db.js';
import { generateArambh } from '../server/seed/arambh.js';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const db = await getDb();
await applySchema(db);
const res = await generateArambh(db, { seed: Number(arg('--seed') ?? 2027), today: arg('--today'), simulateEventDay: process.argv.includes('--event-day') });
console.log('Generated Arambh 2027 workspace:', res);
await db.close();
