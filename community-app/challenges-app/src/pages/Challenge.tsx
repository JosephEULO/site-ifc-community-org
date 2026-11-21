import React, { useEffect, useState } from 'react';
import { api, explain } from '../api/client';
import { useApi, useNow } from '../lib/hooks';
import { useSession } from '../session';
import { Countdown, Empty, Laurel, Modal, Pill, Section, useToast } from '../components/ui';
import { KIND_LABEL, STATUS_LABEL, fmtWhen } from '../lib/format';
import { CrewUp, MyTeam } from './Crew';
import { Screening, Judging } from './Judge';
import type { Detail } from '../api/types';

type Tab = 'brief' | 'timeline' | 'crew' | 'team' | 'screening' | 'judging' | 'winners';

export function ChallengePage({ slug }: { slug: string }) {
  const s = useSession();
  const now = useNow(1000, s.now);
  const toast = useToast();
  const { data, error } = useApi<Detail>('/challenges/' + encodeURIComponent(slug));
  const [tab, setTab] = useState<Tab>('brief');
  useEffect(() => setTab('brief'), [slug]);
  if (error) return <div className="wrap"><Section title="Challenge not found"><Empty>This challenge doesn’t exist or isn’t public yet. <a href="#film">Back to Film Challenges</a></Empty></Section></div>;
  if (!data) return <div className="wrap"><Empty>Loading…</Empty></div>;
  const { challenge: c, windows: w, modules: m, me, stats, dates } = data;
  const b = c.brief;
  const solo = c.team_mode === 'solo';
  const word = b.word || 'entry';
  const next = dates.filter(d => Date.parse(d.at) > now).sort((a, z) => Date.parse(a.at) - Date.parse(z.at))[0];

  const tabs: [Tab, string, boolean][] = [
    ['brief', 'Brief and rules', true],
    ['timeline', 'Timeline', dates.length > 0],
    ['crew', b.crew_word || 'Crew Up', m.crew_up && c.status !== 'archived'],
    ['team', solo ? 'My ' + word : 'My team', (m.teams || m.submissions) && c.status !== 'archived'],
    ['screening', 'Screening', m.screening || m.audience_award],
    ['judging', 'Judging', m.judging && !!me && (me.judge || me.organizer)],
    ['winners', 'Winners', m.awards],
  ];

  async function signUp() {
    if (!s.me) return s.signIn();
    try { await api(`/challenges/${c.slug}/register`, { body: { role: 'entrant' } }); toast(`You’re signed up for ${c.title}.`); }
    catch (e) { toast(explain(e), 'err'); }
  }

  let cta: React.ReactNode = null;
  if (w.winnersOut && m.awards) cta = <button className="btn btn-acc btn-lg" onClick={() => setTab('winners')}>See the winners</button>;
  else if (c.status === 'judging' && m.audience_award) cta = <button className="btn btn-acc btn-lg" onClick={() => setTab('screening')}>Vote for the Audience Award</button>;
  else if (w.uploadOpen && m.submissions) cta = <button className="btn btn-acc btn-lg" onClick={() => setTab('team')}>{solo ? 'Send your ' + word : 'Open my team'}</button>;
  else if (w.signupOpen && m.signup) cta = me?.registered
    ? <button className="btn btn-acc btn-lg" onClick={() => setTab(m.crew_up ? 'crew' : 'brief')}>{me.role === 'crew' ? 'You’re listed · find a team' : 'You’re signed up · ' + (solo ? 'read the brief' : 'find a crew')}</button>
    : <button className="btn btn-acc btn-lg" onClick={signUp}>{solo ? 'Sign up' : 'Sign up your team'}</button>;

  return (
    <div className="ch" style={{ ['--acc' as any]: c.accent || 'var(--gold)' }}>
      <section className="ch-hero">
        <div className="wrap ch-hero-in">
          <div className="ch-main">
            <div className="crumbs"><a href={'#' + c.kind}>{KIND_LABEL[c.kind]}</a> <span>/</span> <Pill tone={c.status === 'signup' ? 'gold' : c.status === 'live' || c.status === 'judging' ? 'live' : 'muted'}>{STATUS_LABEL[c.status]}</Pill></div>
            <div className="eyebrow acc">{b.season || KIND_LABEL[c.kind]}</div>
            <h1 className="ch-title" style={b.font ? { fontFamily: b.font } : undefined}>{c.title}</h1>
            <p className="ch-lede">{b.lede || b.tagline}</p>
            <ul className="stats">
              {b.stats ? b.stats.map(([v, l]) => <li key={l}><b>{v}</b><span>{l}</span></li>) : <>
                <li><b>{stats.signed_up}</b><span>signed up</span></li>
                {!solo && <li><b>{stats.teams}</b><span>{(b.team_word || 'team') + 's'} formed</span></li>}
                <li><b>{stats.looking}</b><span>{solo ? 'readers available' : 'looking for a ' + (b.team_word || 'team')}</span></li>
              </>}
            </ul>
            <div className="ctas">{cta}<button className="btn btn-ghost btn-lg" onClick={() => setTab('brief')}>Read the rules</button></div>
            {me?.judge && <p className="note">You judge this challenge, so you can’t enter it. Your scorecards are under Judging.</p>}
          </div>
          <aside className="ch-side">
            {next && <Countdown to={Date.parse(next.at)} now={now} label={`${next.label} · ${fmtWhen(next.at)}`} />}
            {b.sealed && b.sealed.length > 0 && m.prompt_reveal && <Prompt sealed={b.sealed} revealed={w.promptRevealed} kickoff={dates.find(d => d.stage === 'kickoff')?.at} note={b.seal_note} />}
            {b.sealed && b.sealed.length > 0 && !m.prompt_reveal && <Prompt sealed={b.sealed} revealed={true} />}
          </aside>
        </div>
      </section>

      <nav className="tabs wrap" aria-label="Challenge sections">
        {tabs.filter(t => t[2]).map(([k, l]) => <button key={k} className={'tab' + (tab === k ? ' on' : '')} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{l}</button>)}
      </nav>

      <div className="wrap">
        {tab === 'brief' && <Brief d={data} />}
        {tab === 'timeline' && <Timeline d={data} now={now} />}
        {tab === 'crew' && <CrewUp d={data} goTeam={() => setTab('team')} />}
        {tab === 'team' && <MyTeam d={data} />}
        {tab === 'screening' && <Screening d={data} />}
        {tab === 'judging' && <Judging d={data} />}
        {tab === 'winners' && <Winners d={data} />}
      </div>
    </div>
  );
}

function Prompt({ sealed, revealed, kickoff, note }: { sealed: { k: string; v: string | null; sealed?: boolean }[]; revealed: boolean; kickoff?: string; note?: string }) {
  return (
    <div className={'prompt' + (revealed ? ' open' : '')}>
      <div className="prompt-head"><span className="mono">Roll 01 · Take 01</span><Pill tone={revealed ? 'live' : 'muted'}>{revealed ? 'Prompt revealed' : 'Prompt sealed'}</Pill></div>
      <dl>{sealed.map(x => <div key={x.k} className="prompt-row"><dt>{x.k}</dt><dd>{x.v ?? <span className="sealed">Sealed</span>}</dd></div>)}</dl>
      {!revealed && <p className="prompt-note">{note || (kickoff ? `Revealed live at kickoff, ${fmtWhen(kickoff)}.` : 'Revealed at kickoff.')}</p>}
    </div>
  );
}

function Brief({ d }: { d: Detail }) {
  const { challenge: c, modules: m } = d; const b = c.brief;
  const [drawn, setDrawn] = useState<string | null>(null);
  const [cal, setCal] = useState(false);
  return (
    <>
      <Section eyebrow="The brief" title="Brief and rules" sub={b.brief_line || b.tagline}>
        {b.elements && b.elements.length > 0 && (
          <>
            <h3 className="h3">{c.kind === 'craft' ? 'What you make' : `Required in every ${b.word || 'entry'}`}</h3>
            {b.elements_note && <p className="muted">{b.elements_note}</p>}
            <div className="cards3">
              {b.elements.map((e: any) => {
                const [k, note, v, sealed] = e;
                return <div key={k} className="el"><span className="el-k">{k}</span>{v !== undefined && <b>{sealed && !d.windows.promptRevealed ? 'Sealed' : v}</b>}<p>{note || (c.kind !== 'craft' ? 'Revealed at kickoff' : '')}</p></div>;
              })}
            </div>
          </>
        )}
        {b.rules && <dl className="rules">{b.rules.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        {b.spec && <><h3 className="h3">Deliverable</h3><dl className="rules">{b.spec.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></>}
      </Section>

      {m.craft_material && b.material && (
        <Section eyebrow="Source material" title="What everyone starts with" sub="Everyone gets the same pack at the same moment, so the only difference is what you do with it.">
          <div className="material"><div><span className="mono">{b.material.small}</span><h3>{b.material.h}</h3><p>{b.material.p}</p></div>
            <dl className="rules">{(b.material.items || []).map(([k, v]: [string, string]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            <p className="note">{b.material.ok} The pack unlocks for signed-up entrants at kickoff.</p></div>
        </Section>
      )}

      {b.draw && m.prompt_reveal && (
        <Section eyebrow="At kickoff" title={b.draw.label} sub={b.draw.note}>
          <div className="draw">
            <div className="hat">{b.draw.options.map(o => <span key={o} className={'hat-chip' + (drawn === o ? ' on' : '')}>{o}</span>)}</div>
            <button className="btn btn-ghost" onClick={() => setDrawn(b.draw!.options[Math.floor(Math.random() * b.draw!.options.length)])}>Try a practice draw</button>
            {drawn && <p className="draw-result">Practice draw: <b>{drawn}</b>. The real draw happens at kickoff.</p>}
          </div>
        </Section>
      )}

      {(b.prizes || b.fees) && (
        <Section eyebrow="Entry and prizes" title="Prizes" sub={m.fees ? 'Fees are set per challenge.' : 'Entry fees are not charged in this version: the fees module is off.'}>
          <div className="two">
            {b.prizes && <ul className="prize-list">{b.prizes.map(([k, v]) => <li key={k}><b>{k}</b><span>{v}</span></li>)}</ul>}
            {b.fees && <ul className="fee-list">{b.fees.map(([k, v]) => <li key={k}><span>{k}</span><b>{v}</b></li>)}<li className="muted">Sample amounts from the sketch.</li></ul>}
          </div>
        </Section>
      )}

      {m.calendar && d.dates.length > 0 && (
        <p><button className="btn btn-ghost btn-sm" onClick={() => setCal(true)}>Add all dates to my calendar</button></p>
      )}
      {cal && <CalendarModal d={d} onClose={() => setCal(false)} />}
    </>
  );
}

function ics(d: Detail) {
  const f = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ev = d.dates.map(x => ['BEGIN:VEVENT', `UID:${d.challenge.slug}-${x.stage}@challenges.theindiefilmcollective.org`, `DTSTAMP:${f(new Date().toISOString())}`, `DTSTART:${f(new Date(x.at).toISOString())}`,
    `SUMMARY:${d.challenge.title}: ${x.label}`, `URL:https://challenges.theindiefilmcollective.org/#c-${d.challenge.slug}`, 'END:VEVENT'].join('\r\n'));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Indie Film Collective//Challenges//EN', ...ev, 'END:VCALENDAR'].join('\r\n');
}
function CalendarModal({ d, onClose }: { d: Detail; onClose: () => void }) {
  const text = ics(d);
  const [copied, setCopied] = useState(false);
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
  return (
    <Modal title="Add to calendar" onClose={onClose}>
      <p>Save this as a .ics file, or open it with your calendar app.</p>
      <div className="row-btns">
        <a className="btn btn-gold btn-sm" href={url} download={d.challenge.slug + '.ics'}>Download {d.challenge.slug}.ics</a>
        <button className="btn btn-ghost btn-sm" onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => setCopied(false))}>{copied ? 'Copied' : 'Copy the calendar text'}</button>
      </div>
      <textarea className="ics" readOnly value={text} rows={6} aria-label="Calendar file text" onFocus={e => e.currentTarget.select()} />
    </Modal>
  );
}

function Timeline({ d, now }: { d: Detail; now: number }) {
  const b = d.challenge.brief;
  return (
    <Section eyebrow="All times Eastern" title="Timeline">
      <ol className="stages">
        {d.dates.map((x, i) => {
          const t = Date.parse(x.at); const nextT = d.dates[i + 1] ? Date.parse(d.dates[i + 1].at) : Infinity;
          const st = now >= nextT ? 'done' : now >= t ? 'now' : 'next';
          return <li key={x.stage} className={'stage ' + st}><span className="stage-dot" /><b>{x.label}</b><span className="mono">{fmtWhen(x.at)}</span>{st === 'now' && <Pill tone="live">Now</Pill>}</li>;
        })}
      </ol>
      {b.timeline && (
        <ul className="tl">{b.timeline.map((x, i) => <li key={i}><span className="tl-when mono">{x.when}</span><b>{x.what}</b>{x.note && <span className="muted">{x.note}</span>}</li>)}</ul>
      )}
    </Section>
  );
}

const TIER_LABEL = { gold: 'Winner', silver: 'Runner-up', bronze: 'Honorable Mention' };
function laurelLines(name: string) {
  const up = name.toUpperCase().replace('BEST USE OF ELEMENTS', 'BEST USE OF|ELEMENTS');
  if (up.includes('|')) return up.split('|');
  const w = up.split(' ');
  return w.length > 2 || up.length > 12 ? [w.slice(0, Math.ceil(w.length / 2)).join(' '), w.slice(Math.ceil(w.length / 2)).join(' ')] : [up];
}
function Winners({ d }: { d: Detail }) {
  const c = d.challenge; const b = c.brief;
  const fest = b.fest || c.title.toUpperCase(); const year = b.year || '2026';
  if (d.windows.winnersOut && d.awards.length) {
    return (
      <Section eyebrow="Awards" title="Winners" sub="Gold for winners, silver for runner-up, bronze for honorable mention, and the crest for the top prize. Winners download laurels from the Awards module.">
        <div className="win-grid">
          {d.awards.map(a => (
            <article key={a.id} className={'win' + (a.style === 'crest' ? ' top' : '')}>
              <span className={'tier tier-' + a.tier}>{TIER_LABEL[a.tier]}</span>
              <Laurel lines={a.tier === 'silver' && /runner/i.test(a.name) ? ['RUNNER-UP'] : laurelLines(a.name)} kicker={a.style === 'crest' ? 'WINNER' : a.tier === 'silver' ? 'BEST ' + (b.word || 'ENTRY').toUpperCase() : undefined} fest={fest} year={year} metal={a.tier} crest={a.style === 'crest'} />
              <div className="win-film">{a.entry_title}</div>
              <div className="muted">{a.team_name || a.by_name}</div>
            </article>
          ))}
        </div>
      </Section>
    );
  }
  const prizes = (b.prizes || []).slice(0, 6);
  const winnersDate = d.dates.find(x => x.stage === 'winners');
  return (
    <Section eyebrow="Awards" title="Winners" sub={`Announced ${winnersDate ? fmtWhen(winnersDate.at) : 'after judging'}. These are the laurels you can win.`}>
      <div className="win-grid">
        {prizes.map(([name], i) => {
          const tier = /runner/i.test(name) ? 'silver' : /honorable/i.test(name) ? 'bronze' : 'gold';
          return (
            <article key={name} className={'win' + (i === 0 ? ' top' : '')}>
              <span className={'tier tier-' + tier}>{TIER_LABEL[tier as 'gold']}</span>
              <Laurel lines={/runner/i.test(name) ? ['RUNNER-UP'] : laurelLines(name.replace(/ runner-up/i, ''))} kicker={i === 0 ? 'WINNER' : undefined} fest={fest} year={year} metal={tier as any} crest={i === 0} />
            </article>
          );
        })}
      </div>
    </Section>
  );
}
