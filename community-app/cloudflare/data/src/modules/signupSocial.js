// KC-008: the sign-up card's social profile (a platform and an https address) and the "why joining" Other answer
// (migration 0093). Shared by the website copy (frontSiteSync.js), the card list (onboarding.js) and the Super Admin's
// edit (signupCardEdit.js). Every reader checks the columns exist first, so a database before 0093 is left as it was.
export const SOCIAL_PLATFORMS = ['instagram', 'tiktok', 'youtube', 'vimeo', 'linkedin', 'x', 'facebook', 'other'];
export const SOCIAL_URL_MAX = 300;
export const WHY_OTHER_MAX = 200;
export const SOCIAL_COLUMNS = ['social_platform', 'social_url', 'why_other'];

const str = (v) => (typeof v === 'string' ? v.trim() : '');

/** A social address the card may keep: https only, no spaces, at most 300 characters; else null. */
export function cleanSocialUrl(v) {
  const s = str(v);
  if (!s || s.length > SOCIAL_URL_MAX || !/^https:\/\/[^\s/?#]+\.[^\s]*$/i.test(s)) return null;
  return s;
}

/** A platform the card may keep (lower case), else null. */
export function cleanPlatform(v) {
  const s = str(v).toLowerCase();
  return SOCIAL_PLATFORMS.includes(s) ? s : null;
}

/** The Other reason, cut to its limit, else null. */
export function cleanWhyOther(v) {
  const s = str(v);
  return s ? [...s].slice(0, WHY_OTHER_MAX).join('') : null;
}

/**
 * The Super Admin's edit, checked: { social_platform, social_url, why_other } or { field } naming what is wrong. A link
 * needs a platform and the reverse; both empty clears them.
 */
export function checkSocial(b) {
  const platform = str(b.social_platform), link = str(b.social_url), other = str(b.why_other);
  if (!platform && !link) return { social_platform: null, social_url: null, why_other: other ? cleanWhyOther(other) : null, ...whyOtherProblem(other) };
  if (!cleanPlatform(platform)) return { field: 'social_platform' };
  if (!cleanSocialUrl(link)) return { field: 'social_url' };
  const bad = whyOtherProblem(other);
  if (bad.field) return bad;
  return { social_platform: cleanPlatform(platform), social_url: cleanSocialUrl(link), why_other: other || null };
}
function whyOtherProblem(other) {
  return [...other].length > WHY_OTHER_MAX ? { field: 'why_other' } : {};
}

/** Whether this database has the 0093 columns (one cheap read). */
export async function hasSocialColumns(db) {
  const cols = (await db.prepare("select name from pragma_table_info('onboarding_signups')").all()).results.map((r) => r.name);
  return SOCIAL_COLUMNS.every((c) => cols.includes(c));
}
