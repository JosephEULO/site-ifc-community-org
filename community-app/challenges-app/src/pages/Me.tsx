import React from 'react';
import { api, explain } from '../api/client';
import { useApi } from '../lib/hooks';
import { useSession } from '../session';
import { Avatar, Empty, Pill, Section, useToast } from '../components/ui';
import { STATUS_LABEL } from '../lib/format';

export function MePage() {
  const s = useSession(); const toast = useToast();
  const { data } = useApi<any>(s.me ? '/me/overview' : null);
  if (!s.me) return <div className="wrap"><Section title="My challenges"><Empty><button className="btn btn-gold" onClick={s.signIn}>Sign in</button> to see your challenges, teams and invites.</Empty></Section></div>;
  if (!data) return <div className="wrap"><Empty>Loading…</Empty></div>;
  const act = async (fn: () => Promise<any>, msg: string) => { try { await fn(); toast(msg); } catch (e) { toast(explain(e), 'err'); } };
  const invites = data.teams.filter((t: any) => t.status === 'invited');
  return (
    <div className="wrap">
      <Section eyebrow={s.me.display_name} title="My challenges" sub="Everything you’ve signed up for, the teams you’re on, and what’s waiting on you.">
        {(invites.length > 0 || data.asks.length > 0) && (
          <div className="cards">
            {invites.map((t: any) => (
              <article key={t.id} className="card"><div className="card-head"><Avatar name={t.name} /><div><b>{t.name} invited you</b><span className="muted">{t.role} · {t.challenge_title}</span></div></div>
                <div className="card-foot"><button className="btn btn-acc btn-sm" onClick={() => act(() => api(`/teams/${t.id}/respond`, { body: { accept: true } }), 'You’re on the team.')}>Accept</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => act(() => api(`/teams/${t.id}/respond`, { body: { accept: false } }), 'Invite declined.')}>Decline</button></div></article>
            ))}
            {data.asks.map((a: any) => (
              <article key={a.team_id + a.user_id} className="card"><div className="card-head"><Avatar name={a.display_name} url={a.avatar_url} /><div><b>{a.display_name} asked to join</b><span className="muted">{a.role} · {a.team_name}</span></div></div>
                <div className="card-foot"><button className="btn btn-acc btn-sm" onClick={() => act(() => api(`/teams/${a.team_id}/respond`, { body: { user_id: a.user_id, accept: true } }), `${a.display_name} is on the team.`)}>Accept</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => act(() => api(`/teams/${a.team_id}/respond`, { body: { user_id: a.user_id, accept: false } }), 'Ask declined.')}>Decline</button></div></article>
            ))}
          </div>
        )}
        <h3 className="h3">Signed up</h3>
        {data.registrations.length ? <ul className="rows">{data.registrations.map((r: any) => (
          <li key={r.slug} className="row"><span className="row-mark">{r.kind[0].toUpperCase()}</span><div className="row-name"><b>{r.title}</b><span>As {r.role}</span></div><Pill>{STATUS_LABEL[r.status]}</Pill><span /><a className="btn btn-ghost btn-sm" href={'#c-' + r.slug}>Open</a></li>
        ))}</ul> : <Empty>You haven’t signed up for a challenge yet. <a href="#film">Find one</a>.</Empty>}
        <h3 className="h3">My teams</h3>
        {data.teams.filter((t: any) => t.status === 'accepted').length ? <ul className="rows">{data.teams.filter((t: any) => t.status === 'accepted').map((t: any) => (
          <li key={t.id} className="row"><Avatar name={t.name} size={32} /><div className="row-name"><b>{t.name}</b><span>{t.role}{t.is_lead ? ' · lead' : ''} · {t.challenge_title}</span></div><span /><span /><a className="btn btn-ghost btn-sm" href={'#c-' + t.slug}>Open</a></li>
        ))}</ul> : <Empty>No teams yet.</Empty>}
        <h3 className="h3">My entries</h3>
        {data.entries.length ? <ul className="rows">{data.entries.map((e: any) => (
          <li key={e.id} className="row"><span className="row-mark">★</span><div className="row-name"><b>{e.title}</b><span>{e.challenge_title}</span></div><Pill tone={e.status === 'draft' ? 'muted' : e.status === 'selected' ? 'gold' : 'ok'}>{e.status}</Pill><span /><a className="btn btn-ghost btn-sm" href={'#c-' + e.slug}>Open</a></li>
        ))}</ul> : <Empty>No entries yet.</Empty>}
      </Section>
    </div>
  );
}
