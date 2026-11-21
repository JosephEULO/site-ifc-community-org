// Every Challenges feature beyond the core pages is a module with a switch.
// In the database every switch starts OFF (migration 0002). Organizers turn them on.
// A challenge can also switch a module off for itself (challenge_modules).

export const MODULES = [
  { key: 'signup',           name: 'Sign up',               about: 'Members sign up for a challenge as an entrant, crew, writer or actor.' },
  { key: 'crew_up',          name: 'Crew Up',               about: 'Teams post the roles they need; members list their role, gear and location.' },
  { key: 'teams',            name: 'My team',               about: 'Roster, invites and asks to join. Lead invites; the invited member accepts.' },
  { key: 'submissions',      name: 'Entries',               about: 'Entry form and submit, with the rights boxes. Details editable until selected.' },
  { key: 'file_uploads',     name: 'File uploads',          about: 'Films, scripts, tapes and release forms to Cloudflare R2. Needs an R2 bucket.' },
  { key: 'prompt_reveal',    name: 'Sealed prompt',         about: 'The prompt stays sealed until kickoff, then is revealed. Genre or circumstance draw.' },
  { key: 'screening',        name: 'Screening',             about: 'Watch party, table read or showcase schedule in the Theater.' },
  { key: 'judging',          name: 'Jury scorecards',       about: 'FilmFreeway-style scorecards with weighted criteria. Scores always stay private.' },
  { key: 'written_feedback', name: 'Written feedback',      about: 'Judges write feedback. Entrants see it after winners, only if the challenge shares it.' },
  { key: 'audience_award',   name: 'Audience Award',        about: 'Signed-in members vote for favorites. No votes for your own entry.' },
  { key: 'awards',           name: 'Winners and laurels',   about: 'Award winners with gold, silver and bronze laurels.' },
  { key: 'archive',          name: 'Past challenges',       about: 'Finished challenges, their loglines and winners.' },
  { key: 'casting_pool',     name: 'Casting pool',          about: 'Actors opt their tapes in so Script and Film teams can find them.' },
  { key: 'craft_material',   name: 'Craft material packs',  about: 'The shared footage, stills or stems every craft entrant starts with.' },
  { key: 'calendar',         name: 'Add to calendar',       about: 'Download a challenge timeline as a calendar file.' },
  { key: 'theater_player',   name: 'Theater player',        about: 'Play films in the Theater. Needs Cloudflare Stream, which is paid. Not built yet.' },
  { key: 'live_chat',        name: 'Live chat and Q&A',     about: 'Chat and questions during screenings. Not built yet.' },
  { key: 'fees',             name: 'Entry fees',            about: 'Fees and waiver codes. Not built yet: no payments in this version.' },
];
export const MODULE_KEYS = MODULES.map(m => m.key);

// Global switches plus one challenge's overrides -> { key: true/false }
export async function moduleState(env, challengeId) {
  const { results } = await env.DB.prepare('SELECT key, enabled FROM modules').all();
  const on = Object.fromEntries(MODULE_KEYS.map(k => [k, false]));
  for (const r of results) if (r.key in on) on[r.key] = !!r.enabled;
  if (challengeId) {
    const o = await env.DB.prepare('SELECT key, enabled FROM challenge_modules WHERE challenge_id = ?1').bind(challengeId).all();
    for (const r of o.results) if (r.key in on && !r.enabled) on[r.key] = false;
  }
  return on;
}
