import { useEffect, useState, type ReactNode } from 'react';
import { loadCatalog, loadChanges, setModule, type Catalog, type CatalogModule, type Level, type ModuleChange } from './api';

/** The same four views as Admin, Modules in the community app, over the catalog. */
type View = 'menu' | 'level' | 'status' | 'recent';
const VIEWS: { id: View; label: string }[] = [
  { id: 'menu', label: 'Menu group' }, { id: 'level', label: 'Level' }, { id: 'status', label: 'Status' }, { id: 'recent', label: 'Recently changed' },
];
const LEVEL_NAMES: Record<Level, string> = { core: 'Core', module: 'Modules', feature: 'Features', connector: 'Connectors', app: 'Apps', lab: 'Lab' };
const EXTRA_GROUPS: Record<string, string> = { group_switches: 'Group switches', menu: 'Menu' };
const VIEW_KEY = 'ifc.superadmin.modulesView';
const savedView = (): View => { try { const v = localStorage.getItem(VIEW_KEY); return VIEWS.some((x) => x.id === v) ? (v as View) : 'menu'; } catch { return 'menu'; } };

export function Modules() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [changes, setChanges] = useState<ModuleChange[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [view, setViewState] = useState<View>(savedView);
  const setView = (v: View) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* not remembered */ } };

  const load = async () => {
    const r = await loadCatalog();
    if (!r.ok) return setProblem(r.message);
    setCatalog(r.value);
  };
  const loadRecent = async () => {
    const r = await loadChanges();
    if (!r.ok) return setProblem(r.message);
    setChanges(r.value);
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => { if (view === 'recent') void loadRecent(); }, [view]);

  async function flip(id: string, on: boolean) {
    setPending(id); setProblem(null);
    const r = await setModule(id, on);
    setPending(null);
    if (!r.ok) return setProblem(r.message);
    await load();
    if (view === 'recent') await loadRecent();
  }

  if (!catalog) return problem ? <p role="alert" className="error">{problem}</p> : <p role="status" className="muted">Loading modules…</p>;
  const q = filter.trim().toLowerCase();
  const matches = (m: CatalogModule) => !q || m.id.includes(q) || m.label.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || m.code.toLowerCase().includes(q);
  const byId = new Map(catalog.modules.map((m) => [m.id, m]));
  const row = (m: CatalogModule, children?: ReactNode) => {
    const parent = m.parent ? byId.get(m.parent) : undefined;
    return (
      <li key={m.id}>
        <div className="item">
          <div className="text">
            <p className="label">{m.label} <code>{m.code}</code></p>
            <p className="muted" id={`d-${m.id}`}>{m.description}</p>
            <p className="muted small">Default: {m.defaultOn ? 'on' : 'off (opt-in)'}{m.set ? '' : ' · not set yet'}{m.needsSetup ? ' · needs setup' : ''}
              {parent && !parent.on ? ` · has no effect while ${parent.label} is off` : ''}</p>
          </div>
          <label className="switch">
            <input type="checkbox" role="switch" aria-label={m.label} aria-describedby={`d-${m.id}`} checked={m.on}
              disabled={pending !== null} onChange={(e) => void flip(m.id, e.target.checked)} />
            <span>{m.on ? 'On' : 'Off'}</span>
          </label>
        </div>
        {children}
      </li>
    );
  };
  const features = (parentId: string, name: string) => {
    const kids = catalog.modules.filter((m) => m.parent === parentId && m.level === 'feature' && matches(m));
    return kids.length ? <ul className="children" aria-label={`Features of ${name}`}>{kids.map((k) => row(k, features(k.id, k.label)))}</ul> : null;
  };

  let body: ReactNode;
  if (view === 'menu') {
    const groups = [...catalog.groups, ...Object.entries(EXTRA_GROUPS).map(([id, label]) => ({ id, label }))];
    body = groups.map((g) => {
      const items = catalog.modules.filter((m) => m.group === g.id && matches(m));
      return items.length ? <div key={g.id} className="card"><h3>{g.label}</h3><ul>{items.map((m) => row(m))}</ul></div> : null;
    });
  } else if (view === 'level') {
    const levels = (['module', 'connector', 'app', 'lab'] as const);
    body = <>
      <div className="card" data-view="level">
        <h3>{LEVEL_NAMES.core} · {catalog.core.length}</h3>
        <p className="muted small">Always on, no switch. Features that belong to them are listed underneath.</p>
        <ul>{catalog.core.map((c) => <li key={c.id}><p className="label">{c.label} <code>{c.code}</code></p>{features(c.id, c.label)}</li>)}</ul>
      </div>
      {levels.map((level) => {
        const items = catalog.modules.filter((m) => m.level === level && (matches(m) || catalog.modules.some((k) => k.parent === m.id && matches(k))));
        return items.length ? <div key={level} className="card"><h3>{LEVEL_NAMES[level]} · {items.length}</h3><ul>{items.map((m) => row(m, features(m.id, m.label)))}</ul></div> : null;
      })}
    </>;
  } else if (view === 'status') {
    const needs = (m: CatalogModule) => !m.on && m.needsSetup;
    const cols = [
      { id: 'on', label: 'On', items: catalog.modules.filter((m) => m.on) },
      { id: 'off', label: 'Off', items: catalog.modules.filter((m) => !m.on && !needs(m)) },
      { id: 'needs', label: 'Needs setup', items: catalog.modules.filter(needs) },
    ].map((c) => ({ ...c, items: c.items.filter(matches) }));
    body = (
      <div className="columns" data-view="status">
        {cols.map((c) => (
          <section key={c.id} className="card" aria-labelledby={`st-${c.id}`}>
            <h3 id={`st-${c.id}`}>{c.label} · {c.items.length}</h3>
            {c.items.length ? <ul>{c.items.map((m) => row(m))}</ul> : <p className="muted">None.</p>}
          </section>
        ))}
      </div>
    );
  } else {
    body = !changes ? <p role="status" className="muted">Loading recent changes…</p> : !changes.length ? <p className="muted">No switch has been changed yet.</p> : (
      <ol className="card" aria-label="Recently changed" data-view="recent">
        {changes.map((c) => {
          const m = byId.get(c.module);
          const name = m?.label ?? c.module;
          const canUndo = Boolean(m) && m!.on === c.on;
          return (
            <li key={c.id}>
              <div className="text">
                <p>{c.actor?.name || 'Someone'} turned {c.on ? 'on' : 'off'} {name}</p>
                <p className="muted small"><time dateTime={c.at}>{new Date(c.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</time></p>
              </div>
              {canUndo && <button type="button" className="ghost" disabled={pending !== null} aria-label={`Undo the change to ${name}`} onClick={() => void flip(c.module, !c.on)}>Undo</button>}
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <section>
      <div className="row">
        <h2>Modules</h2>
        <input aria-label="Filter modules" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <p className="muted">The same switches as Admin, Modules in the community app. Off hides a module; its data is kept.</p>
      <div className="row">
        <span id="view-by" className="muted">View by</span>
        <div role="group" aria-labelledby="view-by" className="toggle">
          {VIEWS.map((v) => <button key={v.id} type="button" aria-pressed={view === v.id} className={view === v.id ? '' : 'ghost'} onClick={() => setView(v.id)}>{v.label}</button>)}
        </div>
      </div>
      {problem && <p role="alert" className="error">{problem}</p>}
      {body}
    </section>
  );
}
