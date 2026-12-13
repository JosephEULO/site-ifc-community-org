import { useEffect, useState, type ReactNode } from 'react';
import { loadCatalog, loadChanges, setModule, type Catalog, type CatalogModule, type Level, type ModuleChange } from './api';

/** The same four views as Admin, Modules in the community app, over the catalog. */
type View = 'menu' | 'level' | 'status' | 'recent' | 'notOn';
const VIEWS: { id: View; label: string }[] = [
  { id: 'menu', label: 'Menu group' }, { id: 'level', label: 'Level' }, { id: 'status', label: 'Status' }, { id: 'recent', label: 'Recently changed' },
  { id: 'notOn', label: 'Not on' },
];
const LEVEL_ONE: Record<Exclude<Level, 'core'>, string> = { module: 'Module', feature: 'Feature', connector: 'Connector', app: 'App', lab: 'Lab' };
type NotOnReason = 'needsSetup' | 'switchedOff' | 'parentOff';
const REASON_ORDER: NotOnReason[] = ['needsSetup', 'switchedOff', 'parentOff'];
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
  const [open, setOpen] = useState<Record<string, boolean>>({});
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
  useEffect(() => { if (view === 'recent' || view === 'notOn') void loadRecent(); }, [view]);
  const [confirming, setConfirming] = useState<string | null>(null);

  async function flip(id: string, on: boolean) {
    setPending(id); setProblem(null);
    const r = await setModule(id, on);
    setPending(null);
    if (!r.ok) return setProblem(r.message);
    await load();
    if (view === 'recent' || view === 'notOn') await loadRecent();
  }

  if (!catalog) return problem ? <p role="alert" className="error">{problem}</p> : <p role="status" className="muted">Loading modules…</p>;
  const q = filter.trim().toLowerCase();
  const matches = (m: CatalogModule) => !q || m.id.includes(q) || m.label.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || m.code.toLowerCase().includes(q);
  const byId = new Map(catalog.modules.map((m) => [m.id, m]));
  /** Nested switches: a feature folds under its gate module; while that is off it is held (greyed, its setting kept). */
  const gateOff = (m: CatalogModule) => Boolean(m.gate && byId.get(m.gate) && !byId.get(m.gate)!.on);
  const row = (m: CatalogModule, children?: ReactNode, underOffParent = false) => {
    const gate = m.gate ? byId.get(m.gate) : undefined;
    const held = gateOff(m);
    return (
      <li key={m.id}>
        <div className={held ? 'item held' : 'item'}>
          <div className="text">
            <p className="label">{m.label} <code>{m.code}</code></p>
            <p className="muted" id={`d-${m.id}`}>{m.description}</p>
            <p className="muted small">Default: {m.defaultOn ? 'on' : 'off (opt-in)'}{m.set ? '' : ' · not set yet'}{m.needsSetup ? ' · needs setup' : ''}
              {gate && held && !underOffParent ? ` · off while ${gate.label} is off (its own setting is kept)` : ''}</p>
          </div>
          <label className="switch">
            <input type="checkbox" role="switch" aria-label={m.label} aria-describedby={`d-${m.id}`} checked={m.on}
              disabled={pending !== null || held} onChange={(e) => void flip(m.id, e.target.checked)} />
            <span>{m.on ? 'On' : 'Off'}</span>
          </label>
        </div>
        {children}
      </li>
    );
  };
  /**
   * The features listed under a module or core area, folding open and shut with an arrow and "3 of 4 on" (the count is
   * over all its features). While the module is off they are greyed and held.
   */
  const fold = (id: string, name: string, parentOn: boolean, kids: CatalogModule[], all: CatalogModule[] = kids) => {
    if (!kids.length) return null;
    const isOpen = open[id] ?? true;
    const count = `${all.filter((k) => k.on).length} of ${all.length} on`;
    return <>
      <button type="button" className="fold" aria-expanded={isOpen} aria-controls={`fold-${id}`} aria-label={`${name} features: ${count}`}
        onClick={() => setOpen((o) => ({ ...o, [id]: !isOpen }))}>
        <span className="arrow" aria-hidden="true">▾</span>{count}
      </button>
      {isOpen && (
        <ul className="children" id={`fold-${id}`} aria-label={`Features of ${name}`}>
          {!parentOn && <li className="muted small">{name} is off, so these are off too. Each keeps its own setting for when {name} is back on.</li>}
          {kids.map((k) => row(k, undefined, true))}
        </ul>
      )}
    </>;
  };
  /** Rows for a list: each module with the listed features that fold under it; a feature whose module is listed elsewhere stays put. */
  const nested = (items: CatalogModule[]) => {
    const listed = new Set(items.map((m) => m.id));
    return items.filter((m) => !m.gate || !listed.has(m.gate)).map((m) => {
      const kids = items.filter((k) => k.gate === m.id);
      return row(m, fold(m.id, m.label, m.on, kids, catalog.modules.filter((k) => k.gate === m.id)));
    });
  };
  const features = (parentId: string, name: string, parentOn = true) => {
    const kids = catalog.modules.filter((m) => m.parent === parentId && m.level === 'feature' && matches(m));
    return fold(parentId, name, parentOn, kids, catalog.modules.filter((m) => m.parent === parentId && m.level === 'feature'));
  };

  /** Every switch not in effect, and why: needs setup, then switched off, then off because its module is off. */
  const notOn = catalog.modules.flatMap((m): { m: CatalogModule; reason: NotOnReason }[] =>
    !m.on ? [{ m, reason: m.needsSetup ? 'needsSetup' : 'switchedOff' }] : gateOff(m) ? [{ m, reason: 'parentOff' }] : [])
    .sort((a, b) => REASON_ORDER.indexOf(a.reason) - REASON_ORDER.indexOf(b.reason));

  let body: ReactNode;
  if (view === 'menu') {
    const groups = [...catalog.groups, ...Object.entries(EXTRA_GROUPS).map(([id, label]) => ({ id, label }))];
    body = groups.map((g) => {
      const items = catalog.modules.filter((m) => m.group === g.id && matches(m));
      return items.length ? <div key={g.id} className="card"><h3>{g.label}</h3><ul>{nested(items)}</ul></div> : null;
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
        return items.length ? <div key={level} className="card"><h3>{LEVEL_NAMES[level]} · {items.length}</h3><ul>{items.map((m) => row(m, features(m.id, m.label, m.on)))}</ul></div> : null;
      })}
    </>;
  } else if (view === 'status') {
    const needs = (m: CatalogModule) => !m.on && m.needsSetup;
    const cols = [
      // A feature counts as on only while its module is on too (effective), so one held by its module is under Off.
      { id: 'on', label: 'On', items: catalog.modules.filter((m) => m.on && !gateOff(m)) },
      { id: 'off', label: 'Off', items: catalog.modules.filter((m) => (!m.on || gateOff(m)) && !needs(m)) },
      { id: 'needs', label: 'Needs setup', items: catalog.modules.filter(needs) },
    ].map((c) => ({ ...c, items: c.items.filter(matches) }));
    body = (
      <div className="columns" data-view="status">
        {cols.map((c) => (
          <section key={c.id} className="card" aria-labelledby={`st-${c.id}`}>
            <h3 id={`st-${c.id}`}>{c.label} · {c.items.length}</h3>
            {c.items.length ? <ul>{nested(c.items)}</ul> : <p className="muted">None.</p>}
          </section>
        ))}
      </div>
    );
  } else if (view === 'notOn') {
    const groupLabel = (id: string) => [...catalog.groups, ...Object.entries(EXTRA_GROUPS).map(([gid, label]) => ({ id: gid, label }))].find((g) => g.id === id)?.label ?? id;
    const offBy = (id: string) => { const c = changes?.find((x) => x.module === id); return c && !c.on ? c : undefined; };
    body = !notOn.length ? <p className="muted">Everything is on.</p> : (
      <ul className="card" aria-label="Not on" data-view="notOn">
        {notOn.filter(({ m }) => matches(m)).map(({ m, reason }) => {
          const parent = reason === 'parentOff' ? byId.get(m.gate!)! : undefined;
          const target = parent ?? m;
          const off = offBy(target.id);
          const others = parent ? catalog.modules.filter((k) => k.gate === parent.id && k.on && k.id !== m.id).map((k) => k.label) : [];
          const asking = confirming === m.id;
          return (
            <li key={m.id}>
              <div className="item">
                <div className="text">
                  <p className="label">{m.label} <code>{m.code}</code></p>
                  <p className="muted small">{LEVEL_ONE[m.level]} · {groupLabel(m.group)}</p>
                  <p>{reason === 'needsSetup' ? 'Needs setup (keys missing)' : reason === 'switchedOff' ? 'Switched off' : `Off because ${parent!.label} is off`}</p>
                  {off && <p className="muted small">Turned off by {off.actor?.name || 'Someone'} · <time dateTime={off.at}>{new Date(off.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</time></p>}
                  {asking && (
                    <div role="group" aria-label={`Turn on ${target.label}?`} className="confirm">
                      <p>{others.length ? `Turning on ${target.label} also brings back: ${others.join(', ')}.` : `Turning on ${target.label} brings this back.`}</p>
                      <button type="button" disabled={pending !== null} onClick={() => { setConfirming(null); void flip(target.id, true); }}>Turn on {target.label}</button>{' '}
                      <button type="button" className="ghost" onClick={() => setConfirming(null)}>Cancel</button>
                    </div>
                  )}
                </div>
                {reason !== 'needsSetup' && !asking && (
                  <button type="button" className="ghost" disabled={pending !== null}
                    aria-label={`Turn on ${target.label}`} onClick={() => (parent ? setConfirming(m.id) : void flip(m.id, true))}>
                    {parent ? `Turn on ${parent.label}` : 'Turn on'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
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
          {VIEWS.map((v) => <button key={v.id} type="button" aria-pressed={view === v.id} className={view === v.id ? '' : 'ghost'} onClick={() => setView(v.id)}>{v.id === 'notOn' ? `Not on (${notOn.length})` : v.label}</button>)}
        </div>
      </div>
      {problem && <p role="alert" className="error">{problem}</p>}
      {body}
    </section>
  );
}
