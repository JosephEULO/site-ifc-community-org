// Which addresses are a member's (PRIV-001): the one they sign in with, and the ones on the sign-up cards tied to their
// account (a card's address can differ after a change of sign-in, and website_email is the address the website's own copy has).
// An address somebody else's account or card holds is that person's, never this member's. Used by the full download
// (privacyExport.js) and by deleting everywhere (privacyCare.js), so both mean the same person.
export const lowerMail = (v) => String(v ?? '').trim().toLowerCase();

/**
 * { account, website }, lower-cased and distinct. account: addresses no other live account signs in with. website: those of
 * them that no other member's card names, so the website's rows under them are this member's own. A
 * database without the website_email column yet answers from the card's own address alone.
 */
export async function memberAddresses(env, id, email) {
  const mail = lowerMail(email);
  const cols = new Set((await env.DB.prepare("select name from pragma_table_info('onboarding_signups')").all()).results.map((r) => r.name));
  const web = cols.has('website_email') ? 'website_email' : 'null';
  const cards = (await env.DB.prepare(`select lower(email) as email, lower(${web}) as website from onboarding_signups where profile_id = ?1`).bind(id).all()).results;
  const all = [...new Set([mail, ...cards.flatMap((c) => [lowerMail(c.email), lowerMail(c.website)])])].filter(Boolean);
  if (!all.length) return { account: [], website: [] };
  const list = JSON.stringify(all);
  const taken = new Set((await env.DB.prepare('select lower(email) as email from profiles where id <> ?1 and deleted_at is null and lower(email) in (select value from json_each(?2))').bind(id, list).all()).results.map((r) => r.email));
  const others = new Set((await env.DB.prepare(`select lower(email) as email, lower(${web}) as website from onboarding_signups
    where profile_id is not null and profile_id <> ?1 and (lower(email) in (select value from json_each(?2)) or lower(${web}) in (select value from json_each(?2)))`).bind(id, list).all())
    .results.flatMap((r) => [r.email, r.website]));
  const account = all.filter((a) => !taken.has(a));
  return { account, website: account.filter((a) => !others.has(a)) };
}

/** A card is a member's when it is tied to their account, or when nobody's account has it and it carries their address. */
export const OWN_CARD = '(profile_id = ?1 or (profile_id is null and lower(email) = ?2))';
