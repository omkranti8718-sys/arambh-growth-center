// Where the API runs: a Node server, or inside the browser (static GitHub Pages build).
// Each side provides the database, the provided dataset and settings.
import type { Db } from './db.js';

export interface Runtime {
  getDb(): Promise<Db>;
  applySchema(db: Db): Promise<void>;
  loadDataset(): Promise<ArrayBuffer | Uint8Array>;
  env(name: string): string | undefined;
}

let current: Runtime | null = null;
export function setRuntime(r: Runtime) { current = r; }
export function runtime(): Runtime {
  if (!current) throw new Error('Runtime not set');
  return current;
}
