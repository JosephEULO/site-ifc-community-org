// Builds seed/sample.sql: SAMPLE data for the preview and for local testing only.
// Never run it on a real database. Names are sample names, as on the sketches.
// Run: node seed/build-seed.mjs
import fs from 'node:fs';

const here = new URL('.', import.meta.url);
const film = JSON.parse(fs.readFileSync(new URL('sketch-data/film.json', here)));
const craft = JSON.parse(fs.readFileSync(new URL('sketch-data/craft.json', here))).CK;
const T = film.T;

const out = [];
const q = (v) => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const ins = (table, row) => out.push(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(q).join(', ')});`);
const iso = (s) => new Date(s).toISOString();
const NOW = '2026-11-15T12:00:00.000Z';
let seq = 0; const nid = (p) => `${p}_${(++seq).toString(36)}`;
const initials = (s) => s.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

// ---- people ----
const members = new Map();
function member(id, name, extra = {}) { if (!members.has(id)) { members.set(id, name); ins('members', { user_id: id, display_name: name, avatar_url: null, casting_pool: extra.casting ? 1 : 0, synced_at: NOW }); } return id; }
member('p_sam', 'Sam Rivera');
member('p_jo', 'Jo Park');
member('p_olu', 'Olu Grant');
member('p_ana', 'Ana Ruiz');
const crowd = (name) => member('m_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), name);

// ---- modules: the preview starts with the main ones on; the real database starts with all off ----
const ON = ['signup', 'crew_up', 'teams', 'submissions', 'file_uploads', 'prompt_reveal', 'screening', 'judging', 'written_feedback', 'audience_award', 'awards', 'archive', 'casting_pool', 'craft_material', 'calendar'];
out.push(`UPDATE modules SET enabled = CASE WHEN key IN (${ON.map(q).join(',')}) THEN 1 ELSE 0 END, updated_by = 'sample', updated_at = '${NOW}';`);

function challenge(c) {
  const id = nid('ch');
  ins('challenges', { id, slug: c.slug, kind: c.kind, craft: c.craft || null, title: c.title, status: c.status, team_mode: c.team_mode || 'team', max_team: c.max_team || null,
    feedback_shared: c.feedback_shared ? 1 : 0, votes_per_member: 3, late_grace_min: 30, brief_json: JSON.stringify(c.brief), accent: c.accent, created_by: 'p_olu', created_at: c.created_at || NOW });
  const stages = ['signup', 'kickoff', 'make', 'upload', 'screen', 'winners'];
  (c.dates || []).forEach((d, i) => ins('challenge_dates', { challenge_id: id, position: i, stage: stages[i], label: d[0], at: iso(d[1]) }));
  (c.criteria || []).forEach((k, i) => ins('criteria', { challenge_id: id, key: k[0].toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30), label: k[0], weight: k[1], position: i }));
  return id;
}
const critKeys = (crit) => crit.map(k => k[0].toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30));

// Teams, listings, entries, scores and awards for one featured challenge
function populate(cid, src, opts) {
  const keys = critKeys(opts.criteria);
  const teamIds = {};
  src.teams.forEach((t, i) => {
    const lead = t.name === opts.myTeam ? 'p_sam' : crowd(t.lead.replace(/, .*/, '').replace(/^You$/, 'Sam Rivera'));
    const tid = nid('tm'); teamIds[t.name] = tid;
    ins('teams', { id: tid, challenge_id: cid, name: t.name, lead_user_id: lead, looking_for_json: JSON.stringify(t.need), open_to_requests: 1, created_at: iso(Date.parse(NOW) - (10 - i) * 86400000), location: t.loc, gear: t.extra || null });
    ins('registrations', { challenge_id: cid, user_id: lead, role: 'entrant', joined_at: NOW });
    ins('team_members', { team_id: tid, user_id: lead, role: t.name === opts.myTeam ? 'Director, captain' : (t.lead.split(', ')[1] || 'Lead'), status: 'accepted', updated_at: NOW });
    const extra = Math.max(0, (t.size || 1) - 1);
    for (let k = 0; k < extra; k++) {
      const m = crowd(`Sample member ${t.m}${k + 1}`);
      ins('registrations', { challenge_id: cid, user_id: m, role: 'crew', joined_at: NOW });
      ins('team_members', { team_id: tid, user_id: m, role: opts.roles[(i + k) % opts.roles.length], status: 'accepted', updated_at: NOW });
    }
  });
  src.people.forEach((p, i) => {
    const m = crowd(p.name);
    ins('registrations', { challenge_id: cid, user_id: m, role: 'crew', joined_at: NOW });
    ins('crew_listings', { challenge_id: cid, user_id: m, role: p.role, also: p.also || null, location: p.loc, gear: p.extra || null, full_window: p.full ? 1 : 0, note: null, created_at: iso(Date.parse(NOW) - i * 3600000) });
  });
  // An invite waiting for Sam, and an ask to join Sam's team
  if (opts.inviteFrom && teamIds[opts.inviteFrom]) ins('team_members', { team_id: teamIds[opts.inviteFrom], user_id: 'p_sam', role: opts.inviteRole, status: 'invited', updated_at: NOW });
  if (opts.myTeam && teamIds[opts.myTeam] && src.people[0]) ins('team_members', { team_id: teamIds[opts.myTeam], user_id: crowd(src.people[0].name), role: src.people[0].role, status: 'requested', updated_at: NOW });

  // Entries: the other teams' entries are in; Sam's is a draft
  const entries = {};
  opts.entries.forEach(([title, teamName, logline, solo], i) => {
    const tid = teamIds[teamName] || null;
    const by = tid ? null : crowd(solo || teamName);
    const mine = teamName === opts.myTeam;
    const eid = nid('en'); entries[title] = eid;
    const submittedBy = tid ? (mine ? 'p_sam' : (src.teams.find(t => t.name === teamName) ? crowd(src.teams.find(t => t.name === teamName).lead.replace(/, .*/, '')) : by)) : by;
    if (!tid) ins('registrations', { challenge_id: cid, user_id: submittedBy, role: 'entrant', joined_at: NOW });
    ins('entries', { id: eid, challenge_id: cid, team_id: tid, submitted_by: submittedBy, title, logline, notes: null, ai_disclosure: null,
      attestations_json: mine ? null : JSON.stringify({ ticked: [true, true], at: opts.submittedAt }), status: mine ? 'draft' : 'submitted', submitted_at: mine ? null : opts.submittedAt, locked: 0,
      fields_json: JSON.stringify(opts.fields ? opts.fields(i) : {}), updated_at: NOW });
    if (!mine) {
      for (const [j, judge] of ['m_sample_juror_v', 'm_sample_juror_w'].entries()) {
        const scores = Object.fromEntries(keys.map((k, x) => [k, Math.min(10, 5 + ((i * 3 + x * 2 + j) % 5))]));
        const total = Math.round(opts.criteria.reduce((s, c, x) => s + scores[keys[x]] / 10 * c[1], 0));
        ins('scorecards', { entry_id: eid, judge_user_id: judge, scores_json: JSON.stringify(scores), total, flags: total > 75 ? 'shortlist' : null, private_note: 'Sample private note, jurors and organizers only.', updated_at: NOW });
      }
      ins('feedback', { id: nid('fb'), entry_id: eid, judge_user_id: 'm_sample_juror_v', body: 'Sample feedback: the opening lands; the last minute rushes the payoff.', released_at: null, updated_at: NOW });
    }
  });
  for (const j of ['m_sample_juror_v', 'm_sample_juror_w', 'p_jo']) ins('judges', { challenge_id: cid, user_id: j, lead: j === 'p_jo' ? 1 : 0 });
  src.awards.forEach((a) => {
    const title = opts.awardEntry ? opts.awardEntry(a) : a.film;
    if (!entries[title]) return;
    ins('awards', { id: nid('aw'), challenge_id: cid, entry_id: entries[title], name: a.o.lines.join(' ').replace(/\s+/g, ' ').toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase()).replace(/ Of /g, ' of ').replace(/^Runner-Up$/, 'Runner-up'), tier: a.o.metal || 'gold', style: a.o.style === 'crest' ? 'crest' : 'classic', announced_at: null });
  });
  return { teamIds, entries };
}
member('m_sample_juror_v', 'Sample juror V');
member('m_sample_juror_w', 'Sample juror W');

// ---------- Film: Cold Open 72 ----------
const F = T.film;
const filmCrit = F.crit.map(c => [c[0], c[2]]);
const cold = challenge({
  slug: 'cold-open-72', kind: 'film', title: 'Cold Open 72', status: 'signup', team_mode: 'team', accent: '#8FD8FF', feedback_shared: true,
  dates: [['Sign up opens', '2026-11-02T00:00:00-05:00'], ['Kickoff and genre draw', '2026-12-04T19:00:00-05:00'], ['Shoot', '2026-12-04T19:00:00-05:00'], ['Upload deadline', '2026-12-07T19:00:00-05:00'], ['Watch party', '2026-12-12T20:00:00-05:00'], ['Winners and laurels', '2026-12-17T20:00:00-05:00']],
  criteria: filmCrit,
  brief: {
    mark: 'CO72', season: 'Winter 2026 · 72 hours', length_label: 'Under 5 minutes',
    tagline: 'Same prop, same line, same location rule. 72 hours to make a film under 5 minutes.',
    lede: 'Every team gets the same prop, line of dialogue and location rule at kickoff, then draws its own genre from the hat. You have 72 hours to make a film under 5 minutes.',
    land: F.t.landLine,
    sealed: [{ k: 'Prop', v: 'A paper map' }, { k: 'Line', v: '“We were never here.”' }, { k: 'Location rule', v: 'One interior, no exteriors' }],
    elements_note: 'Judges score how well you used all three. Mark the timecode when you upload.',
    elements: [['Prop', 'Must be seen on screen and matter to the story.'], ['Line of dialogue', 'Spoken word for word, by any character.'], ['Location rule', 'A limit on where you can shoot. Same for every team.']],
    rules: [['Length', '2:00 to 5:00, credits included. Up to 1:00 of credits.'], ['Window', 'All picture and sound recorded between kickoff and the upload deadline. Planning, casting and gear checks before kickoff are fine.'], ['Teams', 'Any size, solo is fine. One entry per team. You can crew on more than one team.'], ['Music', 'Original, or licensed for festival screening. Proof of license goes in the upload.'], ['Releases', 'Signed release for everyone on screen. Upload them in your team dashboard.'], ['Rating', 'PG-13 for the watch party. Stronger films still screen in the late block.'], ['Late entries', '30-minute grace window after the deadline. Late films screen but can\'t win jury awards.']],
    draw: { label: 'The genre draw', note: F.t.hatSub, options: film.GENRES },
    fees: [['Early, until Fri Nov 13', '$20'], ['Regular, until Thu Dec 3', '$30'], ['IFC members, any time', '$15']],
    prizes: [['Best Film', '$500 · crest laurel · showcase slot'], ['Best Film runner-up', 'Silver laurel'], ['Honorable Mention', 'Bronze laurel'], ['Best Directing', 'Laurel'], ['Best Use of Required Elements', 'Laurel'], ['Audience Award', '$250 · laurel']],
    timeline: F.tl.map(x => ({ when: x.when, what: x.what, note: x.note })),
    roles: F.roles, checklist: F.check.map(c => c.t),
    checks: ['All picture and sound was recorded during the 72 hours, and we own or licensed all music, footage and artwork.', 'Everyone on screen signed a release, and the releases are uploaded.'],
    rights: F.t.rights,
    entry_fields: [{ key: 'running_time', label: 'Running time', hint: '4:41' }, { key: 'prop_at', label: 'Prop appears at', hint: '0:38' }, { key: 'line_at', label: 'Line is spoken at', hint: '3:52' }, { key: 'credits', label: 'Credits', hint: 'Directed by … · DP … · Sound … · Cast …' }],
    uploads: [{ kind: 'film', label: 'Film file', hint: 'MP4 or MOV, 1080p or 4K, under 5:00', main: true }, { kind: 'poster', label: 'Poster', hint: '2:3, JPG or PNG' }, { kind: 'release', label: 'Release forms', hint: 'PDF, private to judges and organizers' }, { kind: 'license', label: 'Music license', hint: 'PDF, if you used licensed music' }],
    screening: { title: 'Cold Open 72 Watch Party', when: 'Sat Dec 12, 8:00 PM ET · about 2 hrs 40 min with breaks · free with sign-in',
      blocks: [['Block 1 · Heist, Noir, Thriller', '8:00 PM', '7 films'], ['Live Q&A with block 1 teams', '8:38 PM', ''], ['Block 2 · Comedy, Musical, Mockumentary', '8:55 PM', '6 films'], ['Block 3 · Horror, Sci-fi, Western, Fairy tale', '9:40 PM', '6 films'], ['Late block · late and stronger-rated films', '10:25 PM', '']] },
    vote_note: F.t.voteSub, fest: F.fest, year: F.year, word: 'film', team_word: 'team', crew_word: 'Crew Up',
  },
});
populate(cold, F, {
  criteria: filmCrit, roles: F.roles, myTeam: 'Paper Lantern Films', inviteFrom: 'Night Bloom Pictures', inviteRole: 'Sound', submittedAt: '2026-12-07T23:20:00.000Z',
  entries: [['Map Room', 'Paper Lantern Films', 'Three strangers have one night and one hand-drawn map to rob the room they are locked in.'],
    ['Spurs at Midnight', 'Last Call Collective', 'Two ranch hands settle an old debt in a bar that closed an hour ago.'],
    ['The Understudy Sings', 'Two Kettles', 'An understudy gets one song to prove she belongs on the stage.'],
    ['Static on Line Two', 'Night Bloom Pictures', 'A night-shift dispatcher takes a call from tomorrow.'],
    ['Late Checkout', 'Rooftop Society', 'A hotel guest refuses to leave room 404, for a reason nobody expects.']],
  fields: (i) => ({ running_time: ['4:41', '4:58', '3:30', '4:12', '4:50'][i], prop_at: '0:38', line_at: '3:52' }),
});

// ---------- Script: Ten Page Night ----------
const S = T.script;
const scriptCrit = S.crit.map(c => [c[0], c[2]]);
const ten = challenge({
  slug: 'ten-page-night', kind: 'script', title: 'Ten Page Night', status: 'signup', team_mode: 'team', max_team: 3, accent: '#F2DFA7', feedback_shared: true,
  dates: [['Sign up opens', '2026-11-17T00:00:00-05:00'], ['Kickoff and genre draw', '2027-01-08T19:00:00-05:00'], ['Write', '2027-01-08T19:00:00-05:00'], ['Upload deadline', '2027-01-10T19:00:00-05:00'], ['Finalist table read', '2027-01-23T20:00:00-05:00'], ['Winners and laurels', '2027-01-29T20:00:00-05:00']],
  criteria: scriptCrit,
  brief: {
    mark: '10P', season: 'Winter 2027 · 48 hours', length_label: '5 to 10 pages', blind: true,
    tagline: 'Same opening image, line and location. 48 hours to write 5 to 10 pages.',
    lede: 'Every writer gets the same opening image, line of dialogue and location at kickoff, then draws a genre. You have 48 hours to write a short script of 5 to 10 pages.',
    land: S.t.landLine,
    sealed: [{ k: 'Opening image', v: 'A phone ringing in an empty diner' }, { k: 'Line', v: '“You were supposed to be the lucky one.”' }, { k: 'Location', v: 'A place closing for good' }],
    elements_note: 'Judges score how well you used all three. Mark the page when you upload.',
    elements: [['Opening image', 'The first image on page 1, in your own words.'], ['Line of dialogue', 'Spoken word for word, by any character.'], ['Location', 'At least one scene has to happen there.']],
    rules: [['Length', '5 to 10 pages, title page not counted. About a minute of screen time per page.'], ['Format', 'Standard screenplay format, 12 pt Courier, as a PDF.'], ['Window', 'Every page written between kickoff and the deadline. Talking, research and character notes before kickoff are fine.'], ['Teams', 'Solo, or up to 3 co-writers. One script per team. You can co-write on more than one team.'], ['Blind read', 'No names on the title page. Jurors read every script without knowing who wrote it.'], ['Your rights', 'You keep all rights. Only loglines are public; full scripts go to jurors and, for finalists, to the table read cast.'], ['Late entries', '30-minute grace window after the deadline. Late scripts are read but can\'t win jury awards.']],
    draw: { label: 'The genre draw', note: 'Each writing team draws one genre at kickoff.', options: film.GENRES },
    fees: [['Early, until Thu Dec 31', '$10'], ['Regular, until Thu Jan 7', '$15'], ['IFC members, any time', '$5']],
    prizes: [['Best Script', '$300 · crest laurel · pro coverage'], ['Best Script runner-up', 'Silver laurel'], ['Honorable Mention', 'Bronze laurel'], ['Best Dialogue', 'Laurel'], ['Best Use of Required Elements', 'Laurel'], ['Audience Award', '$100 · laurel']],
    timeline: S.tl.map(x => ({ when: x.when, what: x.what, note: x.note })), roles: S.roles, checklist: S.check.map(c => c.t),
    checks: ['Every page was written during the 48 hours by the writers listed, and the script is our original work.', 'The title page has no names on it.'],
    rights: S.t.rights,
    entry_fields: [{ key: 'pages', label: 'Page count', hint: '9' }, { key: 'line_page', label: 'Line is spoken on page', hint: '6' }, { key: 'location_page', label: 'Location scene starts on page', hint: '2' }, { key: 'writers', label: 'Writers, kept hidden from jurors', hint: 'Written by …' }],
    uploads: [{ kind: 'script_pdf', label: 'Script PDF', hint: 'Standard format, 5 to 10 pages, no names on the title page', main: true }, { kind: 'poster', label: 'Cover image', hint: 'Optional, 2:3, for the archive' }],
    screening: { title: 'Ten Page Night Table Read', when: 'Sat Jan 23, 8:00 PM ET · six finalist scripts read live by community actors · about 2 hrs · free with sign-in',
      blocks: [['Finalists 1 to 3 read live', '8:00 PM', '3 scripts'], ['Talkback with those writers', '8:40 PM', ''], ['Finalists 4 to 6 read live', '8:55 PM', '3 scripts'], ['Talkback and audience vote opens', '9:35 PM', '']] },
    vote_note: 'Signed-in members pick up to 3 favorite readings. Voting opens at the table read.', fest: S.fest, year: S.year, word: 'script', team_word: 'writing team', crew_word: 'Pair Up',
  },
});
populate(ten, S, {
  criteria: scriptCrit, roles: S.roles, myTeam: "Paper Lantern Writers' Room", inviteFrom: 'Night Shift Pages', inviteRole: 'Co-writer', submittedAt: '2027-01-10T23:40:00.000Z',
  entries: [['Last Call at the Starlite', "Paper Lantern Writers' Room", 'On the diner\'s last night, the phone rings for a customer who died there in 1987.'],
    ['Ninety Seconds to Curtain', 'The Second Act', 'A stage manager has ninety seconds to replace the lead before the curtain rises.'],
    ['What the Lake Keeps', 'Blank Page Society', 'A lakeside bait shop closes for good, and the lake wants one more thing back.'],
    ['Exit Interview', 'Night Shift Pages', 'A fired employee runs her own exit interview, and nobody is allowed to leave.'],
    ['Closing Shift', "Smoke and Mirrors Writers' Room", 'Two cooks finish the last service of a restaurant only one of them knows is closing.']],
  fields: (i) => ({ pages: String(7 + (i % 4)), line_page: '6', location_page: '2' }),
});

// ---------- Actor: Same Sides: Last Train ----------
const A = T.actor;
const actorCrit = A.crit.map(c => [c[0], c[2]]);
const actorSrc = { ...A, teams: [], people: A.people };
const last = challenge({
  slug: 'same-sides-last-train', kind: 'actor', title: 'Same Sides: Last Train', status: 'signup', team_mode: 'solo', accent: '#FF9A8F', feedback_shared: true,
  dates: [['Sign up opens', '2026-11-18T00:00:00-05:00'], ['Sides released and circumstance draw', '2027-02-05T19:00:00-05:00'], ['Tape', '2027-02-05T19:00:00-05:00'], ['Upload deadline', '2027-02-07T19:00:00-05:00'], ['Showcase in the Theater', '2027-02-20T20:00:00-05:00'], ['Winners and laurels', '2027-02-26T20:00:00-05:00']],
  criteria: actorCrit,
  brief: {
    mark: 'SS', season: 'Winter 2027 · 48 hours', length_label: 'Under 3:00, one take',
    tagline: 'Same scene for everyone, one secret circumstance to play. 48 hours to send one self-tape.',
    lede: 'Every actor gets the same short scene at kickoff and draws one secret circumstance to play. You have 48 hours to send one self-tape. Judges compare the choices, not the camera.',
    land: A.t.landLine,
    sealed: [{ k: 'The scene', v: 'Two strangers, the last train out, 1.5 pages' }, { k: 'Roles', v: 'Mara or Theo, your pick' }, { k: 'Frame rule', v: 'Medium close-up, eye line just off lens' }],
    elements_note: 'Judges compare how each actor played the same scene. Your circumstance is private until winners.',
    elements: [['The sides', 'The same 1.5-page scene for everyone, two roles.'], ['Circumstance', 'One secret to play. Nobody watching is told what it is.'], ['Frame rule', 'Same framing for everyone, so the work is the difference.']],
    rules: [['Length', 'The scene as written, under 3:00, plus a slate of 10 seconds or less: your name and city.'], ['One take', 'One continuous take, no cuts inside the scene. Do as many takes as you like and send your best.'], ['Reader', 'Anyone off camera, in the room or on a call. Find one on the reader board. Readers don\'t enter.'], ['Setup', 'Landscape, eye level, plain background, clear sound. A phone is fine.'], ['Age', '18 and over for this challenge.'], ['Your tape', 'You keep all rights. Tapes show to signed-in members, and in the casting pool only if you opt in.']],
    draw: { label: 'The circumstance draw', note: 'Each actor draws one secret circumstance at kickoff.', options: A.genres },
    fees: [['Early, until Thu Jan 14', '$10'], ['Regular, until Thu Feb 4', '$15'], ['IFC members, any time', '$5']],
    prizes: [['Best Performance', '$300 · crest laurel · headshot session'], ['Best Performance runner-up', 'Silver laurel'], ['Honorable Mention', 'Bronze laurel'], ['Boldest Choice', 'Laurel'], ['Best Listening', 'Laurel'], ['Audience Award', '$100 · laurel']],
    timeline: A.tl.map(x => ({ when: x.when, what: x.what, note: x.note })), roles: A.roles, checklist: A.check.map(c => c.t),
    checks: ['The tape was recorded during the 48 hours and the performance is mine.', 'My reader agreed to be heard off camera.'],
    rights: A.t.rights, casting_pool: true,
    entry_fields: [{ key: 'role', label: 'Role', hint: 'Mara or Theo' }, { key: 'tape_length', label: 'Tape length', hint: '2:41' }, { key: 'reader', label: 'Reader, optional', hint: 'Name' }],
    uploads: [{ kind: 'tape', label: 'Self-tape', hint: 'MP4 or MOV, landscape, one take, under 3:00 with slate', main: true }, { kind: 'headshot', label: 'Headshot', hint: 'Optional, JPG or PNG' }],
    screening: { title: 'Same Sides Showcase', when: 'Sat Feb 20, 8:00 PM ET · the top 10 tapes back to back, then a Q&A with a guest casting director (sample) · free with sign-in',
      blocks: [['Top 10 tapes, same scene, back to back', '8:00 PM', '10 tapes'], ['Three takes on one moment, side by side', '8:30 PM', ''], ['Q&A with the guest casting director', '8:40 PM', ''], ['Circumstances revealed and audience vote opens', '9:10 PM', '']] },
    vote_note: 'Signed-in members pick up to 3 favorite tapes. Voting opens at the showcase.', fest: A.fest, year: A.year, word: 'tape', team_word: 'reader', crew_word: 'Reader board',
  },
});
populate(last, actorSrc, {
  criteria: actorCrit, roles: A.roles, submittedAt: '2027-02-07T22:10:00.000Z',
  entries: [['Mara · You just lied', null, 'Played the lie as relief, not guilt.', 'Sample actor A'], ['Theo · It is your last day', null, 'Every line is a goodbye he will not say.', 'Sample actor B'],
    ['Mara · You are afraid of them', null, 'Polite, quiet, and planning the exit.', 'Sample actor C'], ['Theo · You owe them money', null, 'Charming his way to the next stop.', 'Sample actor D']],
  awardEntry: (a) => a.team,
});

// ---------- Craft: the seven ----------
for (const k of craft) {
  const crit = k.crit.map(c => [c[0], c[1]]);
  challenge({
    slug: k.key, kind: 'craft', craft: k.key, title: k.name, status: k.open ? 'signup' : 'signup', team_mode: /Solo editors/.test(JSON.stringify(k.stats)) ? 'solo' : 'duo', max_team: 2, accent: k.c, feedback_shared: !!k.fb,
    dates: k.stages.map(s => [s.n, s.at]), criteria: crit,
    brief: {
      mark: k.t1, mark2: k.t2, group: k.group, craft_name: k.craft, season: k.craft + ' · ' + k.fest, tagline: k.card, lede: k.lede, art: k.art, font: k.bf,
      stats: k.stats, sealed: k.seal.map(s => ({ k: s.k, v: s.v, sealed: s.at === 1 })), seal_note: k.note, brief_line: k.brief,
      elements: k.el.map(e => [e[0], e[2] || '', e[1], !!e[3]]), rules: k.rules, spec: k.spec, material: k.mat, checks: k.checks,
      ai_question: k.extra ? k.extra.label : null, ai_options: k.extra ? k.extra.opts : null,
      timeline: k.stages.map((s, i) => ({ when: s.d, what: s.n, note: k.tl[i] })),
      uploads: [{ kind: k.key === 'key-art' ? 'poster' : (k.key === 'score-it' || k.key === 'sound-swap' ? 'score' : 'film'), label: k.up.l1.replace('Drop your ', '').replace(/^./, c => c.toUpperCase()), hint: k.up.h1, main: true },
        { kind: k.key === 'one-shot' ? 'camera_original' : k.key === 'key-art' ? 'crop' : k.key === 'sound-swap' ? 'stems' : k.key === 'micro-doc' ? 'release' : 'still', label: k.up.l2, hint: k.up.h2 }],
      prizes: [[k.top, 'Gold crest laurel'], ['Runner-up', 'Silver laurel'], ['Honorable Mention', 'Bronze laurel']], fees: [['IFC members', 'Free']],
      fest: k.fest, year: k.year, word: 'entry', top: k.top, watch: k.watch,
    },
  });
}

// ---------- the rest of the lists (sketch rows) and the archive ----------
const statusOf = (s) => /Judging/.test(s) ? 'judging' : /Screening/.test(s) ? 'judging' : 'signup';
for (const r of film.ROWS.filter(r => !r.key)) {
  challenge({ slug: r.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+$/, ''), kind: r.type, title: r.name, status: statusOf(r.state), accent: r.c, team_mode: r.type === 'actor' ? 'solo' : 'team',
    dates: [], criteria: [['Overall', 100]], brief: { mark: r.m, tagline: r.sub, state_label: r.state, next_label: r.next, coming_soon: /Coming soon/.test(r.state), fest: r.name.toUpperCase(), year: '2026' } });
}
for (const a of film.ARC) {
  if (a.live) continue;
  challenge({ slug: a.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+$/, '') + '-' + a.y, kind: a.type, title: a.name, status: 'archived', accent: null,
    dates: [], criteria: [['Overall', 100]], brief: { tagline: a.meta, winner_line: a.win, art: a.art, font: a.bf, year: a.y }, created_at: `${a.y}-06-01T00:00:00.000Z` });
}

const header = `-- IFC Challenges SAMPLE data (made by seed/build-seed.mjs from the four sketches).\n-- For the preview and local tests only. NEVER run this on a real database.\n-- Needs schema.sql and migrations/0002_app.sql first.\n`;
fs.writeFileSync(new URL('sample.sql', here), header + out.join('\n') + '\n');
console.log('sample.sql:', out.length, 'statements');
