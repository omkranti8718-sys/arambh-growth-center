import { NavLink, Route, Routes } from 'react-router-dom';
import { useApp } from './state';
import { Info, Badge } from './components/ui';
import Overview from './pages/Overview';
import Campaigns from './pages/Campaigns';
import CampaignDetail from './pages/CampaignDetail';
import Diagnose from './pages/Diagnose';
import Decisions from './pages/Decisions';
import Tasks from './pages/Tasks';
import DataEditor from './pages/DataEditor';
import Method from './pages/Method';
import Analyst from './pages/Analyst';
import ChatPanel from './components/ChatPanel';

const NAV = [
  ['/', 'Overview'], ['/campaigns', 'Campaigns'], ['/diagnose', 'Diagnose'], ['/decisions', 'Decisions'],
  ['/tasks', 'Tasks'], ['/data', 'Data editor'], ['/analyst', 'AI Analyst'], ['/method', 'About and method'],
] as const;

function TopBar() {
  const { workspaces, ws, setWs, asOf, setAsOf, attribution, setAttribution, workspace, chatOpen, setChatOpen } = useApp();
  const sel = 'border border-line rounded-md px-2 py-1.5 text-sm bg-white focus:outline-none focus:border-accent';
  return (
    <header className="sticky top-0 z-40 bg-white border-b border-line">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
        <div className="flex items-center gap-2 mr-2">
          <div className="w-7 h-7 rounded-md bg-accent flex items-center justify-center">
            <svg viewBox="0 0 32 32" className="w-5 h-5"><path d="M6 23 L13 14 L18 19 L26 9" stroke="white" strokeWidth="3" fill="none" strokeLinecap="round" /></svg>
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold">Arambh Growth Center</div>
            <div className="text-[11px] text-muted">Attendee growth command center</div>
          </div>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-muted">Workspace
          <select className={sel} value={ws} onChange={(e) => setWs(e.target.value)} aria-label="Workspace">
            {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted">As of end of day (IST)
          <input type="date" className={sel} value={asOf} min={workspace?.history_start} max={workspace?.history_end}
            onChange={(e) => e.target.value && setAsOf(e.target.value)} aria-label="Snapshot date" />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted">Attribution <Info k="attribution" />
          <select className={sel} value={attribution} onChange={(e) => setAttribution(e.target.value as any)} aria-label="Attribution model">
            <option value="registration">Registration campaign</option>
            <option value="first_touch">First touch</option>
          </select>
        </label>
        <div className="flex items-center gap-2 ml-auto">
          {workspace?.simulated ? <Badge tone="indigo">Simulated data</Badge> : <Badge tone="green">Provided dataset</Badge>}
          <span className="text-xs text-muted">Data as of {asOf} 23:59 IST</span>
          <button onClick={() => setChatOpen(!chatOpen)} className="text-sm font-medium border border-line rounded-md px-3 py-1.5 hover:border-accent hover:text-accent">
            {chatOpen ? 'Hide analyst' : 'Ask the analyst'}
          </button>
        </div>
      </div>
    </header>
  );
}

export default function App() {
  const { asOf, chatOpen } = useApp();
  return (
    <div className="min-h-screen flex flex-col">
      <TopBar />
      <div className="flex flex-1 min-h-0">
        <nav className="hidden md:block w-48 shrink-0 border-r border-line bg-white">
          <ul className="p-2 space-y-0.5 sticky top-[60px]">
            {NAV.map(([to, label]) => (
              <li key={to}>
                <NavLink to={to} end={to === '/'} className={({ isActive }) => `block rounded-md px-3 py-2 text-sm ${isActive ? 'bg-accent-soft text-accent font-medium' : 'text-muted hover:text-ink hover:bg-slate-50'}`}>{label}</NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-line overflow-x-auto">
          <ul className="flex">{NAV.map(([to, label]) => (
            <li key={to}><NavLink to={to} end={to === '/'} className={({ isActive }) => `block px-3 py-2.5 text-xs whitespace-nowrap ${isActive ? 'text-accent font-medium' : 'text-muted'}`}>{label}</NavLink></li>
          ))}</ul>
        </nav>
        <main className="flex-1 min-w-0 p-4 md:p-6 pb-20 md:pb-6">
          {!asOf ? <div className="text-sm text-muted">Loading workspaces…</div> : (
            <Routes>
              <Route path="/" element={<Overview />} />
              <Route path="/campaigns" element={<Campaigns />} />
              <Route path="/campaigns/:id" element={<CampaignDetail />} />
              <Route path="/diagnose" element={<Diagnose />} />
              <Route path="/decisions" element={<Decisions />} />
              <Route path="/tasks" element={<Tasks />} />
              <Route path="/data" element={<DataEditor />} />
              <Route path="/analyst" element={<Analyst />} />
              <Route path="/method" element={<Method />} />
            </Routes>
          )}
        </main>
        {chatOpen && asOf && <aside className="hidden lg:flex w-[360px] shrink-0 border-l border-line bg-white sticky top-[60px] h-[calc(100vh-60px)]"><ChatPanel docked /></aside>}
      </div>
    </div>
  );
}
