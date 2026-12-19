// Switch rehearsal: the real data service (src/index.js) in Miniflare with a fresh local D1 and every migration applied,
// listening on a local port, seeded with a small realistic community through the service's own routes.
//
//   node rehearsal/serve.mjs [--port 8799] [--seed-out path/to/seed.json]
//
// Prints "READY <url>" once seeded, writes the people (ids, handles, session tokens) and the ids of what it made to the
// seed file, and keeps serving until it is stopped (Ctrl+C / SIGTERM). Outside calls (Brevo emails) are answered by a
// fake, so nothing leaves the machine; the emailed sign-in codes are read from the fake.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { Miniflare } from 'miniflare';

const root = new URL('..', import.meta.url).pathname;
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const PORT = Number(arg('--port', process.env.REHEARSAL_PORT ?? 8799));
const SEED_OUT = arg('--seed-out', process.env.REHEARSAL_SEED ?? root + 'rehearsal/seed.json');
// --no-module-rows leaves community_modules empty, as 0001-0006 leave it on a fresh D1 (to see the default-switch mismatch).
const MODULE_ROWS = !process.argv.includes('--no-module-rows');

// The same statement splitter as test/helpers.mjs (triggers kept whole).
function splitSql(sql) {
  const stmts = [];
  let cur = '';
  for (const line of sql.split('\n')) {
    if (/^\s*--/.test(line)) continue;
    cur += line.replace(/\s--\s.*$/, '') + '\n';
    const t = cur.trim();
    const inTrigger = /\bbegin\b/i.test(t) && !/\bend;\s*$/i.test(t);
    if (/;\s*$/.test(t) && !inTrigger) { stmts.push(t); cur = ''; }
  }
  return stmts;
}

const sentEmails = [];
const mf = new Miniflare({
  modules: true, scriptPath: root + 'src/index.js', modulesRoot: new URL('../../../', import.meta.url).pathname, // community-app/: kit modules sit outside cloudflare/data
  modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
  compatibilityDate: '2026-08-01', d1Databases: { DB: 'rehearsal-db-' + Date.now() },
  durableObjects: { PRESENCE: 'PresenceRoom' },
  host: '127.0.0.1', port: PORT,
  bindings: {
    ALLOWED_ORIGINS: 'http://localhost:3000,http://localhost:5173,http://127.0.0.1:5173',
    AUTH_SECRET: 'rehearsal-secret-that-is-long-enough-0123456789',
    BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test', EMAIL_CODES_PER_DAY: '500',
    APP_ORIGIN: 'http://localhost:5173',
  },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (u.hostname === 'api.brevo.com') { sentEmails.push(await req.json()); return new Response('{"messageId":"x"}', { status: 201 }); }
    return new Response('blocked in the rehearsal', { status: 599 });
  },
});
const url = String(await mf.ready).replace(/\/+$/, '');
const db = await mf.getD1Database('DB');
for (const f of readdirSync(root + 'migrations').sort()) {
  for (const s of splitSql(readFileSync(root + 'migrations/' + f, 'utf8'))) await db.prepare(s).run();
}

// ---- seeding through the routes ------------------------------------------------------------------------------------
let ipN = 0;
async function http(path, { method, token, body } = {}) {
  const headers = { 'cf-connecting-ip': '198.51.100.' + ((ipN++ % 200) + 1) };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url + path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  if (!res.ok) throw new Error(`seed step ${method ?? (body === undefined ? 'GET' : 'POST')} ${path} answered ${res.status}: ${text}`);
  return json;
}

/** Signs a person in the way the app does (POST /auth/email/start, the emailed code, POST /auth/email/verify). */
async function signIn(email, name) {
  await http('/auth/email/start', { body: { email } });
  const mail = [...sentEmails].reverse().find((m) => m.to?.[0]?.email === email);
  const code = /(\d{6})/.exec(mail?.subject ?? '')?.[1];
  if (!code) throw new Error('no sign-in code was emailed to ' + email);
  const v = await http('/auth/email/verify', { body: { email, code, name } });
  const me = await http('/viewer', { token: v.token });
  return { id: me.profile.id, handle: me.profile.handle, email, token: v.token, name };
}

const people = {};
people.admin = await signIn('rhea.admin@example.test', 'Rhea Admin');
people.mod = await signIn('milo.mod@example.test', 'Milo Mod');
people.ana = await signIn('ana.reyes@example.test', 'Ana Reyes');
people.ben = await signIn('ben.ito@example.test', 'Ben Ito');

// The first Super Admin can't be made through a route (Supabase's was set by hand too): one row, by hand.
await db.prepare("update profiles set platform_role = 'super_admin' where id = ?1").bind(people.admin.id).run();
const A = people.admin.token;
// The moderator: made by the Super Admin (setModerator).
await http(`/members/${people.mod.id}/moderator`, { token: A, body: { make: true } });

// The community switches as Supabase's migrations seeded them (community_modules rows; D1's migrations make none, and
// the data move copies Supabase's rows). Set through the Super Admin's own route (setCommunityModule).
const SUPABASE_MODULE_ROWS = {
  badges: false, casting: true, challenges: true, connections: true, demo_content: false, discovery: true, distributor_report_card: true,
  events: true, fiscal_sponsorship: false, front_site: true, jobs: true, lab_applications: true, languages: true, live: true, lounge_chat: true,
  member_location: true, member_perks: true, member_projects: true, member_score: false, members: true, newsletter: false, newsletter_signup: true,
  onboarding: false, polls: true, posthog: false, push_notifications: false, realtime_video: false, resources: true, rough_cuts: true,
  screening: true, turnstile: false, web_analytics: false,
};
if (MODULE_ROWS) for (const [id, on] of Object.entries(SUPABASE_MODULE_ROWS)) await http(`/admin/modules/${id}`, { token: A, body: { on } });

// The Lounge is a built-in Space (Supabase's seed migration made it); its row goes in by hand, like the tests do.
const LOUNGE = '33333333-3333-4333-8333-000000000001';
await db.prepare("insert into spaces (id, slug, name, tagline, description, visibility, kind, topics, created_at) values (?1, 'lounge', 'The Lounge', 'Say hi to everyone', 'The whole community, in one room.', 'members', 'lounge', '[]', ?2)")
  .bind(LOUNGE, new Date().toISOString()).run();

// A group Space with a moderator, made by the Super Admin (createSpace), then joined by the members (joinSpace).
const crew = await http('/admin/spaces', { token: A, body: {
  name: 'Crew Room', tagline: 'Find your next crew', description: 'Where members find cast and crew for their shoots.',
  visibility: 'members', moderatorIds: [people.mod.id],
} });
const spaceId = crew.id;
for (const key of ['ana', 'ben']) { await http(`/spaces/${spaceId}/join`, { token: people[key].token, body: {} }); await http(`/spaces/${LOUNGE}/join`, { token: people[key].token, body: {} }); }

// Posts and comments (createPost, addComment).
const post1 = await http('/posts', { token: people.ana.token, body: { body: 'Shooting a short in Brooklyn next month. Who has a gimbal?', audience: spaceId, media: null } });
const post2 = await http('/posts', { token: people.ben.token, body: { body: 'Welcome to everyone who joined this week!', audience: 'members', media: null } });
const comment1 = await http(`/posts/${post1.id}/comments`, { token: people.ben.token, body: { body: 'I have one, happy to lend it.' } });
await http(`/posts/${post1.id}/react`, { token: people.mod.token, body: { kind: 'applause' } });

// An event in the Space (createEvent, by the team).
const inDays = (d, h = 18) => { const t = new Date(Date.now() + d * 86400e3); t.setUTCHours(h, 0, 0, 0); return t.toISOString(); };
const event = await http('/events', { token: A, body: {
  title: 'Monthly Crew Meetup', kind: 'meetup', startsAt: inDays(10), endsAt: inDays(10, 21), location: 'Brooklyn, NY', online: false,
  spaceId, summary: 'Meet the crew, swap gear and plan shoots.', description: 'Bring your reel.', status: 'scheduled',
} });

// A project (createProjectFull), by the team (members need Collective+ Creator or Member projects on).
const projectId = await http('/project-create', { token: A, body: { d: {
  title: 'Night Bus', summary: 'A short about two strangers on the last bus home.', stageKey: 'pre_production', format: 'Short',
  genre: 'Drama', location: 'Brooklyn, NY', lookingFor: ['Cinematographer'], needs: [],
} } });

// A challenge (saveChallenge, by the team).
const challengeId = await http('/challenges', { token: A, body: {
  title: 'Weekly One-Location Challenge', kind: 'weekly', summary: 'Make a one-minute film in a single location.',
  kickoffAt: inDays(-1, 12), productionStartsAt: inDays(-1, 12), productionEndsAt: inDays(5, 12), deadlineAt: inDays(6, 12),
  kickoffLocation: 'Online', screeningLocation: 'Online', published: true,
} });

// A conversation between the two members (sendMessage): they share the Crew Room.
const conversationId = await http('/messages/send', { token: people.ana.token, body: { member: people.ben.id, body: 'Coffee before the shoot?' } });
await http('/messages/send', { token: people.ben.token, body: { member: people.ana.id, body: 'Sure, Saturday 9am?' } });

// The Lounge (postLounge).
await http('/lounge', { token: people.ben.token, body: { body: 'Hi all, new here!' } });

const seed = { url, moduleRows: MODULE_ROWS, lounge: LOUNGE, spaceId, postId: post1.id, otherPostId: post2.id, commentId: comment1.id, eventId: event.id, projectId, challengeId, conversationId, people };
writeFileSync(SEED_OUT, JSON.stringify(seed, null, 2));
console.log('READY ' + url);
console.log('SEED ' + SEED_OUT);

const stop = async () => { await mf.dispose(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
