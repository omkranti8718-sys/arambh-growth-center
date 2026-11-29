import 'dotenv/config';
// Local server: serves the API and, after `npm run build`, the built frontend.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import fs from 'node:fs';
import { app as api } from './app.js';

const root = new Hono();
root.route('/', api);
if (fs.existsSync('dist')) {
  root.use('/*', serveStatic({ root: './dist' }));
  root.get('*', serveStatic({ path: './dist/index.html' }));
}
const port = Number(process.env.PORT) || 8787;
serve({ fetch: root.fetch, port }, () => console.log(`Arambh Growth Center API on http://localhost:${port}`));
