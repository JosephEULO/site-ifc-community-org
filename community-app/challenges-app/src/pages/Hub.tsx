import React, { useMemo, useState } from 'react';
import { useApi, useNow } from '../lib/hooks';
import { useSession } from '../session';
import { Countdown, Empty, Pill, Section } from '../components/ui';
import { KIND_LABEL, STATUS_LABEL, fmtWhen } from '../lib/format';
import type { Kind, ListItem } from '../api/types';

const LAND: Record<Kind, string> = {
  film: 'One prompt, a running clock, and a screening at the end. Find a crew, make a film in a weekend, and watch it with everyone who made one too.',
  script: 'One prompt, a running clock, and a live table read at the end. Find a co-writer, write a short script in a weekend, and hear actors read it.',
  actor: 'Same sides, a running clock, and a showcase at the end. Tape your take, see how other actors played the same scene, and get found by teams casting their next film.',
  craft: 'Seven challenges for the crafts behind the camera: editing, music, sound, cinematography, design and documentary. Same material, different hands.',
};
const GROUPS = [['all', 'All'], ['edit', 'Editing'], ['sound', 'Sound & music'], ['camera', 'Camera & doc'], ['design', 'Design']];
const OTHER: Record<Kind, Kind[]> = { film: ['script', 'actor', 'craft'], script: ['film', 'actor', 'craft'], actor: ['film', 'script', 'craft'], craft: ['film', 'script', 'actor'] };

export function nextDate(c: { dates: { stage: string; label: string; at: string }[] }, now: number) {
  const future = c.dates.filter(d => Date.parse(d.at) > now).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return future[0] || null;
}
function stateLine(c: ListItem, now: number) {
  if (c.status === 'archived') return c.winner_line ? '★ ' + c.winner_line : 'Finished';
  const n = nextDate(c, now);
  return n ? `${n.label}: ${fmtWhen(n.at)}` : STATUS_LABEL[c.status];
}

export function Hub({ kind }: { kind: Kind }) {
  const s = useSession();
  const now = useNow(1000, s.now);
  const { data } = useApi<{ challenges: ListItem[] }>('/challenges?kind=' + kind);
  const mods = useApi<{ modules: { key: string; enabled: boolean }[] }>('/modules').data;
  const on = (k: string) => !!mods?.modules.find(m => m.key === k)?.enabled;
  const [filter, setFilter] = useState('all');
  const [year, setYear] = useState('all');
  const list = data?.challenges || [];
  const current = list.filter(c => c.status !== 'archived');
  const past = list.filter(c => c.status === 'archived');
  const featured = useMemo(() => current.filter(c => c.dates.length).sort((a, b) => (nextDate(a, now) ? Date.parse(nextDate(a, now)!.at) : 9e15) - (nextDate(b, now) ? Date.parse(nextDate(b, now)!.at) : 9e15))[0], [current, now]);
  const fNext = featured ? nextDate(featured, now) : null;
  const shown = kind === 'craft'
    ? current.filter(c => filter === 'all' || c.group === filter || (filter === 'open' && c.status === 'signup'))
    : current.filter(c => filter === 'all' || (filter === 'open' && c.status === 'signup'));
  const years = Array.from(new Set(past.map(p => p.year || ''))).filter(Boolean);

  return (
    <>
      <section className="hero">
        <div className="wrap hero-in">
          <div className="eyebrow">The Indie Film Collective presents</div>
          <h1 className="hero-title"><span>IFC {KIND_LABEL[kind].split(' ')[0]}</span> Challenges</h1>
          <p className="hero-line">{LAND[kind]}</p>
          <div className="ctas">
            {featured && <a className="btn btn-gold btn-lg" href={'#c-' + featured.slug}>{featured.status === 'signup' ? 'Join ' + featured.title : 'Open ' + featured.title}</a>}
            <a className="btn btn-ghost btn-lg" href="#all-challenges" onClick={e => { e.preventDefault(); document.getElementById('all-challenges')?.scrollIntoView({ behavior: 'smooth' }); }}>See all challenges</a>
          </div>
          {featured && fNext && <Countdown to={Date.parse(fNext.at)} now={now} label={`${featured.title} · ${fNext.label} · ${fmtWhen(fNext.at)}`} />}
          <p className="also">Also try {OTHER[kind].map((k, i) => <React.Fragment key={k}>{i ? (i === 2 ? ' and ' : ', ') : ''}<a href={'#' + k}>{KIND_LABEL[k]}</a></React.Fragment>)}.</p>
        </div>
      </section>

      <div className="wrap">
        <Section id="all-challenges" eyebrow={KIND_LABEL[kind]} title={kind === 'craft' ? 'Pick your craft' : 'All challenges'}
          aside={<div className="chips" role="group" aria-label="Filter challenges">
            {(kind === 'craft' ? [...GROUPS, ['open', 'Open now']] : [['all', 'All'], ['open', 'Open to join']]).map(([k, l]) =>
              <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
          </div>}>
          {!data && <Empty>Loading challenges…</Empty>}
          {data && !shown.length && <Empty>No challenges match that filter.</Empty>}
          {kind === 'craft' ? (
            <ul className="craft-grid">
              {shown.map(c => (
                <li key={c.id} className="craft-card" style={{ ['--c' as any]: c.accent || 'var(--gold)' }}>
                  <a href={'#c-' + c.slug}>
                    <span className="craft-mark">{c.title}</span>
                    <span className="craft-tag">{c.tagline}</span>
                    <span className="craft-state">{c.status === 'signup' && c.dates[0] && Date.parse(c.dates[0].at) > now ? 'Sign up opens ' + fmtWhen(c.dates[0].at, { time: false }) : stateLine(c, now)}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="rows">
              {shown.map(c => (
                <li key={c.id} className="row" style={{ ['--c' as any]: c.accent || 'var(--gold)' }}>
                  <span className="row-mark">{c.mark || c.title.slice(0, 2)}</span>
                  <div className="row-name"><b>{c.title}</b><span>{c.tagline}</span></div>
                  <Pill tone={c.status === 'signup' ? 'gold' : c.status === 'live' || c.status === 'judging' ? 'live' : 'muted'}>{STATUS_LABEL[c.status]}</Pill>
                  <div className="row-next">{stateLine(c, now)}</div>
                  <a className="btn btn-ghost btn-sm" href={'#c-' + c.slug}>Open</a>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {on('archive') && past.length > 0 && (
          <Section eyebrow="Every film and logline stays up" title="Past challenges"
            aside={<div className="chips" role="group" aria-label="Filter by year">{['all', ...years].map(y => <button key={y} className="chip" aria-pressed={year === y} onClick={() => setYear(y)}>{y === 'all' ? 'All years' : y}</button>)}</div>}>
            <div className="arc-grid">
              {past.filter(p => year === 'all' || p.year === year).map(p => (
                <article key={p.id} className="arc">
                  <div className="arc-art" style={{ ['--c' as any]: p.accent || 'var(--gold)' }}><b>{p.title}</b></div>
                  <div className="arc-body"><span className="muted">{p.tagline}</span><span className="win-line">{p.winner_line ? '★ ' + p.winner_line : ''}</span></div>
                </article>
              ))}
            </div>
          </Section>
        )}
      </div>
    </>
  );
}
