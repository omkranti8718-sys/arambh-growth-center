import 'dotenv/config';
// Local server: serves the API and, after `npm run build`, the built frontend.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import { app as api } from './app.js';
import { setRuntime } from './runtime.js';
import { getDb, applySchema } from './db.js';

setRuntime({
  getDb, applySchema,
  loadDataset: async () => fs.readFileSync(process.env.DATASET_PATH || path.resolve('data/Attendee_Dataset.xlsx')),
  env: (n) => process.env[n],
});

const root = new Hono();
root.route('/', api);
if (fs.existsSync('dist')) {
  root.use('/*', serveStatic({ root: './dist' }));
  root.get('*', serveStatic({ path: './dist/index.html' }));
}
const port = Number(process.env.PORT) || 8787;
serve({ fetch: root.fetch, port }, () => console.log(`Arambh Growth Center API on http://localhost:${port}`));
