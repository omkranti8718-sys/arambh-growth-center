import type { Db } from '../db.js';

/** Insert many rows in chunks with parameter placeholders. */
export async function bulkInsert(db: Db, table: string, cols: string[], rows: unknown[][], chunk = 400) {
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const params: unknown[] = [];
    const values = part.map((r) => {
      const ph = r.map((v) => { params.push(v); return `$${params.length}`; });
      return `(${ph.join(',')})`;
    });
    await db.query(`insert into ${table} (${cols.join(',')}) values ${values.join(',')}`, params);
  }
}

/**
 * Excel stores IST wall-clock times as serial day numbers. Convert one to an ISO
 * string with an explicit +05:30 offset. Seconds are rounded.
 */
export function serialToIst(serial: number | null | undefined): string | null {
  if (serial === null || serial === undefined || (serial as any) === '') return null;
  if (typeof serial === 'string') return serial; // already text
  const ms = Math.round((serial - 25569) * 86400) * 1000;
  const d = new Date(ms); // treat as UTC wall clock = IST wall clock
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}+05:30`;
}

export function serialToDate(serial: number | string | null | undefined): string | null {
  const s = serialToIst(serial as any);
  return s ? s.slice(0, 10) : null;
}

export const blank = (v: unknown) => (v === null || v === undefined || v === '' ? null : v);

export async function clearWorkspace(db: Db, ws: string) {
  const tables = ['targets', 'campaigns', 'daily_marketing', 'people', 'interactions', 'registrations',
    'registration_history', 'checkins', 'chapters', 'fellows', 'locations', 'startup_applications',
    'threshold_rules', 'rice_bets'];
  for (const t of tables) await db.query(`delete from ${t} where workspace_id = $1`, [ws]);
}
