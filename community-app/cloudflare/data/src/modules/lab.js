// Indie Film Lab applications and moderator changes: the rest of piece 2. Ported from submit_lab_application,
// review_lab_application, set_moderator and the row rules on lab_applications, its history, internal notes and the
// email outbox (20261112101900_lab_for_real.sql). Only the Super Admin's decision changes an application.
import { member, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { moduleOn } from '../modules.js';
import { sha256Hex } from '../actor.js';
import { loadProfileRow, fromRow, PROFILE_COLUMNS } from '../profiles.js';
import { Problems, chars, btrim } from '../rules/profile.js';
import { labAnswerProblems } from '../rules/content.js';
import { byIds } from '../posts.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const nameOf = async (env, id) => (await env.DB.prepare('select display_name from profiles where id = ?1').bind(id).first())?.display_name ?? 'a member';

/** Application rows in supabaseApi.ts's ApplicationRow shape. Internal notes only reach the Super Admin. */
async function applicationRows(env, actor, apps) {
  if (!apps.length) return [];
  const ids = apps.map((a) => a.id);
  const events = await byIds(env, `select e.*, p.display_name as actor_name from lab_application_events e left join profiles p on p.id = e.actor_id
    where e.application_id in ({ids}) order by e.at, e.id`, ids);
  const notes = actor.role === 'super_admin' ? await byIds(env, 'select event_id, note from lab_application_notes where event_id in ({ids})', events.map((e) => e.id)) : [];
  const inviters = new Map((await byIds(env, 'select id, display_name from profiles where id in ({ids})', apps.map((a) => a.invited_by))).map((p) => [p.id, p]));
  return apps.map((a) => ({
    id: a.id, profile_id: a.profile_id, status: a.status, answers: JSON.parse(a.answers), reviewer_message: a.reviewer_message,
    submitted_at: a.submitted_at, updated_at: a.updated_at, invited_by: a.invited_by,
    inviter: a.invited_by && inviters.has(a.invited_by) ? inviters.get(a.invited_by) : null,
    lab_application_events: events.filter((e) => e.application_id === a.id).map((e) => ({
      id: e.id, at: e.at, actor_id: e.actor_id, action: e.action, note: e.note, from_status: e.from_status, to_status: e.to_status,
      actor: e.actor_name ? { display_name: e.actor_name } : null,
      lab_application_notes: notes.filter((n) => n.event_id === e.id).map((n) => ({ note: n.note })),
    })),
  }));
}

const loadApplication = async (env, actor, id) =>
  (await applicationRows(env, actor, [await env.DB.prepare('select * from lab_applications where id = ?1').bind(id).first()].filter(Boolean)))[0] ?? null;

/** private.queue_email: one email waiting in the outbox (nothing is sent until an email service is connected). */
const queueEmail = (env, template, recipient, application, data) => env.DB.prepare(`insert into email_outbox (template, profile_id, application_id, data, created_at)
  select ?1, p.id, ?3, json_patch(json_object('firstName', coalesce(nullif(trim(substr(trim(p.display_name), 1, instr(trim(p.display_name) || ' ', ' ') - 1)), ''), 'there')), ?4), ?5
  from profiles p where p.id = ?2 and p.deleted_at is null and p.is_ai = 0`).bind(template, recipient, application, JSON.stringify(data ?? {}), nowIso());

const ownApplication = (env, id) => env.DB.prepare('select * from lab_applications where profile_id = ?1').bind(id).first();

/** getMyApplication ("see your own application") */
async function mine({ env, actor }) {
  const a = await ownApplication(env, actor.id);
  return json(a ? (await applicationRows(env, actor, [a]))[0] : null);
}

/** getApplyState: where the viewer's application stands, and whether applications are open. */
async function applyState({ env, actor }) {
  const a = await ownApplication(env, actor.id);
  return json({ status: a?.status ?? null, open: await moduleOn(env, 'lab_applications') });
}

/** public.submit_lab_application */
async function submit({ env, actor, request }) {
  return run(async () => {
    const { answers, invite = null } = await readJson(request, 48 * 1024);
    const me = await env.DB.prepare('select is_ai, deleted_at from profiles where id = ?1').bind(actor.id).first();
    if (me?.is_ai === 1) refuse('AI accounts can\'t apply to Indie Film Lab.');
    if (!(await moduleOn(env, 'lab_applications'))) refuse('Lab applications are paused right now.');
    if (await env.DB.prepare("select 1 from space_members sm join spaces s on s.id = sm.space_id where s.kind = 'lab' and sm.profile_id = ?1").bind(actor.id).first()) {
      refuse('You\'re already in Indie Film Lab.');
    }
    const problems = labAnswerProblems(answers);
    if (problems.length) refuse(`Please fix: ${problems.join('; ')}`);
    const existing = await ownApplication(env, actor.id);
    if (existing && existing.status === 'declined') refuse('You\'ve already applied, and a declined application can\'t be sent again from the app.');
    if (existing && existing.status !== 'more_information_requested') refuse('You\'ve already applied. Joseph reviews every application personally.');
    let inv = null;
    if (!existing && btrim(String(invite ?? '')) !== '') {
      inv = await env.DB.prepare(`select i.*, s.kind from space_invites i join spaces s on s.id = i.space_id where lower(hex(i.token_hash)) = ?1`)
        .bind(await sha256Hex(String(invite))).first();
      if (!inv || inv.kind !== 'lab') refuse('This invite link isn\'t for Indie Film Lab. You can still apply without it.');
      if (inv.revoked_at) refuse('This invite link was turned off. You can still apply without it.');
      if (inv.expires_at <= nowIso()) refuse('This invite link has expired. You can still apply without it.');
      if (inv.use_count >= inv.max_uses) refuse('This invite link has been used as many times as it allows. You can still apply without it.');
    }
    const now = nowIso();
    const id = existing?.id ?? crypto.randomUUID();
    const name = await nameOf(env, actor.id);
    const inviter = inv ? await nameOf(env, inv.created_by) : null;
    const out = existing
      ? [
        env.DB.prepare("update lab_applications set answers = ?2, status = 'pending', reviewer_message = null, updated_at = ?3 where id = ?1").bind(id, JSON.stringify(answers), now),
        env.DB.prepare("insert into lab_application_events (application_id, actor_id, action, from_status, to_status, at) values (?1, ?2, 'resubmitted', ?3, 'pending', ?4)").bind(id, actor.id, existing.status, now),
      ]
      : [
        env.DB.prepare('insert into lab_applications (id, profile_id, answers, invited_by, invite_id, submitted_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?6)')
          .bind(id, actor.id, JSON.stringify(answers), inv?.created_by ?? null, inv?.id ?? null, now),
        env.DB.prepare("insert into lab_application_events (application_id, actor_id, action, from_status, to_status, at) values (?1, ?2, 'submitted', null, 'pending', ?3)").bind(id, actor.id, now),
      ];
    if (inv) {
      out.push(env.DB.prepare('update space_invites set use_count = use_count + 1 where id = ?1').bind(inv.id));
      out.push(env.DB.prepare('insert or ignore into space_invite_uses (invite_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(inv.id, actor.id, now));
      out.push(auditStatement(env, actor.id, 'invite', `${name} applied to Indie Film Lab through an invite link`,
        { detail: `Link ending in …${inv.token_hint}, made by ${inviter}. Applying grants nothing: Joseph decides.` }));
    }
    out.push(auditStatement(env, actor.id, 'lab', existing ? 'Lab application sent again' : 'Lab application sent',
      { detail: `Applicant: ${name}. ${existing?.status ?? 'new'} → pending.${inv ? ` Invited by ${inviter}.` : ''}` }));
    out.push(queueEmail(env, 'lab_received', actor.id, id, { again: Boolean(existing) }));
    await env.DB.batch(out);
    return json(await loadApplication(env, actor, id));
  });
}

const NEXT = { approve: ['approved', 'approved'], decline: ['declined', 'declined'], reopen: ['pending', 'reopened'], request_info: ['more_information_requested', 'info_requested'] };
const ALLOWED = { pending: ['approve', 'decline', 'request_info'], more_information_requested: ['approve', 'decline'], declined: ['approve', 'reopen'], approved: ['decline', 'reopen'] };

/** public.review_lab_application: the Super Admin's decision, its history line, Lab membership and the email. */
async function review({ env, actor, request, params }) {
  return run(async () => {
    const { decision, note = '', internalNote = '' } = await readJson(request, 32 * 1024);
    const me = await env.DB.prepare('select is_ai from profiles where id = ?1').bind(actor.id).first();
    if (me?.is_ai === 1) refuse('AI accounts can\'t decide Lab applications. Only the Super Admin can.');
    const app = isId(params.id) ? await env.DB.prepare('select * from lab_applications where id = ?1').bind(params.id).first() : null;
    if (!app) refuse('Application not found.');
    if (app.profile_id === actor.id) refuse('You can\'t decide your own application.');
    const clean = btrim(String(note ?? ''));
    const privateNote = btrim(String(internalNote ?? ''));
    if (chars(clean) > 3000) refuse('Keep the message under 1000 characters.');
    if (chars(privateNote) > 3000) refuse('Keep the internal note under 1000 characters.');
    if (!(ALLOWED[app.status] ?? []).includes(decision)) refuse(`That decision isn't possible for an application that is ${app.status}.`);
    if (decision === 'request_info' && clean === '') refuse('Say what information you need, so the applicant knows what to add.');
    if (decision === 'reopen' && clean !== '') refuse('Moving an application back to pending sends no message. Use the internal note instead.');
    const [next, act] = NEXT[decision];
    const lab = await env.DB.prepare("select id from spaces where kind = 'lab'").first();
    const now = nowIso();
    const out = [
      env.DB.prepare('update lab_applications set status = ?2, updated_at = ?3, reviewer_message = ?4 where id = ?1').bind(app.id, next, now, decision === 'reopen' ? null : clean || null),
      env.DB.prepare('insert into lab_application_events (application_id, actor_id, action, note, from_status, to_status, at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
        .bind(app.id, actor.id, act, clean || null, app.status, next, now),
    ];
    if (privateNote) out.push(env.DB.prepare('insert into lab_application_notes (event_id, note) select max(id), ?2 from lab_application_events where application_id = ?1').bind(app.id, privateNote));
    if (lab && decision === 'approve') out.push(env.DB.prepare('insert or ignore into space_members (space_id, profile_id, joined_at) values (?1, ?2, ?3)').bind(lab.id, app.profile_id, now));
    else if (lab && app.status === 'approved') out.push(env.DB.prepare('delete from space_members where space_id = ?1 and profile_id = ?2').bind(lab.id, app.profile_id));
    const summary = { approved: 'Approved a Lab application', declined: 'Declined a Lab application', reopened: 'Moved a Lab application back to pending' }[act] ?? 'Asked for more information on a Lab application';
    out.push(auditStatement(env, actor.id, 'lab', summary, {
      detail: `Applicant: ${await nameOf(env, app.profile_id)}. ${app.status} → ${next}.`
        + (app.status === 'approved' ? ' Lab access removed.' : decision === 'approve' ? ' Lab access granted.' : '')
        + (clean ? ` Message to the applicant: "${clean}".` : '') + (privateNote ? ` Internal note: "${privateNote}".` : ''),
    }));
    if (decision === 'approve') out.push(queueEmail(env, 'lab_approved', app.profile_id, app.id, { message: clean || null }));
    else if (decision === 'decline') out.push(queueEmail(env, 'lab_declined', app.profile_id, app.id, { message: clean || null, wasApproved: app.status === 'approved' }));
    else if (decision === 'request_info') out.push(queueEmail(env, 'lab_info_requested', app.profile_id, app.id, { message: clean }));
    await env.DB.batch(out);
    return json(await loadApplication(env, actor, app.id));
  });
}

/** listApplications: the review queue, newest change first, each with the applicant's profile. */
async function list({ env, actor, url }) {
  const status = url.searchParams.get('status');
  const apps = (await (status
    ? env.DB.prepare('select * from lab_applications where status = ?1 order by updated_at desc').bind(status)
    : env.DB.prepare('select * from lab_applications order by updated_at desc')).all()).results;
  const rows = await applicationRows(env, actor, apps);
  const out = [];
  for (const r of rows) {
    const applicant = await loadProfileRow(env, actor, r.profile_id);
    if (applicant) out.push({ ...r, applicant });
  }
  return json(out);
}

/** getLabEmails: the email outbox ("Super Admins read the email outbox"). */
async function emails({ env, url }) {
  const app = url.searchParams.get('application');
  const sql = `select e.id, e.template, e.application_id, e.data, e.status, e.created_at, e.sent_at, p.id as rid, p.display_name as rname
    from email_outbox e left join profiles p on p.id = e.profile_id ${app ? 'where e.application_id = ?1' : ''} order by e.id desc`;
  const rows = (await (app ? env.DB.prepare(sql).bind(app) : env.DB.prepare(sql)).all()).results;
  return json(rows.map((r) => ({
    id: r.id, template: r.template, application_id: r.application_id, data: JSON.parse(r.data || '{}'), status: r.status, created_at: r.created_at, sent_at: r.sent_at,
    recipient: r.rid ? { id: r.rid, display_name: r.rname } : null,
  })));
}

/** public.set_moderator, with private.guard_profile's role rules and audit_profile's line. */
async function setModerator({ env, actor, request, params }) {
  return run(async () => {
    const { make } = await readJson(request);
    const p = isId(params.id) ? await env.DB.prepare(`select ${PROFILE_COLUMNS.join(', ')} from profiles where id = ?1`).bind(params.id).first() : null;
    if (!p) refuse('Member not found.');
    const next = make ? 'moderator' : 'member';
    if (p.platform_role === 'super_admin') refuse('The super-admin role can\'t be given or taken here.');
    if (p.platform_role !== next) {
      await env.DB.batch([
        env.DB.prepare('update profiles set platform_role = ?2 where id = ?1').bind(p.id, next),
        auditStatement(env, actor.id, 'member', make ? `Made ${p.display_name} a moderator` : `Removed ${p.display_name} as a moderator`,
          { kind: 'member', target: p.id, before: { platform_role: p.platform_role }, after: { platform_role: next } }),
      ]);
    }
    return json(fromRow({ ...p, platform_role: next }));
  });
}

export const labRoutes = [
  { method: 'GET', path: '/lab/mine', module: 'lab', allow: member, handler: mine },
  { method: 'GET', path: '/lab/apply-state', module: 'lab', allow: member, handler: applyState },
  { method: 'POST', path: '/lab/apply', module: 'lab', allow: member, handler: submit },
  { method: 'GET', path: '/lab/applications', module: 'lab', allow: superAdmin, handler: list },
  { method: 'POST', path: '/lab/applications/:id/review', module: 'lab', allow: superAdmin, handler: review },
  { method: 'GET', path: '/lab/emails', module: 'lab', allow: superAdmin, handler: emails },
  { method: 'POST', path: '/members/:id/moderator', module: 'accounts', allow: superAdmin, handler: setModerator },
];
