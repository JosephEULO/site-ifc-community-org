// Media on the data service: piece 11 of moving the app to Cloudflare. The media Worker (cloudflare/media) keeps the
// files in R2; when its MEDIA_AUTH setting is "data" it asks these routes, with the member's own session token, who
// is asking and whether they may upload or read a file, exactly as it asked Supabase (public.can_upload_media and
// public.can_read_media) before. The profile and Space picture saves and the video link check live here too. Each
// route stands in for the Supabase function, row rule or trigger named next to it (20261112101800_media_storage.sql,
// 20261114183000_r2_media_access.sql, 20261117100000_challenges.sql, 20261114160000_staff_edits.sql,
// 20261112101500_page_admin.sql), with the same refusal words. Nothing here calls anything outside the database.
import { anyone, staffMayEditProfile } from '../policies.js';
import { json, readJson } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems, raiseProblems, pictureProblem, btrim } from '../rules/profile.js';
import { viewerOf, looksAfterSpace, seePost, spaceRows } from '../posts.js';
import { loadProfileRow, profileIsPublic } from '../profiles.js';
import { moduleAccessFor, meetsTier } from './community.js';
import { chatPhotosOn, deleteForMeOn } from './chat.js';
import { canReadFilmPoster } from './films.js';
import { canReadProjectFile, canUploadLookbook } from './projectDetails.js';
import { jobImagesOn, canSeeJob } from './listings.js';
import { chaptersOn } from './chapters.js';
import { FILE_PATH as FEEDBACK_FILE_PATH, bugReportV2On, isFeedbackFile, suggestionsOn } from './feedback.js';
import { isFeedbackCardShot } from './feedbackCard.js';
import { photoFileRule, photoNameTaken } from './profilePhotos.js';
import { isStudioPhotoPlace, studioPhotoRoutes } from './studioPhotos.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const parse = (s) => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return null; } };
/** The uuid test the storage rules use (lower case only, as Postgres' ~ with this pattern). */
const isUuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
/** Postgres split_part(s, '/', n): the n-th piece (from 1), or '' when there is none. */
const part = (s, n) => String(s ?? '').split('/')[n - 1] ?? '';
/** jsonb equality (key order doesn't count), for "is distinct from" on picture columns. */
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v ?? null));
const sameJson = (a, b) => canon(a) === canon(b);

// The rules behind the functions ------------------------------------------------------------------------------------

/** private.is_image_file_name */
const isImageFileName = (file) => /^[A-Za-z0-9_-]{8,64}\.(jpg|jpeg|png|webp|gif|avif|JPG|JPEG|PNG|WEBP|GIF|AVIF)$/.test(String(file ?? ''));

/** "exists (select 1 from public.profiles p where p.id = auth.uid() and p.deleted_at is not null)": a deleted account. */
const isDeleted = async (env, id) => Boolean(await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is not null').bind(id).first());

/** An event the member created, or one in a Space they moderate (the event branch of can_edit_hero_owner and can_edit_hero). */
const hostsEvent = async (env, v, eventId) => {
  const e = await env.DB.prepare('select created_by, space_id from events where id = ?1').bind(eventId).first();
  return Boolean(e) && (e.created_by === v.id || (e.space_id != null && v.moderates.has(e.space_id)));
};

/** private.can_edit_hero_owner(space, event, profile, site) */
/** A member's own banner, slides and picture, or a member's as staff, never another member of staff's (Joey, Nov 27). */
async function canEditMemberPictures(env, v, profileId) {
  if (!v.signedIn) return false;
  if (profileId === v.id) return true;
  const p = await env.DB.prepare('select platform_role from profiles where id = ?1').bind(profileId).first();
  return Boolean(p) && staffMayEditProfile(env, v.role, profileId, p.platform_role);
}

async function canEditHeroOwner(env, v, { space = null, event = null, profile = null, site = null }) {
  if (!v.signedIn) return false;
  if (profile != null) return canEditMemberPictures(env, v, profile);
  if (v.superAdmin) return true;
  if (site != null) return false;
  if (space != null) return v.staff || v.moderates.has(space);
  if (event != null) return v.staff || (await hostsEvent(env, v, event));
  return false;
}

/** private.can_edit_hero(slider) */
async function canEditHero(env, v, sliderId) {
  const h = await env.DB.prepare('select space_id, event_id, profile_id, project_id, site_slot from hero_sliders where id = ?1').bind(sliderId).first();
  if (!h) return false;
  if (h.profile_id != null) return canEditMemberPictures(env, v, h.profile_id);
  if (v.superAdmin) return true;
  if (h.site_slot != null) return false;
  if (h.space_id != null) return v.staff || v.moderates.has(h.space_id);
  if (h.event_id != null) return v.staff || (v.signedIn && (await hostsEvent(env, v, h.event_id)));
  if (h.project_id != null) return v.staff;
  return false;
}

const exists = async (env, table, id) => Boolean(await env.DB.prepare(`select 1 from ${table} where id = ?1`).bind(id).first());
const SITE_SLOTS = ['home_banner', 'home_lab_card', 'lab_banner', 'front_banner'];

/** private.can_write_picture(kind, owner, slot): who may put a banner or picture where. */
async function canWritePicture(env, v, kind, owner, slot) {
  if (!v.signedIn || !['banner', 'avatar'].includes(slot)) return false;
  if (await isDeleted(env, v.id)) return false;
  const uuid = isUuid(owner);
  switch (kind) {
    case 'profile': return uuid && Boolean(await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is null').bind(owner).first())
      && canEditHeroOwner(env, v, { profile: owner });
    case 'space': return uuid && (await exists(env, 'spaces', owner)) && canEditHeroOwner(env, v, { space: owner });
    case 'event': return uuid && (await exists(env, 'events', owner)) && canEditHeroOwner(env, v, { event: owner });
    case 'project': return uuid && (await exists(env, 'projects', owner)) && v.staff;
    case 'hero': return uuid && (await exists(env, 'hero_sliders', owner)) && canEditHero(env, v, owner);
    case 'site': return v.superAdmin && (SITE_SLOTS.includes(owner) || (slot === 'banner' && isStudioPhotoPlace(owner)));
    case 'resource': return uuid && (await exists(env, 'resources', owner)) && v.staff;
    // Rough Cuts Events (migration 0024): an event's cover picture, the Super Admin's to change.
    case 'rough_cut_event': return uuid && (await exists(env, 'rough_cut_events', owner)) && v.superAdmin;
    // Chapters (migrations 0029, 0040): a chapter's header picture (banner) and its own picture (avatar), the Super Admin's
    // and, while the switch is on, its coordinators'.
    case 'chapter': return uuid && (await exists(env, 'chapters', owner))
      && (v.superAdmin || ((await chaptersOn(env)) && Boolean(await env.DB.prepare('select 1 from chapter_coordinators where chapter_id = ?1 and profile_id = ?2').bind(owner, v.id).first())));
    default: return false;
  }
}

/** private.can_upload_media(name): an image into the incoming folder, at {member}/{post|portfolio|poster}/{file} or
 *  {member}/picture/{kind}/{owner}/{slot}/{file}. */
async function canUploadMedia(env, v, name) {
  const parts = String(name ?? '').split('/');
  const n = name ? parts.length : 0;
  if (!v.signedIn || n < 3 || parts[0] !== v.id || !isImageFileName(parts[n - 1])) return false;
  if (await isDeleted(env, v.id)) return false;
  switch (parts[1]) {
    case 'post': return n === 3;
    // Not under the name of a photo that is on their profile (PHOTOS-001): a saved photo keeps its picture.
    case 'portfolio': return n === 3 && !(await photoNameTaken(env, v.id, parts[2]));
    case 'poster': return n === 3 && v.superAdmin;
    case 'picture': return n === 6 && canWritePicture(env, v, parts[2], parts[3], parts[4]);
    default: return false;
  }
}

/** private.challenges_on: off unless its row says on. */
const challengesOn = async (env) => ((await env.DB.prepare("select enabled from community_modules where id = 'challenges'").first())?.enabled ?? 0) === 1;

/** private.can_upload_challenge_script(path): an active, human member's own script, at {challenge}/{member}/{file}, for a
 *  published Script to Screen challenge between its kickoff and its deadline, while challenges are on. */
async function canUploadChallengeScript(env, v, path) {
  if (!v.signedIn || v.gone || v.isAi || part(path, 2) !== v.id) return false;
  const c = await env.DB.prepare("select kickoff_at, deadline_at from challenges where id = ?1 and kind = 'script_to_screen' and published = 1").bind(part(path, 1)).first();
  if (!c || !(await challengesOn(env))) return false;
  const now = Date.now();
  return now >= Date.parse(c.kickoff_at) && now <= Date.parse(c.deadline_at);
}

/** private.can_read_challenge_script(path): its writer, or the challenge team (private.challenges_staff). */
const canReadChallengeScript = async (env, v, path) => (v.signedIn && part(path, 2) === v.id) || v.superAdmin || (v.staff && (await challengesOn(env)));

/** private.can_read_post_file(name): their own upload, or a file of a post they may see (private.can_see_post). */
async function canReadPostFile(env, v, name) {
  if (v.signedIn && part(name, 1) === v.id) return true;
  // chat_photos: a photo sent in a direct message, for the two people in that conversation. With
  // delete_notifications_messages on, not for a member who deleted that message or the conversation for themselves.
  const gone = (await deleteForMeOn(env))
    ? ' and (m.cleared_at is null or d.created_at > m.cleared_at) and not exists (select 1 from direct_message_hides h where h.message_id = d.id and h.profile_id = ?2)'
    : '';
  if (v.signedIn && (await chatPhotosOn(env)) && await env.DB.prepare(`select 1 from direct_messages d join conversation_members m on m.conversation_id = d.conversation_id and m.profile_id = ?2
    where d.image_path = ?1 and d.hidden_at is null${gone} limit 1`).bind(name, v.id).first()) return true;
  const { results } = await env.DB.prepare('select post_id from post_files where path = ?1').bind(name).all();
  for (const f of results) if (await seePost(env, v, f.post_id)) return true;
  // screening_film_details: a Screening Room film's poster, for anyone who may watch the film (Joey, Nov 28).
  return canReadFilmPoster(env, v, name);
}

/** private.can_read_portfolio_file(name): their own, or a member whose full profile the asker may see (sees_full_profile). */
const isBugScreenshot = async (env, path) => Boolean(await env.DB.prepare('select 1 from bug_report_screenshots where path = ?1').bind(path).first());
/** A job post's image: anyone who may see one of the jobs it is on, while the job_images switch is on (Joey, Nov 28). */
async function canReadJobImage(env, v, path) {
  const { results } = await env.DB.prepare('select job_id from job_images where path = ?1').bind(path).all();
  if (!results.length || !(await jobImagesOn(env))) return false;
  for (const r of results) if (await canSeeJob(env, v, r.job_id)) return true;
  return false;
}
async function canReadPortfolioFile(env, v, name, actor) {
  const owner = part(name, 1);
  if (!isUuid(owner)) return false;
  // A photo on a member's profile (profile_photos, PHOTOS-001) has its own rule: who the member shows it to, blocks, and
  // photos a moderator hid. Every other portfolio file keeps the rule below.
  const photo = await photoFileRule(env, actor, name);
  if (photo !== null) return photo;
  // A deleted member's files are on their way out of the storage: nobody's but the Super Admin's until they are gone.
  if (await isDeleted(env, owner)) return v.superAdmin;
  return v.signedIn || (await profileIsPublic(env, owner));
}

/** private.can_read_resource(resource): the team, or a member with full access to the library who meets its tier. */
async function canReadResource(env, v, resourceId) {
  if (!v.signedIn) return false;
  const r = await env.DB.prepare('select min_tier from resources where id = ?1 and trashed_at is null').bind(resourceId).first();
  if (!r) return false;
  return v.staff || ((await moduleAccessFor(env, v, 'resources')) === 'full' && (await meetsTier(env, v, r.min_tier)));
}

/** public.can_read_media(bucket, path), plus the challenge-scripts bucket (private.can_read_challenge_script), which on
 *  Supabase was Storage's own row rule and so never went through can_read_media. */
async function canReadMedia(env, v, bucket, path, actor) {
  switch (bucket) {
    case 'pictures': return true;
    // A bug report's screenshot is also read by the support team (moderators and the Super Admin); the reporter reads it
    // as its owner (Joey, Nov 28: screenshots on Report a Bug).
    // A project's image and banner (project_details, Joey Nov 28): whoever may see the project.
    // A job post's image is read by whoever may see the job (Joey, Nov 28: images on job posts).
    // A screenshot on a bug report or an idea (bug_report_v2, feature_suggestions): the team reads it too.
    // A screenshot sent with the Send Feedback card (feedback_card, any kind, a question too): the team reads it too.
    case 'post-images': return (await canReadPostFile(env, v, path)) || (v.staff && ((await isBugScreenshot(env, path)) || (await isFeedbackFile(env, 'post-images', path)) || (await isFeedbackCardShot(env, path))))
      || (await canReadProjectFile(env, v, 'image_path', path)) || (await canReadProjectFile(env, v, 'banner_path', path))
      || canReadJobImage(env, v, path);
    // A project's lookbook or pitch deck PDF: its uploader, or whoever may see the project (project_details, Joey Nov 28).
    case 'project-files': return (v.signedIn && part(path, 1) === v.id) || canReadProjectFile(env, v, 'lookbook_path', path);
    // A file on a bug report or an idea: its uploader, or the team once it is attached to one.
    case 'feedback-files': return (v.signedIn && part(path, 1) === v.id) || (v.staff && (await isFeedbackFile(env, 'feedback-files', path)));
    case 'portfolio': return canReadPortfolioFile(env, v, path, actor);
    case 'originals': return v.superAdmin;
    case 'resources': {
      if (!v.signedIn) return false;
      const { results } = await env.DB.prepare('select resource_id from resource_versions where file_path = ?1').bind(path).all();
      for (const x of results) if (await canReadResource(env, v, x.resource_id)) return true;
      return false;
    }
    case 'challenge-scripts': return canReadChallengeScript(env, v, path);
    default: return false;
  }
}

/** private.is_reel_link (Postgres' "." matches a line break too, hence the s flag). */
const REEL = [
  /^https:\/\/((www|m)\.)?youtube\.com\/(watch\?([^#]*&)?v=|shorts\/|live\/|embed\/)[A-Za-z0-9_-]{11}([?&#/].*)?$/s,
  /^https:\/\/youtu\.be\/[A-Za-z0-9_-]{11}([?#].*)?$/s,
  /^https:\/\/(www\.)?vimeo\.com\/((channels\/[^/]+|groups\/[^/]+\/videos)\/)?[0-9]{5,12}(\/[0-9a-f]{6,20})?\/?([?#].*)?$/s,
  /^https:\/\/player\.vimeo\.com\/video\/[0-9]{5,12}\/?([?#].*)?$/s,
];
const isReelLink = (url) => REEL.some((re) => re.test(url));

/** private.player_site(url): which player shows a link, or null when none can. */
export function playerSite(url) {
  if (url == null || /\s/.test(url)) return null;
  const host = /^[A-Za-z]+:\/\/([^/?#]*)/s.exec(url)?.[1] ?? '@';
  if (host.includes('@')) return null;
  if (isReelLink(url.replace(/^http:\/\//, 'https://'))
    || /^https?:\/\/((www|m|music)\.)?(youtube\.com|youtube-nocookie\.com)\/(watch\?([^#]*&)?v=[A-Za-z0-9_-]{11}([&#].*)?|(shorts|embed|live|v)\/[A-Za-z0-9_-]{11}([/?#].*)?)$/s.test(url)
    || /^https?:\/\/((www|m|music)\.)?youtu\.be\/[A-Za-z0-9_-]{11}([/?#].*)?$/s.test(url)) {
    return /vimeo\.com\//.test(url) ? 'Vimeo' : 'YouTube';
  }
  if (/^https?:\/\/((www|m)\.)?soundcloud\.com\/[A-Za-z0-9_-]{1,100}\/[A-Za-z0-9_-]{1,100}(\/[A-Za-z0-9_-]{1,100})?\/?([?#].*)?$/s.test(url)) return 'SoundCloud';
  if (/^https?:\/\/open\.spotify\.com\/(intl-[a-z]{2}(-[a-z]{2})?\/)?(track|album|playlist|episode|show|artist)\/[A-Za-z0-9]{22}\/?([?#].*)?$/s.test(url)) return 'Spotify';
  if (/^https?:\/\/[a-z0-9-]{1,60}\.bandcamp\.com\/(track|album)\/[a-z0-9-]{1,120}\/?([?#].*)?$/s.test(url)) return 'Bandcamp';
  if (/^https:\/\/[^?#]+\.(mp4|webm|mov|m4v|mp3|wav|m4a|aac|ogg|oga|opus|flac)([?#].*)?$/is.test(url)) return 'Media file';
  return null;
}

// The media Worker's two questions ----------------------------------------------------------------------------------

/** public.can_upload_media(path), or private.can_upload_challenge_script(path) for bucket "challenge-scripts" (Storage's
 *  insert rule on that bucket). Also says who is asking, which the Worker needs to check the path's owner: one call
 *  where the Supabase mode needed two (/auth/v1/user, then the rpc). Visitors get no. */
async function canUpload({ env, actor, request }) {
  const d = await readJson(request);
  const v = await viewerOf(env, actor);
  const path = typeof d.path === 'string' ? d.path : '';
  const allowed = d.bucket === 'challenge-scripts' ? await canUploadChallengeScript(env, v, path)
    : d.bucket === 'project-files' ? await canUploadLookbook(env, v, path)
      : d.bucket === 'feedback-files' ? await canUploadFeedbackFile(env, v, path) : await canUploadMedia(env, v, path);
  return json({ allowed: Boolean(allowed), user_id: v.id });
}

/**
 * A file for a bug report or an idea (switches bug_report_v2 and feature_suggestions): a signed-in member's own
 * {member}/{file}.{pdf,txt,log,mp4,webm,mov}, while either switch is on. Not while viewing as a member level.
 */
async function canUploadFeedbackFile(env, v, path) {
  if (!v.signedIn || v.viewAs || !FEEDBACK_FILE_PATH.test(path) || path.split('/')[0] !== v.id) return false;
  return (await bugReportV2On(env)) || (await suggestionsOn(env));
}

/** public.can_read_media(bucket, path), for a visitor (no token) or a member. */
async function canRead({ env, actor, request }) {
  const d = await readJson(request);
  const v = await viewerOf(env, actor);
  const allowed = await canReadMedia(env, v, typeof d.bucket === 'string' ? d.bucket : '', typeof d.path === 'string' ? d.path : '', actor);
  return json({ allowed: Boolean(allowed), user_id: v.id });
}

/** public.video_link_site(url): the database's own check of a video or audio link, by its address only. */
async function videoLink({ request }) {
  const d = await readJson(request, 8 * 1024);
  return json({ site: typeof d.url === 'string' ? playerSite(btrim(d.url)) : null });
}

// Pictures ----------------------------------------------------------------------------------------------------------

const OWN_PICTURES = 'You can only change your own pictures.';
const SPACE_PICTURES = 'Only moderators and the super-admin can change this Space’s pictures.';
const BAD_PICTURE = 'That picture can’t be used.';

/**
 * setMemberPicture: "edit own profile, or pictures as a moderator" on profiles (the row is also read with the profile
 * read rules: trashed members only by themselves, demo people only while demo content is on), guard_profile (a deleted
 * account, private.picture_problem), audit_profile (only when it is someone else's picture) with note_audit_change's
 * before and after on that line. Answers the profile as GET /profiles/:id does, which the app maps with toMember.
 */
async function setMemberPicture({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const p = isUuid(params.id) ? await env.DB.prepare('select id, display_name, avatar, banner, deleted_at, trashed_at, is_demo, platform_role from profiles where id = ?1').bind(params.id).first() : null;
    if (!v.signedIn || !p || (p.trashed_at && p.id !== v.id) || (p.is_demo === 1 && !v.demo)) refuse(OWN_PICTURES);
    // Staff change members' pictures, never another member of staff's (Joey, Nov 27).
    if (p.id !== v.id && !(await staffMayEditProfile(env, v.role, p.id, p.platform_role))) refuse(OWN_PICTURES);
    if (d.slot !== 'avatar' && d.slot !== 'banner') refuse(BAD_PICTURE);
    if (p.deleted_at) refuse('This account was deleted.');
    const column = d.slot;
    const next = d.picture ?? null;
    const old = parse(p[column]);
    if (!sameJson(old, next)) {
      raiseProblems([pictureProblem(next)].filter(Boolean));
      const out = [env.DB.prepare(`update profiles set ${column} = ?2 where id = ?1`).bind(p.id, next === null ? null : JSON.stringify(next))];
      if (p.id !== v.id) {
        const what = column === 'avatar' ? 'profile picture' : 'banner';
        out.push(auditStatement(env, v.id, 'member', `${next === null ? 'Removed' : 'Changed'} ${p.display_name}'s ${what}`,
          { kind: 'member', target: p.id, before: { [column]: old }, after: { [column]: next } }));
      }
      await env.DB.batch(out);
    }
    return json(await loadProfileRow(env, actor, p.id));
  });
}

/** private.can_see_space, with the demo and trash rules on spaces (the row an update can reach). */
async function canSeeSpace(env, v, s) {
  if (!s || (s.trashed_at && !v.superAdmin) || (s.is_demo === 1 && !v.demo)) return false;
  if (s.visibility !== 'private' || v.superAdmin || looksAfterSpace(v, s.id)) return true;
  return v.signedIn && Boolean(await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(s.id, v.id).first());
}

/**
 * setSpacePicture: "super-admin, Space moderators and moderators edit Spaces", guard_space (pictures and the gradient are
 * theirs to change), the banner_shade check (0 to 80), and audit_space (banner, picture, gradient, in that order) with
 * note_audit_change's before and after on the first line. Answers the Space as SPACE_SELECT gave it, for toSpace.
 */
async function setSpacePicture({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const s = isUuid(params.id) ? await env.DB.prepare('select * from spaces where id = ?1').bind(params.id).first() : null;
    if (!v.signedIn || !(await canSeeSpace(env, v, s)) || !(v.superAdmin || v.staff || v.moderates.has(s.id))) refuse(SPACE_PICTURES);
    if (d.slot !== 'avatar' && d.slot !== 'banner') refuse(BAD_PICTURE);
    const column = d.slot === 'banner' ? 'cover' : 'icon';
    const next = d.picture ?? null;
    // Stricter than Supabase, which kept any JSON in cover and icon: the same picture rule as profiles and events.
    raiseProblems([pictureProblem(next)].filter(Boolean));
    let shade = s.banner_shade;
    if (d.slot === 'banner' && next !== null && d.shade !== undefined && d.shade !== null) {
      shade = Math.round(Number(d.shade));
      if (!Number.isFinite(shade) || shade < 0 || shade > 80) refuse('The gradient goes from 0 to 80%.');
    }
    const old = parse(s[column]);
    const before = {}; const after = {};
    if (!sameJson(old, next)) { before[column] = old; after[column] = next; }
    if (shade !== s.banner_shade) { before.banner_shade = s.banner_shade; after.banner_shade = shade; }
    if (Object.keys(after).length) {
      const lines = [];
      if ('cover' in after) lines.push([`Changed the banner of ${s.name}`, null]);
      if ('icon' in after) lines.push([`Changed the picture of ${s.name}`, null]);
      if ('banner_shade' in after) lines.push([`Changed the banner gradient of ${s.name}`, `${s.banner_shade}% → ${shade}%`]);
      await env.DB.batch([
        env.DB.prepare(`update spaces set ${column} = ?2, banner_shade = ?3 where id = ?1`).bind(s.id, next === null ? null : JSON.stringify(next), shade),
        ...lines.map(([summary, detail], i) => auditStatement(env, v.id, 'space', summary,
          i === 0 ? { detail, kind: 'space', target: s.id, before, after } : { detail })),
      ]);
    }
    return json((await spaceRows(env, [s.id])).get(s.id));
  });
}

export const mediaRoutes = [
  { method: 'POST', path: '/media/can-upload', module: 'media', allow: anyone, handler: canUpload },
  { method: 'POST', path: '/media/can-read', module: 'media', allow: anyone, handler: canRead },
  { method: 'POST', path: '/media/video-link', module: 'media', allow: anyone, handler: videoLink },
  { method: 'POST', path: '/profiles/:id/picture', module: 'accounts', allow: anyone, handler: setMemberPicture },
  { method: 'POST', path: '/spaces/:id/picture', module: 'spaces', allow: anyone, handler: setSpacePicture },
  ...studioPhotoRoutes,
];
