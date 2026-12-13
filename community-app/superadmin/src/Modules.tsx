import { useEffect, useState } from 'react';
import { loadCatalog, setModule, type Catalog } from './api';

const EXTRA_GROUPS: Record<string, string> = { group_switches: 'Group switches', menu: 'Menu' };

/** Every module switch from the catalog, in Admin's groups, with the same switch the community app uses. */
export function Modules() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const load = async () => {
    const r = await loadCatalog();
    if (!r.ok) return setProblem(r.message);
    setCatalog(r.value);
  };
  useEffect(() => { void load(); }, []);

  async function flip(id: string, on: boolean) {
    setPending(id); setProblem(null);
    const r = await setModule(id, on);
    setPending(null);
    if (!r.ok) return setProblem(r.message);
    await load();
  }

  if (!catalog) return problem ? <p role="alert" className="error">{problem}</p> : <p role="status" className="muted">Loading modules…</p>;
  const q = filter.trim().toLowerCase();
  const shown = catalog.modules.filter((m) => !q || m.id.includes(q) || m.label.toLowerCase().includes(q) || m.description.toLowerCase().includes(q));
  const groups = [...catalog.groups, ...Object.entries(EXTRA_GROUPS).map(([id, label]) => ({ id, label }))];

  return (
    <section>
      <div className="row">
        <h2>Modules</h2>
        <input aria-label="Filter modules" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <p className="muted">The same switches as Admin, Modules in the community app. Off hides a module; its data is kept.</p>
      {problem && <p role="alert" className="error">{problem}</p>}
      {groups.map((g) => {
        const items = shown.filter((m) => m.group === g.id);
        if (!items.length) return null;
        return (
          <div key={g.id} className="card">
            <h3>{g.label}</h3>
            <ul>
              {items.map((m) => (
                <li key={m.id}>
                  <div className="text">
                    <p className="label">{m.label} <code>{m.code}</code></p>
                    <p className="muted" id={`d-${m.id}`}>{m.description}</p>
                    <p className="muted small">Default: {m.defaultOn ? 'on' : 'off (opt-in)'}{m.set ? '' : ' · not set yet'}{m.needsSetup ? ' · needs setup' : ''}{m.on && !m.effective ? ' · has no effect while its parent is off' : ''}</p>
                  </div>
                  <label className="switch">
                    <input type="checkbox" role="switch" aria-label={m.label} aria-describedby={`d-${m.id}`} checked={m.on}
                      disabled={pending !== null} onChange={(e) => void flip(m.id, e.target.checked)} />
                    <span>{m.on ? 'On' : 'Off'}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
