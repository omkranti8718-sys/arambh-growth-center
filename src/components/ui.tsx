// Small shared UI pieces and number formatting.
import { useState, type ReactNode } from 'react';
import { DEFS } from '../defs';

export const fmt = {
  int: (n: number | null | undefined) => (n == null ? 'n/a' : Math.round(n).toLocaleString('en-IN')),
  inr: (n: number | null | undefined) => (n == null ? 'n/a' : `₹${Math.round(n).toLocaleString('en-IN')}`),
  inrL: (n: number | null | undefined) => (n == null ? 'n/a' : Math.abs(n) >= 100000 ? `₹${+(n / 100000).toFixed(Math.abs(n) >= 1000000 ? 1 : 2)}L` : `₹${Math.round(n).toLocaleString('en-IN')}`),
  pct: (n: number | null | undefined, d = 1) => (n == null ? 'n/a' : `${(n * 100).toFixed(d)}%`),
  x: (n: number | null | undefined) => (n == null ? 'n/a' : `${n.toFixed(2)}x`),
  date: (s: string | null | undefined) => (s ? new Date(s.length === 10 ? s + 'T00:00:00' : s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'n/a'),
};

export function Card({ title, info, actions, children, className = '' }: { title?: ReactNode; info?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`bg-white border border-line rounded-lg ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
          <h2 className="text-sm font-semibold text-ink flex items-center gap-1.5">{title}{info && <Info k={info} />}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className="px-4 pb-4">{children}</div>
    </section>
  );
}

/** Hover / focus tooltip with a metric definition. */
export function Info({ k, text }: { k?: string; text?: string }) {
  const t = text ?? (k ? DEFS[k] : '') ?? '';
  if (!t) return null;
  return (
    <span className="relative group inline-flex">
      <button type="button" aria-label="Definition" className="w-4 h-4 rounded-full border border-line text-[10px] leading-none text-muted hover:text-accent hover:border-accent">i</button>
      <span role="tooltip" className="pointer-events-none absolute z-30 left-1/2 -translate-x-1/2 top-5 w-72 rounded-md bg-ink text-white text-xs font-normal leading-snug p-2.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shadow-lg">
        {t}
      </span>
    </span>
  );
}

export function Kpi({ label, value, sub, info, tone }: { label: string; value: ReactNode; sub?: ReactNode; info?: string; tone?: 'good' | 'bad' | 'neutral' }) {
  const toneCls = tone === 'good' ? 'text-emerald-700' : tone === 'bad' ? 'text-rose-700' : 'text-muted';
  return (
    <div className="bg-white border border-line rounded-lg px-4 py-3 min-w-0">
      <div className="text-xs text-muted flex items-center gap-1.5">{label}{info && <Info k={info} />}</div>
      <div className="text-[22px] leading-tight font-semibold num mt-1 break-words">{value}</div>
      {sub && <div className={`text-xs mt-1 ${toneCls}`}>{sub}</div>}
    </div>
  );
}

const FLAG_STYLE: Record<string, string> = {
  scale: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  change: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  stop: 'bg-rose-50 text-rose-800 border-rose-200',
  not_enough_data: 'bg-slate-50 text-slate-600 border-slate-200',
  none: 'bg-slate-50 text-slate-500 border-slate-200',
};
const FLAG_LABEL: Record<string, string> = { scale: 'Scale', change: 'Change', stop: 'Stop', not_enough_data: 'Not enough data', none: 'No rule' };
export function FlagBadge({ flag }: { flag: string }) {
  return <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded border ${FLAG_STYLE[flag] ?? FLAG_STYLE.none}`}>{FLAG_LABEL[flag] ?? flag}</span>;
}

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: 'slate' | 'blue' | 'green' | 'red' | 'indigo' }) {
  const t = { slate: 'bg-slate-100 text-slate-700', blue: 'bg-accent-soft text-accent', green: 'bg-emerald-50 text-emerald-800', red: 'bg-rose-50 text-rose-800', indigo: 'bg-indigo-50 text-indigo-800' }[tone];
  return <span className={`inline-block text-[11px] font-medium px-1.5 py-0.5 rounded ${t}`}>{children}</span>;
}

export function Button({ children, onClick, kind = 'secondary', type = 'button', disabled, small, title }: { children: ReactNode; onClick?: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; type?: 'button' | 'submit'; disabled?: boolean; small?: boolean; title?: string }) {
  const k = {
    primary: 'bg-accent text-white hover:bg-[#2f4a73] border-accent',
    secondary: 'bg-white text-ink border-line hover:border-slate-400',
    danger: 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50',
    ghost: 'bg-transparent border-transparent text-muted hover:text-ink',
  }[kind];
  return <button title={title} type={type} disabled={disabled} onClick={onClick} className={`${k} border rounded-md ${small ? 'text-xs px-2 py-1' : 'text-sm px-3 py-1.5'} font-medium disabled:opacity-50 transition-colors`}>{children}</button>;
}

export function Loading({ what = 'data' }: { what?: string }) {
  return <div className="text-sm text-muted py-8 text-center">Loading {what}…</div>;
}
export function ErrorBox({ error }: { error: string }) {
  return <div className="text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-md p-3">{error}</div>;
}

export type Col<T> = { key: string; label: string; info?: string; align?: 'right' | 'left'; render?: (row: T) => ReactNode; sortValue?: (row: T) => number | string | null };

/** Sortable table. */
export function Table<T extends Record<string, any>>({ cols, rows, onRowClick, initialSort, dense, rowKey }: { cols: Col<T>[]; rows: T[]; onRowClick?: (r: T) => void; initialSort?: { key: string; dir: 1 | -1 }; dense?: boolean; rowKey?: (r: T, i: number) => string }) {
  const [sort, setSort] = useState(initialSort ?? null);
  const sorted = [...rows];
  if (sort) {
    const col = cols.find((c) => c.key === sort.key);
    const val = (r: T) => (col?.sortValue ? col.sortValue(r) : r[sort.key]);
    sorted.sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }
  const pad = dense ? 'px-2 py-1.5' : 'px-3 py-2';
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-xs text-muted">
            {cols.map((c) => (
              <th key={c.key} className={`${pad} font-medium whitespace-nowrap ${c.align === 'right' ? 'text-right' : 'text-left'}`}>
                <span className={`inline-flex items-center gap-1 ${c.align === 'right' ? 'flex-row-reverse' : ''}`}>
                  <button type="button" className="hover:text-ink" onClick={() => setSort((s) => ({ key: c.key, dir: s?.key === c.key ? (-s.dir as 1 | -1) : -1 }))}>
                    {c.label}{sort?.key === c.key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                  </button>
                  {c.info && <Info k={c.info} />}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={rowKey ? rowKey(r, i) : i} onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={`border-b border-line/70 last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-accent-soft/50' : ''}`}>
              {cols.map((c) => (
                <td key={c.key} className={`${pad} num ${c.align === 'right' ? 'text-right' : ''} whitespace-nowrap`}>{c.render ? c.render(r) : r[c.key] ?? 'n/a'}</td>
              ))}
            </tr>
          ))}
          {!sorted.length && <tr><td colSpan={cols.length} className="text-center text-muted py-6">No rows</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex flex-col gap-1 text-xs text-muted">{label}{children}</label>;
}
export const inputCls = 'border border-line rounded-md px-2 py-1.5 text-sm text-ink bg-white focus:outline-none focus:border-accent';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-ink/30 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-white rounded-lg border border-line w-full max-w-lg mt-16 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <h3 className="font-semibold text-sm">{title}</h3>
          <button className="text-muted hover:text-ink text-lg leading-none" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <h1 className="text-xl font-semibold">{title}</h1>
      {children}
    </div>
  );
}

/** Key/value list for an insight's supporting numbers. */
export function Numbers({ data }: { data: any }) {
  if (data == null) return null;
  if (Array.isArray(data)) return <div className="space-y-1">{data.map((d, i) => <Numbers key={i} data={d} />)}</div>;
  if (typeof data !== 'object') return <span className="num">{String(data)}</span>;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
      {Object.entries(data).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k.replaceAll('_', ' ')}</dt>
          <dd className="num">{v != null && typeof v === 'object' ? <Numbers data={v} /> : typeof v === 'number' && Math.abs(v) < 1 && v !== 0 ? `${v} (${(v * 100).toFixed(1)}%)` : String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
