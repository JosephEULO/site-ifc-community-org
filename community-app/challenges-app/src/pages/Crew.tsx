import React, { useEffect, useState } from 'react';
import { api, explain } from '../api/client';
import { useApi } from '../lib/hooks';
import { useSession } from '../session';
import { Avatar, Empty, Field, Modal, Pill, Section, useToast } from '../components/ui';
import { bytes, fmtWhen } from '../lib/format';
import type { Detail, Person } from '../api/types';

const LOCATIONS = ['Brooklyn', 'Manhattan', 'Queens', 'Bronx', 'Jersey City', 'Newark', 'Philadelphia', 'Remote'];

interface CrewTeam { id: string; name: string; location: string | null; gear: string | null; looking_for: string[]; open: boolean; lead: Person; size: number; entered: boolean; full: boolean }
interface CrewPerson { user_id: string; display_name: string; avatar_url: string | null; role: string; also: string | null; location: string | null; gear: string | null; full_window: boolean; note: string | null }

export function CrewUp({ d, goTeam }: { d: Detail; goTeam: () => void }) {
  const s = useSession(); const toast = useToast();
  const c = d.challenge; const b = c.brief; const solo = c.team_mode === 'solo';
  const { data } = useApi<{ teams: CrewTeam[]; people: CrewPerson[] }>(`/challenges/${c.slug}/crew`);
  const [view, setView] = useState<'teams' | 'people'>(solo ? 'people' : 'teams');
  const [role, setRole] = useState(''); const [loc, setLoc] = useState('');
  const [modal, setModal] = useState<null | 'post' | 'list' | { ask: CrewTeam } | { invite: CrewPerson }>(null);
  const roles = b.roles || [];
  const myLeadTeams = (d.me?.teams || []).filter(t => t.lead_user_id === d.me?.user_id && t.status === 'accepted');
  const mine = data?.people.find(p => p.user_id === s.me?.user_id);
  const need = (fn: () => void) => () => (s.me ? fn() : s.signIn());
  const closed = ['winners', 'archived'].includes(c.status);

  const teams = (data?.teams || []).filter(t => (!role || t.looking_for.includes(role)) && (!loc || t.location === loc));
  const people = (data?.people || []).filter(p => (!role || p.role === role) && (!loc || p.location === loc));
  const wanted = Object.entries((data?.teams || []).flatMap(t => t.looking_for).reduce((a: Record<string, number>, r) => ({ ...a, [r]: (a[r] || 0) + 1 }), {})).sort((a, z) => z[1] - a[1]).slice(0, 3);

  return (
    <Section eyebrow={solo ? 'Find a reader' : 'Find people, form a team'} title={b.crew_word || 'Crew Up'}
      sub={solo ? 'Ask for a reader or offer to read. Readers don’t enter.' : `Teams post the roles they still need. Anyone can list their role, gear and where they can work. Ask to join a team, or invite people to yours. You can crew on more than one team.`}
      aside={!closed && <div className="row-btns">
        {!solo && <button className="btn btn-gold btn-sm" onClick={need(() => setModal('post'))}>Post a {b.team_word || 'team'}</button>}
        <button className="btn btn-ghost btn-sm" onClick={need(() => setModal('list'))}>{mine ? 'Edit my listing' : 'List yourself'}</button>
      </div>}>
      {!solo && wanted.length > 0 && <p className="wanted"><span>Most wanted:</span>{wanted.map(([r]) => <b key={r}>{r}</b>)}</p>}
      <div className="filters">
        {!solo && <div className="chips" role="group" aria-label="Show">
          <button className="chip" aria-pressed={view === 'teams'} onClick={() => setView('teams')}>{(b.team_word ? b.team_word[0].toUpperCase() + b.team_word.slice(1) : 'Team') + 's'} looking</button>
          <button className="chip" aria-pressed={view === 'people'} onClick={() => setView('people')}>People available</button>
        </div>}
        <select id="crew-role" aria-label="Role" value={role} onChange={e => setRole(e.target.value)}><option value="">Any role</option>{roles.map(r => <option key={r}>{r}</option>)}</select>
        <select id="crew-loc" aria-label="Location" value={loc} onChange={e => setLoc(e.target.value)}><option value="">Anywhere</option>{LOCATIONS.map(r => <option key={r}>{r}</option>)}</select>
      </div>
      {!data && <Empty>Loading…</Empty>}
      {data && view === 'teams' && (teams.length ? (
        <div className="cards">
          {teams.map(t => {
            const onTeam = d.me?.teams.find(x => x.id === t.id);
            return (
              <article key={t.id} className="card">
                <div className="card-head"><Avatar name={t.name} /><div><b>{t.name}</b><span className="muted">{[t.location, `${t.size} on the team`, 'lead ' + t.lead.display_name].filter(Boolean).join(' · ')}</span></div></div>
                {t.looking_for.length > 0 && <p className="need">Needs {t.looking_for.map(r => <span key={r} className="tag">{r}</span>)}</p>}
                {t.gear && <p className="muted small">Brings: {t.gear}</p>}
                <div className="card-foot">
                  {onTeam ? <Pill tone={onTeam.status === 'accepted' ? 'ok' : 'gold'}>{onTeam.status === 'accepted' ? 'Your team' : onTeam.status === 'invited' ? 'Invited you' : 'You asked'}</Pill>
                    : t.full ? <Pill>Full</Pill> : !t.open ? <Pill>Not taking asks</Pill>
                    : !closed && <button className="btn btn-ghost btn-sm" onClick={need(() => setModal({ ask: t }))}>Ask to join</button>}
                  {onTeam?.status === 'invited' && <button className="btn btn-acc btn-sm" onClick={goTeam}>Answer invite</button>}
                </div>
              </article>
            );
          })}
        </div>
      ) : <Empty>No {b.team_word || 'team'}s match. Post one, or list yourself so teams can find you.</Empty>)}
      {data && view === 'people' && (people.length ? (
        <div className="cards">
          {people.map(p => (
            <article key={p.user_id} className="card">
              <div className="card-head"><Avatar name={p.display_name} url={p.avatar_url} /><div><b>{p.display_name}</b><span className="muted">{[p.role, p.also, p.location].filter(Boolean).join(' · ')}</span></div></div>
              <p className="muted small">{p.gear || 'No gear listed'}{p.full_window ? ' · free the whole window' : ''}</p>
              {p.note && <p className="small">{p.note}</p>}
              <div className="card-foot">
                {p.user_id === s.me?.user_id ? <><Pill tone="ok">Your listing</Pill><button className="btn btn-ghost btn-sm" onClick={async () => { try { await api(`/challenges/${c.slug}/listing/remove`, { body: {} }); toast('Listing removed.'); } catch (e) { toast(explain(e), 'err'); } }}>Remove</button></>
                  : !solo && myLeadTeams.length > 0 && !closed && <button className="btn btn-ghost btn-sm" onClick={() => setModal({ invite: p })}>Invite to my team</button>}
              </div>
            </article>
          ))}
        </div>
      ) : <Empty>Nobody matches yet.</Empty>)}

      {modal === 'post' && <PostTeam d={d} roles={roles} onClose={() => setModal(null)} onDone={goTeam} />}
      {modal === 'list' && <ListYourself d={d} roles={roles} mine={mine} onClose={() => setModal(null)} />}
      {modal && typeof modal === 'object' && 'ask' in modal && <AskJoin team={modal.ask} roles={modal.ask.looking_for.length ? modal.ask.looking_for : roles} onClose={() => setModal(null)} />}
      {modal && typeof modal === 'object' && 'invite' in modal && <InvitePerson person={modal.invite} teams={myLeadTeams} roles={roles} onClose={() => setModal(null)} />}
    </Section>
  );
}

function useSubmit(onClose: () => void) {
  const toast = useToast(); const [busy, setBusy] = useState(false);
  return { busy, run: async (fn: () => Promise<any>, msg: string) => { setBusy(true); try { await fn(); toast(msg); onClose(); } catch (e) { toast(explain(e), 'err'); } finally { setBusy(false); } } };
}

function RolePicker({ roles, value, onChange, multi }: { roles: string[]; value: string[]; onChange: (v: string[]) => void; multi?: boolean }) {
  return <div className="chips wrap-chips">{roles.map(r => <button type="button" key={r} className="chip" aria-pressed={value.includes(r)} onClick={() => onChange(multi ? (value.includes(r) ? value.filter(x => x !== r) : [...value, r]) : [r])}>{r}</button>)}</div>;
}

function PostTeam({ d, roles, onClose, onDone }: { d: Detail; roles: string[]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(''); const [locn, setLocn] = useState(''); const [gear, setGear] = useState(''); const [need, setNeed] = useState<string[]>([]);
  const { busy, run } = useSubmit(onClose);
  return (
    <Modal title={'Post a ' + (d.challenge.brief.team_word || 'team')} onClose={onClose}>
      <form className="form" onSubmit={e => { e.preventDefault(); run(() => api(`/challenges/${d.challenge.slug}/teams`, { body: { name, location: locn, gear, looking_for: need } }).then(onDone), `${name} is posted. You lead it.`); }}>
        <Field label="Name"><input id="team-name" required value={name} onChange={e => setName(e.target.value)} maxLength={60} /></Field>
        <Field label="Where you’ll work"><select id="team-loc" value={locn} onChange={e => setLocn(e.target.value)}><option value="">Pick one</option>{LOCATIONS.map(l => <option key={l}>{l}</option>)}</select></Field>
        <Field label="Gear or location you bring" hint="Optional"><input id="team-gear" value={gear} onChange={e => setGear(e.target.value)} maxLength={200} /></Field>
        <Field label="Roles you still need"><RolePicker roles={roles} value={need} onChange={setNeed} multi /></Field>
        <button className="btn btn-gold" disabled={busy}>Post</button>
      </form>
    </Modal>
  );
}

function ListYourself({ d, roles, mine, onClose }: { d: Detail; roles: string[]; mine?: CrewPerson; onClose: () => void }) {
  const [role, setRole] = useState<string[]>(mine ? [mine.role] : []); const [also, setAlso] = useState(mine?.also || ''); const [locn, setLocn] = useState(mine?.location || '');
  const [gear, setGear] = useState(mine?.gear || ''); const [full, setFull] = useState(!!mine?.full_window); const [note, setNote] = useState(mine?.note || '');
  const { busy, run } = useSubmit(onClose);
  return (
    <Modal title="List yourself" onClose={onClose}>
      <form className="form" onSubmit={e => { e.preventDefault(); run(() => api(`/challenges/${d.challenge.slug}/listing`, { body: { role: role[0], also, location: locn, gear, full_window: full, note } }), 'You’re listed. Teams can invite you now.'); }}>
        <Field label="Main role"><RolePicker roles={roles} value={role} onChange={setRole} /></Field>
        <Field label="Also" hint="Optional, like Boom op or Colorist"><input id="list-also" value={also} onChange={e => setAlso(e.target.value)} maxLength={80} /></Field>
        <Field label="Where you can work"><select id="list-loc" value={locn} onChange={e => setLocn(e.target.value)}><option value="">Pick one</option>{LOCATIONS.map(l => <option key={l}>{l}</option>)}</select></Field>
        <Field label="Gear you bring" hint="Optional"><input id="list-gear" value={gear} onChange={e => setGear(e.target.value)} maxLength={200} /></Field>
        <label className="check"><input id="list-full" type="checkbox" checked={full} onChange={e => setFull(e.target.checked)} /> I’m free the whole window</label>
        <Field label="A line about you" hint="Optional"><textarea id="list-note" value={note} onChange={e => setNote(e.target.value)} maxLength={400} rows={2} /></Field>
        <button className="btn btn-gold" disabled={busy || !role.length}>Save listing</button>
      </form>
    </Modal>
  );
}

function AskJoin({ team, roles, onClose }: { team: CrewTeam; roles: string[]; onClose: () => void }) {
  const [role, setRole] = useState<string[]>([]); const { busy, run } = useSubmit(onClose);
  return (
    <Modal title={'Ask to join ' + team.name} onClose={onClose}>
      <form className="form" onSubmit={e => { e.preventDefault(); run(() => api(`/teams/${team.id}/ask`, { body: { role: role[0] } }), `Asked ${team.lead.display_name} to add you.`); }}>
        <Field label="Role you’d take"><RolePicker roles={roles} value={role} onChange={setRole} /></Field>
        <p className="muted small">The team lead sees your ask in their team page and accepts or declines.</p>
        <button className="btn btn-gold" disabled={busy || !role.length}>Send ask</button>
      </form>
    </Modal>
  );
}

function InvitePerson({ person, teams, roles, onClose }: { person: CrewPerson; teams: { id: string; name: string }[]; roles: string[]; onClose: () => void }) {
  const [team, setTeam] = useState(teams[0]?.id || ''); const [role, setRole] = useState<string[]>([person.role]); const { busy, run } = useSubmit(onClose);
  return (
    <Modal title={'Invite ' + person.display_name} onClose={onClose}>
      <form className="form" onSubmit={e => { e.preventDefault(); run(() => api(`/teams/${team}/invite`, { body: { user_id: person.user_id, role: role[0] } }), `Invite sent to ${person.display_name}.`); }}>
        {teams.length > 1 && <Field label="Team"><select id="inv-team" value={team} onChange={e => setTeam(e.target.value)}>{teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>}
        <Field label="Role"><RolePicker roles={Array.from(new Set([person.role, ...roles]))} value={role} onChange={setRole} /></Field>
        <button className="btn btn-gold" disabled={busy}>Send invite</button>
      </form>
    </Modal>
  );
}

// ---------------- My team and the entry ----------------
export function MyTeam({ d }: { d: Detail }) {
  const s = useSession(); const toast = useToast();
  const c = d.challenge; const solo = c.team_mode === 'solo';
  const accepted = (d.me?.teams || []).filter(t => t.status === 'accepted');
  const [teamId, setTeamId] = useState<string | null>(accepted[0]?.id || null);
  useEffect(() => { if (!teamId || !accepted.find(t => t.id === teamId)) setTeamId(accepted[0]?.id || null); }, [accepted.map(t => t.id).join()]);
  if (!s.me) return <Section title={solo ? 'My ' + (c.brief.word || 'entry') : 'My team'}><Empty><button className="btn btn-gold" onClick={s.signIn}>Sign in</button> to see your team and your entry.</Empty></Section>;
  if (d.me?.judge) return <Section title="My team"><Empty>You judge this challenge, so you can’t enter it.</Empty></Section>;
  const invites = (d.me?.teams || []).filter(t => t.status === 'invited');
  const asked = (d.me?.teams || []).filter(t => t.status === 'requested');
  const answer = async (id: string, accept: boolean) => { try { await api(`/teams/${id}/respond`, { body: { accept } }); toast(accept ? 'You’re on the team.' : 'Invite declined.'); } catch (e) { toast(explain(e), 'err'); } };

  return (
    <>
      {invites.length > 0 && (
        <Section eyebrow="Waiting on you" title={`Invites (${invites.length})`}>
          <div className="cards">{invites.map(t => (
            <article key={t.id} className="card"><div className="card-head"><Avatar name={t.name} /><div><b>{t.name}</b><span className="muted">Invited you as {t.role}</span></div></div>
              <div className="card-foot"><button className="btn btn-acc btn-sm" onClick={() => answer(t.id, true)}>Accept</button><button className="btn btn-ghost btn-sm" onClick={() => answer(t.id, false)}>Decline</button></div></article>
          ))}</div>
        </Section>
      )}
      {asked.length > 0 && <p className="note">Waiting for an answer from {asked.map(t => t.name).join(', ')}.</p>}
      {!solo && d.modules.teams && (accepted.length ? (
        <>
          {accepted.length > 1 && <div className="chips" role="group" aria-label="Your teams">{accepted.map(t => <button key={t.id} className="chip" aria-pressed={teamId === t.id} onClick={() => setTeamId(t.id)}>{t.name}</button>)}</div>}
          {teamId && <TeamPanel teamId={teamId} d={d} />}
        </>
      ) : <Section title="My team"><Empty>You’re not on a team yet. Post one or ask to join one in {c.brief.crew_word || 'Crew Up'}.</Empty></Section>)}
      {d.modules.submissions && (solo || teamId) && <EntryPanel d={d} teamId={solo ? null : teamId} />}
    </>
  );
}

function TeamPanel({ teamId, d }: { teamId: string; d: Detail }) {
  const toast = useToast();
  const { data } = useApi<any>('/teams/' + teamId);
  const [q, setQ] = useState(''); const [found, setFound] = useState<Person[]>([]);
  useEffect(() => { if (q.length < 2) { setFound([]); return; } const t = setTimeout(() => api('/members?q=' + encodeURIComponent(q)).then(r => setFound(r.members)).catch(() => setFound([])), 250); return () => clearTimeout(t); }, [q]);
  if (!data) return <Empty>Loading team…</Empty>;
  const t = data.team; const lead = data.i_am_lead;
  const act = async (fn: () => Promise<any>, msg: string) => { try { await fn(); toast(msg); } catch (e) { toast(explain(e), 'err'); } };
  return (
    <Section eyebrow="Only your team sees this" title={t.name} sub={[t.location, lead ? 'captain: you' : null, t.open ? 'taking asks' : 'not taking asks'].filter(Boolean).join(' · ')}
      aside={lead && <button className="btn btn-ghost btn-sm" onClick={() => act(() => api('/teams/' + t.id, { body: { open: !t.open } }), t.open ? 'Team closed to asks.' : 'Team open to asks.')}>{t.open ? 'Stop taking asks' : 'Take asks again'}</button>}>
      <ul className="roster">
        {data.roster.map((r: any) => (
          <li key={r.user_id} className={'roster-row ' + r.status}>
            <Avatar name={r.display_name} url={r.avatar_url} /><div><b>{r.display_name}{r.user_id === t.lead_user_id ? ' · lead' : ''}</b><span className="muted">{r.role}</span></div>
            {r.status === 'accepted' && <Pill tone="ok">Confirmed</Pill>}
            {r.status === 'invited' && <Pill tone="gold">Invited</Pill>}
            {r.status === 'requested' && (lead
              ? <span className="row-btns"><button className="btn btn-acc btn-sm" onClick={() => act(() => api(`/teams/${t.id}/respond`, { body: { user_id: r.user_id, accept: true } }), `${r.display_name} is on the team.`)}>Accept ask</button><button className="btn btn-ghost btn-sm" onClick={() => act(() => api(`/teams/${t.id}/respond`, { body: { user_id: r.user_id, accept: false } }), 'Ask declined.')}>Decline</button></span>
              : <Pill tone="gold">Asked to join</Pill>)}
          </li>
        ))}
        {t.looking_for.map((r: string) => <li key={'open-' + r} className="roster-row open"><span className="avatar ghost">+</span><div><b>{r}</b><span className="muted">Open role, posted in {d.challenge.brief.crew_word || 'Crew Up'}</span></div><Pill>Open</Pill></li>)}
      </ul>
      {lead && (
        <div className="invite-box">
          <Field label="Invite someone" hint="Search members who have used Challenges"><input id="inv-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Name" /></Field>
          {found.length > 0 && <ul className="found">{found.map(p => <li key={p.user_id}><Avatar name={p.display_name} url={p.avatar_url} size={28} /><span>{p.display_name}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => act(() => api(`/teams/${t.id}/invite`, { body: { user_id: p.user_id, role: 'Crew' } }), `Invite sent to ${p.display_name}.`).then(() => setQ(''))}>Invite</button></li>)}</ul>}
        </div>
      )}
    </Section>
  );
}

const STATUS_PILL: Record<string, [string, any]> = { draft: ['Draft', 'muted'], submitted: ['Submitted', 'ok'], late: ['Submitted late', 'warn'], selected: ['Selected · locked', 'gold'], disqualified: ['Disqualified', 'warn'] };

function EntryPanel({ d, teamId }: { d: Detail; teamId: string | null }) {
  const toast = useToast();
  const c = d.challenge; const b = c.brief; const w = d.windows;
  const { data } = useApi<any>(`/challenges/${c.slug}/entry`);
  const e = data?.entry;
  const [form, setForm] = useState<any>({ title: '', logline: '', notes: '', ai_disclosure: '', fields: {} });
  const [ticks, setTicks] = useState<boolean[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) { setForm({ title: e?.title || '', logline: e?.logline || '', notes: e?.notes || '', ai_disclosure: e?.ai_disclosure || '', fields: e?.fields || {} }); setTicks((b.checks || []).map(() => !!e?.attestations)); } }, [data]);
  if (!data) return <Empty>Loading your entry…</Empty>;
  const locked = e?.locked;
  const detailsOnly = !w.uploadOpen && e && (e.status === 'submitted' || e.status === 'late') && !locked;
  const canEdit = !locked && (w.uploadOpen || detailsOnly);
  const deadline = d.dates.find(x => x.stage === 'upload');
  const set = (k: string, v: string) => setForm((f: any) => ({ ...f, [k]: v }));
  const setField = (k: string, v: string) => setForm((f: any) => ({ ...f, fields: { ...f.fields, [k]: v } }));
  async function save(submit: boolean) {
    setBusy(true);
    try {
      const r = await api(`/challenges/${c.slug}/entry`, { body: { ...form, team_id: teamId, submit, attestations: ticks } });
      toast(submit ? (r.status === 'late' ? 'Submitted, marked late. Late entries screen but can’t win jury awards.' : `Submitted. ${form.title} goes to the jury.`) : r.details_only ? 'Details saved.' : 'Draft saved.');
    } catch (err) { toast(explain(err), 'err'); } finally { setBusy(false); }
  }
  return (
    <Section eyebrow={deadline ? 'Upload deadline ' + fmtWhen(deadline.at) : 'Your entry'} title={'Your ' + (b.word || 'entry')}
      sub={w.uploadOpen ? 'You can replace files and edit until the deadline. Details stay editable after that until your entry is selected.'
        : detailsOnly ? 'Uploads are closed. You can still fix the title, logline and details until your entry is selected.'
        : locked ? 'Your entry was selected, so it’s locked.' : e ? 'This entry can’t be changed now.' : `Opens at kickoff${d.dates.find(x => x.stage === 'kickoff') ? ', ' + fmtWhen(d.dates.find(x => x.stage === 'kickoff')!.at) : ''}.`}
      aside={e && <Pill tone={STATUS_PILL[e.status]?.[1]}>{STATUS_PILL[e.status]?.[0] || e.status}</Pill>}>
      {b.checklist && <details className="checklist"><summary>Before the deadline</summary><ul>{b.checklist.map(x => <li key={x}>{x}</li>)}</ul></details>}
      <form className="form entry" onSubmit={ev => { ev.preventDefault(); save(true); }}>
        <fieldset disabled={!canEdit || busy}>
          <Field label="Title"><input id="entry-title" value={form.title} onChange={ev => set('title', ev.target.value)} maxLength={120} required /></Field>
          <Field label="Logline"><textarea id="entry-logline" value={form.logline} onChange={ev => set('logline', ev.target.value)} maxLength={400} rows={2} /></Field>
          <div className="grid2">{(b.entry_fields || []).map(f => <Field key={f.key} label={f.label}><input id={'entry-f-' + f.key} value={form.fields[f.key] || ''} placeholder={f.hint} onChange={ev => setField(f.key, ev.target.value)} maxLength={300} /></Field>)}</div>
          <Field label="Notes for the judges" hint="Optional"><textarea id="entry-notes" value={form.notes} onChange={ev => set('notes', ev.target.value)} maxLength={1000} rows={2} /></Field>
          {b.ai_question && <Field label={b.ai_question}><select id="entry-ai" value={form.ai_disclosure} onChange={ev => set('ai_disclosure', ev.target.value)}><option value="">Pick one</option>{(b.ai_options || []).map(o => <option key={o}>{o}</option>)}</select></Field>}
        </fieldset>
        {e && d.modules.file_uploads && <Uploads d={d} entry={e} uploads={data.uploads} />}
        {!e && d.modules.file_uploads && w.uploadOpen && <p className="note">Save a draft first, then add your files.</p>}
        {w.uploadOpen && !locked && e?.status !== 'submitted' && e?.status !== 'late' && (
          <fieldset className="checks" disabled={busy}>
            {(b.checks || []).map((x, i) => <label key={i} className="check"><input id={'entry-check-' + i} type="checkbox" checked={!!ticks[i]} onChange={ev => setTicks(t => t.map((v, j) => j === i ? ev.target.checked : v))} /> {x}</label>)}
            {b.rights && <p className="muted small">{b.rights}</p>}
          </fieldset>
        )}
        {canEdit && (
          <div className="row-btns">
            {w.uploadOpen && e?.status !== 'submitted' && e?.status !== 'late' && <button className="btn btn-acc" disabled={busy || !form.title || (b.checks || []).some((_, i) => !ticks[i])}>Submit {b.word || 'entry'}</button>}
            <button type="button" className="btn btn-ghost" disabled={busy || !form.title} onClick={() => save(false)}>{detailsOnly || e?.status === 'submitted' || e?.status === 'late' ? 'Save changes' : 'Save draft'}</button>
          </div>
        )}
      </form>
      {data.feedback?.length > 0 && (
        <div className="feedback"><h3 className="h3">Feedback from the jury</h3>{data.feedback.map((f: any, i: number) => <blockquote key={i}>{f.body}</blockquote>)}<p className="muted small">Scores stay private. This challenge shares written feedback after winners.</p></div>
      )}
    </Section>
  );
}

function Uploads({ d, entry, uploads }: { d: Detail; entry: any; uploads: any[] }) {
  const toast = useToast();
  const [progress, setProgress] = useState<Record<string, number>>({});
  const kinds = d.challenge.brief.uploads || [{ kind: 'film', label: 'File', main: true }];
  async function send(kind: string, file: File) {
    try {
      const u = await api(`/entries/${entry.id}/uploads`, { body: { kind, filename: file.name, bytes: file.size, mime: file.type } });
      const parts: any[] = [];
      for (let n = 1; n <= u.parts; n++) {
        const blob = file.slice((n - 1) * u.part_bytes, n * u.part_bytes);
        const r = await api(`/uploads/${u.upload_id}/parts/${n}`, { method: 'PUT', raw: blob });
        parts.push(r.part); setProgress(p => ({ ...p, [kind]: Math.round(n / u.parts * 100) }));
      }
      await api(`/uploads/${u.upload_id}/complete`, { body: { parts } });
      toast(`${file.name} uploaded.`);
    } catch (e) { toast(explain(e), 'err'); } finally { setProgress(p => { const x = { ...p }; delete x[kind]; return x; }); }
  }
  return (
    <div className="uploads">
      {kinds.map(k => {
        const have = uploads.filter(u => u.kind === k.kind && u.status === 'done');
        return (
          <div key={k.kind} className={'drop' + (k.main ? ' main' : '')}>
            <div><b>{k.label}</b><span className="muted small">{k.hint}</span>
              {have.map(u => <span key={u.id} className="file-ok">✓ {u.filename} · {bytes(u.bytes)}{u.private ? ' · private' : ''}</span>)}</div>
            {progress[k.kind] !== undefined ? <span className="mono">{progress[k.kind]}%</span>
              : d.windows.uploadOpen && !entry.locked && <label className="btn btn-ghost btn-sm file-btn">{have.length ? 'Replace' : 'Choose file'}<input id={'up-' + k.kind} type="file" onChange={ev => { const f = ev.target.files?.[0]; if (f) send(k.kind, f); ev.target.value = ''; }} /></label>}
          </div>
        );
      })}
    </div>
  );
}
