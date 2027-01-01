// The Support Guide's search (GUIDE-001): finds the knowledge base answer a question is asking for, in our own code, with
// no AI and no paid search. Pure functions, no imports. A question counts as answered only when enough of its own words are
// found in one answer; otherwise the guide says it doesn't have it.
import { plain } from './handoff.js';

const STOP = new Set(`a an and any are as at be been but by can could did do does for from get got had has have he her hi hello hey him his how i if in into is it its just
me my of on or our out please she should so some that the their them then there these they this those to up us was we were what when where which who why will with would you your
i'm im i've it's don't can't what's about tell know want need like really also am thing things way one let thanks thank ok okay`.split(/\s+/));
/** Words members use for the same thing. Each maps to the word the answers use. */
const SAME = { cost: 'price', costs: 'price', fee: 'price', fees: 'price', charge: 'price', expensive: 'price', much: 'price', free: 'price', pay: 'price', signup: 'join', register: 'join', registration: 'join', invitation: 'invite',
  invitations: 'invite', membership: 'member', movie: 'film', movies: 'film', video: 'film', videos: 'film', short: 'film', shorts: 'film', documentary: 'film', filmmaker: 'film', filmmakers: 'film', filmmaking: 'film', broken: 'broke', glitch: 'bug', error: 'bug', errors: 'bug',
  crash: 'bug', crashes: 'bug', crashed: 'bug', erase: 'delete', remove: 'delete', close: 'delete', quit: 'leave', screenwriter: 'write', writer: 'write', writers: 'write', writing: 'write', screenplay: 'script', screenplays: 'script',
  actress: 'actor', acting: 'actor', dp: 'cinematographer', dop: 'cinematographer', gaffer: 'crew', contract: 'agreement', contracts: 'agreement', paperwork: 'agreement', city: 'near', town: 'near', local: 'near', nearby: 'near', area: 'near',
  newbie: 'beginner', inexperienced: 'beginner', experience: 'beginner', email: 'contact', information: 'data', info: 'data', rules: 'code', guidelines: 'code', conduct: 'code', owns: 'own', ownership: 'own', owner: 'own', gigs: 'crew', begin: 'start', begins: 'start', began: 'start', started: 'start', founded: 'start', years: 'age', old: 'age', older: 'age', auditions: 'audition', auditioning: 'audition' };

function stem(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 5 && w.endsWith('ing')) { const b = w.slice(0, -3); return b.at(-1) === b.at(-2) && !'ls'.includes(b.at(-1)) ? b.slice(0, -1) : b; }
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}
const same = (w) => (Object.hasOwn(SAME, w) ? SAME[w] : w);
const root = (w) => { const t = stem(same(w)); return stem(same(t)).replace(/e$/, ''); };
/** The words that carry the question, as roots, each once. */
export function wordsOf(text) {
  const all = plain(text).replace(/\b(shoot|drop|send) (me|us|you|them) (a|an|over)\b/g, 'send').replace(/\b(get|let me|getting|got) (in|into)\b/g, 'join').replace(/[^a-z0-9'@.-]+/g, ' ').split(' ').map((w) => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')).filter((w) => w.length > 1 && !STOP.has(w));
  return [...new Set(all.map(root))];
}

const ASK = 3; const BODY = 1; const UNKNOWN = 1.8;
/** Scores every answer for a question, best first. Each: { answer, score, covered } where covered is the share of the question found. */
export function rank(question, answers) {
  const asked = wordsOf(question);
  if (!asked.length || !answers.length) return [];
  const docs = answers.map((a) => ({ a, ask: wordsOf([a.question, ...(a.otherWords ?? [])].join(' ')), lines: [a.question, ...(a.otherWords ?? [])].map(wordsOf), body: wordsOf(a.answer) }));
  // A word no answer has (a town, a name) counts against a match, but less than a rare word that one of them does have.
  const seen = (w) => docs.filter((d) => d.ask.includes(w) || d.body.includes(w)).length;
  const weight = (w) => (seen(w) ? Math.log(1 + docs.length / (1 + seen(w))) : UNKNOWN);
  const total = asked.reduce((n, w) => n + weight(w), 0);
  return docs.map(({ a, ask, lines, body }) => {
    let score = 0; let found = 0;
    for (const w of asked) {
      const at = ask.includes(w) ? ASK : body.includes(w) ? BODY : 0;
      if (at) { score += at * weight(w); found += (at === ASK ? 1 : 0.5) * weight(w); }
    }
    // A question that is nearly one of the answer's own wordings wins over one that only shares words with it.
    const close = Math.max(...lines.map((l) => { const both = l.filter((w) => asked.includes(w)).length; return both ? (2 * both) / (Math.max(l.length, 1.5) + asked.length) : 0; }));
    return { answer: a, score: score * (1 + close), covered: total ? found / total : 0, close };
  }).filter((r) => r.score > 0).sort((x, y) => y.score - x.score || x.answer.id - y.answer.id);
}

/**
 * The best answer when it is a real match, else null; `near` are the closest ones (for the AI, which may still say no, and
 * for the log). A match needs most of the question's meaning in the answer, or to be nearly one of its own wordings.
 */
export function findAnswer(question, answers) {
  const ranked = rank(question, answers);
  const top = ranked[0];
  const sure = top && ((top.close >= 0.55 && top.covered >= 0.5) || (top.covered >= 0.62 && top.close >= 0.3));
  return { best: sure ? top.answer : null, near: ranked.slice(0, 3).filter((r) => r.covered >= 0.3).map((r) => r.answer) };
}
