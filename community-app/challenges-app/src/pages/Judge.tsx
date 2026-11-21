import React, { useEffect, useState } from 'react';
import { api, explain } from '../api/client';
import { useApi } from '../lib/hooks';
import { useSession } from '../session';
import { Empty, Field, Pill, Section, useToast } from '../components/ui';
import { weighted } from '../lib/format';
import type { Detail } from '../api/types';

export function Screening({ d }: { d: Detail }) {
  const s = useSession(); const toast = useToast();
  const c = d.challenge; const b = c.brief; const m = d.modules;
  const list = useApi<{ open: boolean; blind: boolean; entries: { id: string; title: string; logline: string | null; by: string | null; late: boolean }[] }>(`/challenges/${c.slug}/entries`).data;
  const votes = useApi<{ votes: string[]; left: number; per_member: number }>(s.me && m.audience_award ? `/challenges/${c.slug}/votes/mine` : null).data;
  const vote = async (id: string, on: boolean) => {
    if (!s.me) return s.signIn();
    try { await api(`/challenges/${c.slug}/votes${on ? '' : '/remove'}`, { body: { entry_id: id } }); toast(on ? 'Vote counted.' : 'Vote taken back.'); } catch (e) { toast(explain(e), 'err'); }
  };
  const mineTeams = new Set((d.me?.teams || []).filter(t => t.status === 'accepted').map(t => t.name));
  return (
    <>
      {m.screening && b.screening && (
        <Section eyebrow="In the Theater" title={b.screening.title} sub={b.screening.when}
          aside={<button className="btn btn-gold btn-sm" disabled title="The Theater player module is off">Open the Theater</button>}>
          <ol className="blocks">{b.screening.blocks.map(([what, when, n]) => <li key={what}><span className="mono">{when}</span><b>{what}</b>{n && <span className="muted">{n}</span>}</li>)}</ol>
          <p className="note">The Theater player and live chat are their own modules and are switched off. Playing films needs Cloudflare Stream, which is paid, so it waits for your yes.</p>
        </Section>
      )}
      {m.audience_award && (
        <Section eyebrow="Audience Award" title={list?.open ? 'Every ' + (b.word || 'entry') : 'Voting'} sub={b.vote_note || `Signed-in members pick up to ${c.votes_per_member} favorites. No votes for your own entry.`}
          aside={votes && d.windows.votingOpen && <Pill tone="gold">{votes.left} of {votes.per_member} votes left</Pill>}>
          {!list?.open ? <Empty>Entries show here when screening starts.</Empty> : !list.entries.length ? <Empty>No entries yet.</Empty> : (
            <ul className="entries">
              {list.entries.map(e => {
                const voted = votes?.votes.includes(e.id); const own = !!e.by && mineTeams.has(e.by);
                return (
                  <li key={e.id} className="entry-row">
                    <div><b>{e.title}</b>{e.late && <Pill tone="warn">Late</Pill>}<span className="muted">{e.by || (list.blind ? 'Writer hidden until winners' : '')}</span>{e.logline && <p className="small">{e.logline}</p>}</div>
                    {d.windows.votingOpen && (own ? <Pill>Your entry</Pill>
                      : <button className={'btn btn-sm ' + (voted ? 'btn-acc' : 'btn-ghost')} aria-pressed={!!voted} onClick={() => vote(e.id, !voted)}>{voted ? '★ Voted' : 'Vote'}</button>)}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      )}
    </>
  );
}

interface JEntry { id: string; title: string; logline: string | null; notes: string | null; fields: Record<string, string>; late: boolean; selected: boolean; by: string | null;
  files: { kind: string; filename: string; private: boolean }[]; my_scorecard: null | { scores: Record<string, number>; total: number; flags: string | null; private_note: string | null }; my_feedback: string | null }

export function Judging({ d }: { d: Detail }) {
  const c = d.challenge;
  const { data, error } = useApi<{ criteria: { key: string; label: string; weight: number }[]; blind: boolean; feedback_on: boolean; feedback_shared: boolean; entries: JEntry[] }>(`/challenges/${c.slug}/judging`);
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => { if (data && !pick && data.entries[0]) setPick(data.entries[0].id); }, [data]);
  if (error) return <Section title="Judging"><Empty>{explain(error)}</Empty></Section>;
  if (!data) return <Empty>Loading…</Empty>;
  const e = data.entries.find(x => x.id === pick);
  const done = data.entries.filter(x => x.my_scorecard).length;
  return (
    <Section eyebrow="Jury" title="Juror scorecards" sub={`Score every entry on the same form, like FilmFreeway. ${data.blind ? 'Blind read: names are hidden. ' : ''}Scores always stay private.`}
      aside={<Pill tone="gold">{done} of {data.entries.length} scored</Pill>}>
      {!d.windows.judgingOpen && <p className="note">Judging opens after the upload deadline. You can look, but scorecards save only while judging is open.</p>}
      {!data.entries.length ? <Empty>No entries yet.</Empty> : (
        <div className="judge">
          <ul className="judge-list">
            {data.entries.map((x, i) => (
              <li key={x.id}><button className={'judge-item' + (x.id === pick ? ' on' : '')} onClick={() => setPick(x.id)}>
                <span className="mono">#{i + 1}</span><b>{x.title}</b>{x.late && <Pill tone="warn">Late</Pill>}{x.my_scorecard ? <span className="score">{x.my_scorecard.total}</span> : <span className="muted small">Not scored</span>}
              </button></li>
            ))}
          </ul>
          {e && <Scorecard key={e.id} e={e} criteria={data.criteria} feedbackOn={data.feedback_on} shared={data.feedback_shared} open={d.windows.judgingOpen} />}
        </div>
      )}
    </Section>
  );
}

function Scorecard({ e, criteria, feedbackOn, shared, open }: { e: JEntry; criteria: { key: string; label: string; weight: number }[]; feedbackOn: boolean; shared: boolean; open: boolean }) {
  const toast = useToast();
  const [scores, setScores] = useState<Record<string, number>>(() => Object.fromEntries(criteria.map(k => [k.key, e.my_scorecard?.scores[k.key] ?? 5])));
  const [flags, setFlags] = useState<string[]>(() => (e.my_scorecard?.flags || '').split(',').filter(Boolean));
  const [note, setNote] = useState(e.my_scorecard?.private_note || '');
  const [fb, setFb] = useState(e.my_feedback || '');
  const [busy, setBusy] = useState(false);
  const total = weighted(criteria, scores);
  async function save() {
    setBusy(true);
    try {
      await api(`/entries/${e.id}/scorecard`, { body: { scores, flags, private_note: note } });
      if (feedbackOn) await api(`/entries/${e.id}/feedback`, { body: { body: fb } });
      toast(`Scorecard saved: ${total} out of 100.`);
    } catch (err) { toast(explain(err), 'err'); } finally { setBusy(false); }
  }
  const flag = (f: string, label: string) => <button type="button" className="chip" aria-pressed={flags.includes(f)} onClick={() => setFlags(x => x.includes(f) ? x.filter(y => y !== f) : [...x, f])}>{label}</button>;
  return (
    <form className="scorecard" onSubmit={ev => { ev.preventDefault(); save(); }}>
      <div className="sc-head"><div><h3>{e.title}</h3><span className="muted">{e.by || 'Name hidden'}{e.selected ? ' · selected' : ''}</span></div><div className="sc-total"><b>{total}</b><span>out of 100</span></div></div>
      {e.logline && <p>{e.logline}</p>}
      {Object.keys(e.fields).length > 0 && <dl className="rules small">{Object.entries(e.fields).map(([k, v]) => <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{v}</dd></div>)}</dl>}
      {e.files.length > 0 && <p className="small muted">Files: {e.files.map(f => f.filename + (f.private ? ' (private)' : '')).join(', ')}</p>}
      <fieldset disabled={!open || busy}>
        {criteria.map(k => (
          <label key={k.key} className="crit">
            <span>{k.label} <span className="muted">{k.weight}%</span></span>
            <input id={'sc-' + k.key} type="range" min={0} max={10} step={1} value={scores[k.key]} onChange={ev => setScores(s => ({ ...s, [k.key]: Number(ev.target.value) }))} />
            <b className="mono">{scores[k.key]}</b>
          </label>
        ))}
        <div className="chips">{flag('shortlist', '☆ Shortlist')}{flag('maybe', 'Maybe')}{flag('rules_check', 'Rule problem')}</div>
        <Field label="Private note" hint="Jurors and organizers only"><textarea id="sc-note" rows={2} value={note} onChange={ev => setNote(ev.target.value)} /></Field>
        {feedbackOn && <Field label="Feedback to the team" hint={shared ? 'Shared with the entrant after winners are announced.' : 'This challenge keeps written feedback private.'}><textarea id="sc-fb" rows={3} value={fb} onChange={ev => setFb(ev.target.value)} /></Field>}
        <button className="btn btn-acc" disabled={busy}>Save scorecard</button>
      </fieldset>
    </form>
  );
}
