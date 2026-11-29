// Re-applies schema.sql and functions.sql without reloading data.
import { getDb, applySchema } from '../server/db.js';
const db = await getDb(); await applySchema(db); await db.close(); console.log('Schema and functions applied');
