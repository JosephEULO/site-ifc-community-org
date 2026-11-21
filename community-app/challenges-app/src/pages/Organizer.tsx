import React, { useEffect, useState } from 'react';
import { api, explain } from '../api/client';
import { useApi } from '../lib/hooks';
import { useSession } from '../session';
import { Avatar, Empty, Field, Pill, Section, useToast } from '../components/ui';
import { STATUS_LABEL } from '../lib/format';
import type { Person } from '../api/types';

const STATUSES = ['draft', 'signup', 'live', 'judging', 'winners', 'archived'];

export function OrganizerPage() {
  const s = useSession();
  const list = useApi<{ challenges: any[] }>(s.isOrganizer ? '/admin/challenges' : null).data;
  const [slug, setSlug] = useState<string | null>(null);
  useEffect(() => { if (list && !slug) setSlug(list.challenges.find(c => c.slug === 'cold-open-72')?.slug || list.challenges[0]?.slug || null); }, [list]);
  if (!s.me) return <div className="wrap"><Section title="Organizer"><Empty><button className="btn btn-gold" onClick={s.signIn}>Sign in</button> as an organizer.</Empty></Section></div>;
  if (!s.isOrganizer) return <div className="wrap"><Section title="Organizer"><Empty>Only organizers (Super Admin) can open this page.</Empty></Section></div>;
  return (
    <div className="wrap">
      <Modules />
      <Section eyebrow="Run a challenge" title="Challenge settings"
        aside={list && <select id="org-pick" aria-label="Challenge" value={slug || ''} onChange={e => setSlug(e.target.value)}>{list.challenges.map(c => <option key={c.slug} value={c.slug}>{c.title} · {STATUS_LABEL[c.status]}</option>)}</select>}>
        {slug ? <ChallengeAdmin slug={slug} /> : <Empty>Loading…</Empty>}
      </Section>
      <CreateChallenge onMade={setSlug} />
    </div>
  );
}

function Modules() {
  const toast = useToast();
  const { data } = useApi<{ modules: { key: string; name: string; about: string; enabled: boolean }[] }>('/modules');
  const flip = async (key: string, enabled: boolean) => { try { await api('/admin/modules', { body: { key, enabled } }); toast(`${enabled ? 'Switched on' : 'Switched off'}.`); } catch (e) { toast(explain(e), 'err'); } };
  return (
    <Section eyebrow="Everything is a module" title="Modules" sub="Each part of Challenges beyond the pages and the rules has its own switch. In the real database every switch starts off. This preview starts with the main ones on.">
      <ul className="mods">
        {data?.modules.map(m => (
          <li key={m.key} className={'mod' + (m.enabled ? ' on' : '')}>
            <div><b>{m.name}</b><span className="muted small">{m.about}</span></div>
            <button role="switch" aria-checked={m.enabled} className="switch" onClick={() => flip(m.key, !m.enabled)}><span className="sr">{m.name}</span></button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ChallengeAdmin({ slug }: { slug: string }) {
  const toast = useToast();
  const { data } = useApi<any>('/admin/challenges/' + slug);
  const [q, setQ] = useState(''); const [found, setFound] = useState<Person[]>([]);
  const [award, setAward] = useState({ entry_id: '', name: '', tier: 'gold', style: 'classic' });
  useEffect(() => { if (q.length < 2) { setFound([]); return; } const t = setTimeout(() => api('/members?q=' + encodeURIComponent(q)).then(r => setFound(r.members)).catch(() => setFound([])), 250); return () => clearTimeout(t); }, [q]);
  if (!data) return <Empty>Loading…</Empty>;
  const c = data.challenge;
  const act = async (fn: () => Promise<any>, msg: string) => { try { await fn(); toast(msg); } catch (e) { toast(explain(e), 'err'); } };
  const set = (body: any, msg: string) => act(() => api(`/admin/challenges/${slug}/settings`, { body }), msg);
  return (
    <div className="admin">
      <div className="admin-row">
        <Field label="Stage"><select id="adm-status" value={c.status} onChange={e => set({ status: e.target.value }, 'Stage changed.')}>{STATUSES.map(x => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}</select></Field>
        <Field label="Votes per member"><input id="adm-votes" type="number" min={1} max={10} value={c.votes_per_member} onChange={e => set({ votes_per_member: Number(e.target.value) }, 'Saved.')} /></Field>
        <label className="check big"><input id="adm-fb" type="checkbox" checked={c.feedback_shared} onChange={e => set({ feedback_shared: e.target.checked }, e.target.checked ? 'Written feedback will go to entrants after winners.' : 'Written feedback stays private.')} /> Share judges’ written feedback with entrants after winners. Scores stay private either way.</label>
        <a className="btn btn-ghost btn-sm" href={'#c-' + slug}>Open the page</a>
      </div>

      <h3 className="h3">Judges</h3>
      <ul className="found">{data.judges.map((j: any) => <li key={j.user_id}><Avatar name={j.display_name} url={j.avatar_url} size={28} /><span>{j.display_name}{j.lead ? ' · lead juror' : ''}</span><button className="btn btn-ghost btn-sm" onClick={() => act(() => api(`/admin/challenges/${slug}/judges`, { body: { user_id: j.user_id, remove: true } }), 'Judge removed.')}>Remove</button></li>)}</ul>
      <Field label="Add a judge" hint="A judge can’t enter the challenge they judge"><input id="adm-judge" value={q} onChange={e => setQ(e.target.value)} placeholder="Name" /></Field>
      {found.length > 0 && <ul className="found">{found.map(p => <li key={p.user_id}><Avatar name={p.display_name} size={28} /><span>{p.display_name}</span><button className="btn btn-ghost btn-sm" onClick={() => act(() => api(`/admin/challenges/${slug}/judges`, { body: { user_id: p.user_id } }), `${p.display_name} judges this challenge.`).then(() => setQ(''))}>Add</button></li>)}</ul>}

      <h3 className="h3">Entries and scores</h3>
      {data.entries.length ? (
        <div className="table-wrap"><table className="tbl">
          <thead><tr><th>Entry</th><th>By</th><th>Status</th><th className="num">Avg score</th><th className="num">Scored</th><th className="num">Votes</th><th /></tr></thead>
          <tbody>{data.entries.map((e: any) => (
            <tr key={e.id}><td><b>{e.title}</b></td><td>{e.team_name || e.by_name}</td><td><Pill tone={e.status === 'selected' ? 'gold' : e.status === 'late' ? 'warn' : e.status === 'draft' ? 'muted' : 'ok'}>{e.status}</Pill></td>
              <td className="num">{e.avg_total ?? '–'}</td><td className="num">{e.scored}</td><td className="num">{e.votes}</td>
              <td>{e.status !== 'draft' && <button className="btn btn-ghost btn-sm" onClick={() => act(() => api(`/admin/challenges/${slug}/select`, { body: { entry_id: e.id, selected: e.status !== 'selected' } }), e.status === 'selected' ? 'Unselected and unlocked.' : 'Selected and locked.')}>{e.status === 'selected' ? 'Unselect' : 'Select'}</button>}</td></tr>
          ))}</tbody>
        </table></div>
      ) : <Empty>No entries yet.</Empty>}

      <h3 className="h3">Awards</h3>
      <ul className="found">{data.awards.map((a: any) => <li key={a.id}><span className={'tier tier-' + a.tier}>{a.tier}</span><span>{a.name} · {data.entries.find((e: any) => e.id === a.entry_id)?.title}{a.announced_at ? ' · announced' : ''}</span>
        <button className="btn btn-ghost btn-sm" onClick={() => act(() => api(`/admin/challenges/${slug}/awards`, { body: { remove: true, award_id: a.id } }), 'Award removed.')}>Remove</button></li>)}</ul>
      <form className="admin-row" onSubmit={e => { e.preventDefault(); act(() => api(`/admin/challenges/${slug}/awards`, { body: award }), 'Award added.').then(() => setAward({ ...award, name: '' })); }}>
        <Field label="Entry"><select id="aw-entry" value={award.entry_id} onChange={e => setAward({ ...award, entry_id: e.target.value })} required><option value="">Pick one</option>{data.entries.filter((e: any) => e.status !== 'draft').map((e: any) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></Field>
        <Field label="Award name"><input id="aw-name" value={award.name} onChange={e => setAward({ ...award, name: e.target.value })} placeholder="Best Directing" required /></Field>
        <Field label="Tier"><select id="aw-tier" value={award.tier} onChange={e => setAward({ ...award, tier: e.target.value })}><option value="gold">Gold</option><option value="silver">Silver</option><option value="bronze">Bronze</option></select></Field>
        <Field label="Laurel"><select id="aw-style" value={award.style} onChange={e => setAward({ ...award, style: e.target.value })}><option value="classic">Classic</option><option value="crest">Crest (top prize)</option></select></Field>
        <button className="btn btn-ghost">Add award</button>
      </form>
      <p><button className="btn btn-gold" onClick={() => act(() => api(`/admin/challenges/${slug}/announce`, { body: {} }), 'Winners announced.')}>Announce winners</button> <span className="muted small">Moves the challenge to Winners{c.feedback_shared ? ' and sends written feedback to entrants' : ''}.</span></p>
    </div>
  );
}

function CreateChallenge({ onMade }: { onMade: (slug: string) => void }) {
  const toast = useToast();
  const [f, setF] = useState({ kind: 'film', title: '', team_mode: 'team', tagline: '' });
  const [dates, setDates] = useState<string[]>(['', '', '', '', '', '']);
  const [crit, setCrit] = useState<{ label: string; weight: number }[]>([{ label: 'Story', weight: 40 }, { label: 'Craft', weight: 35 }, { label: 'Use of required elements', weight: 25 }]);
  const labels = ['Sign up opens', 'Kickoff', 'Making', 'Upload deadline', 'Screening', 'Winners'];
  const sum = crit.reduce((s, k) => s + Number(k.weight || 0), 0);
  async function make(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = await api('/admin/challenges', { body: { ...f, brief: { tagline: f.tagline, lede: f.tagline }, criteria: crit,
        dates: dates.map((d, i) => d ? { stage: ['signup', 'kickoff', 'make', 'upload', 'screen', 'winners'][i], label: labels[i], at: new Date(d).toISOString() } : null).filter(Boolean) } });
      toast(`${f.title} is made as a hidden draft.`); onMade(r.slug);
    } catch (err) { toast(explain(err), 'err'); }
  }
  return (
    <Section eyebrow="New" title="Create a challenge" sub="It starts as a hidden draft. Set it to Sign up open when it’s ready.">
      <form className="form" onSubmit={make}>
        <div className="grid2">
          <Field label="Kind"><select id="new-kind" value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })}><option value="film">Film</option><option value="script">Script</option><option value="actor">Actor</option><option value="craft">Craft</option></select></Field>
          <Field label="Teams"><select id="new-mode" value={f.team_mode} onChange={e => setF({ ...f, team_mode: e.target.value })}><option value="team">Teams</option><option value="duo">Solo or duo</option><option value="solo">Solo only</option></select></Field>
        </div>
        <Field label="Title"><input id="new-title" value={f.title} onChange={e => setF({ ...f, title: e.target.value })} required maxLength={120} /></Field>
        <Field label="One-line pitch"><input id="new-tag" value={f.tagline} onChange={e => setF({ ...f, tagline: e.target.value })} maxLength={200} /></Field>
        <div className="grid3">{labels.map((l, i) => <Field key={l} label={l + ' (your time)'}><input id={'new-d' + i} type="datetime-local" value={dates[i]} onChange={e => setDates(d => d.map((x, j) => j === i ? e.target.value : x))} /></Field>)}</div>
        <h3 className="h3">Scorecard <span className={sum === 100 ? 'muted' : 'warn-text'}>· weights add up to {sum}</span></h3>
        {crit.map((k, i) => (
          <div key={i} className="crit-edit">
            <input id={'crit-l' + i} aria-label="Criterion" value={k.label} onChange={e => setCrit(c => c.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
            <input id={'crit-w' + i} aria-label="Weight" type="number" min={0} max={100} value={k.weight} onChange={e => setCrit(c => c.map((x, j) => j === i ? { ...x, weight: Number(e.target.value) } : x))} />
            <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setCrit(c => c.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <div className="row-btns"><button type="button" className="btn btn-ghost btn-sm" onClick={() => setCrit(c => [...c, { label: '', weight: 0 }])}>Add a line</button><button className="btn btn-gold" disabled={sum !== 100 || !f.title}>Create draft</button></div>
      </form>
    </Section>
  );
}
