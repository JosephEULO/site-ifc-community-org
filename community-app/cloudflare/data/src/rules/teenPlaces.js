// Teen (13-17) membership, module 04: place rules, the pure part (no database). The one place in code where teen age
// numbers live. Everything legal is a setting a lawyer fills in per place (teen_place_rules); the code only obeys it, and
// fails closed: no rule, an unreviewed rule, a blocked place or a missing age all mean "teens can't join from here".
// Module 02 (age gate) reads minAge and allowTeens; module 03 (guardian consent) reads guardianConsentUntilAge.

/** The defaults a new row starts with (the migration uses the same). Not legal conclusions: the lawyer sets each row. */
export const PLACE_DEFAULTS = Object.freeze({ minAge: 13, guardianConsentUntilAge: 18, ageOfMajority: 18 });
/** The outer bounds a Super Admin may type. The app is never open to under-13s, whatever a row says. */
export const AGE_BOUNDS = Object.freeze({ lowest: 13, highest: 21 });
export const ALLOW_VALUES = Object.freeze(['allow', 'allow_with_steps', 'block']);
export const REVIEW_VALUES = Object.freeze(['needs_legal_review', 'reviewed']);

const COUNTRY = /^[A-Z]{2}$/;
const REGION = /^[A-Z0-9]{1,3}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** 'US' or 'US-NJ' from a country and an optional region, upper-cased; null when either is malformed. */
export function placeCode(country, region) {
  const c = String(country ?? '').trim().toUpperCase();
  if (!COUNTRY.test(c)) return null;
  if (region == null || String(region).trim() === '') return c;
  const r = String(region).trim().toUpperCase();
  return REGION.test(r) ? `${c}-${r}` : null;
}

/** Splits a code into { country, region }, or null when it is not a valid place code. */
export function parsePlaceCode(code) {
  const m = /^([A-Z]{2})(?:-([A-Z0-9]{1,3}))?$/.exec(String(code ?? ''));
  return m ? { country: m[1], region: m[2] ?? null } : null;
}

const whole = (v) => Number.isInteger(v);
const text = (v, max) => (v == null || v === '' ? null : String(v).trim().slice(0, max) || null);

/**
 * Checks a Super Admin's edit of one row. Returns { problems: [...] } or { row } ready to store. Saving without
 * review_status 'reviewed' stores 'needs_legal_review': any edit of a reviewed row drops it back to unreviewed unless
 * the same save marks it reviewed again (fail closed). Marking reviewed needs reviewed_by.
 */
export function checkPlaceEdit(code, body = {}) {
  const problems = [];
  const place = parsePlaceCode(code);
  if (!place) problems.push('Use a two-letter country code, or country-region like US-NJ.');
  const allow = body.allow_teens ?? 'block';
  if (!ALLOW_VALUES.includes(allow)) problems.push('Choose allow, allow with steps, or block.');
  const minAge = body.min_age ?? PLACE_DEFAULTS.minAge;
  const consentUntil = body.guardian_consent_until_age ?? PLACE_DEFAULTS.guardianConsentUntilAge;
  const majority = body.age_of_majority ?? PLACE_DEFAULTS.ageOfMajority;
  for (const [label, v] of [['Minimum age', minAge], ['Guardian consent until age', consentUntil], ['Age of majority', majority]]) {
    if (!whole(v) || v < AGE_BOUNDS.lowest || v > AGE_BOUNDS.highest) problems.push(`${label} must be a whole number from ${AGE_BOUNDS.lowest} to ${AGE_BOUNDS.highest}.`);
  }
  if (whole(minAge) && whole(majority) && minAge >= majority) problems.push('Minimum age must be below the age of majority.');
  if (whole(minAge) && whole(consentUntil) && consentUntil < minAge) problems.push('Guardian consent until age can’t be below the minimum age.');
  if (whole(consentUntil) && whole(majority) && consentUntil > majority) problems.push('Guardian consent until age can’t be above the age of majority.');
  const status = body.review_status === 'reviewed' ? 'reviewed' : 'needs_legal_review';
  if (body.review_status != null && !REVIEW_VALUES.includes(body.review_status)) problems.push('Review status is needs legal review or reviewed.');
  const reviewedBy = text(body.reviewed_by, 120);
  if (status === 'reviewed' && !reviewedBy) problems.push('Say who reviewed this rule before marking it reviewed.');
  const reviewBy = text(body.review_by, 10);
  if (reviewBy && !DAY.test(reviewBy)) problems.push('Review-by date must look like 2027-06-30.');
  if (allow === 'allow_with_steps' && !text(body.extra_steps, 4000)) problems.push('Describe the extra steps for allow with steps.');
  if (body.covers_regions != null && typeof body.covers_regions !== 'boolean') problems.push('Covers regions is yes or no.');
  if (problems.length) return { problems };
  return {
    row: {
      code, country: place.country, region: place.region, allow_teens: allow,
      min_age: minAge, guardian_consent_until_age: consentUntil, age_of_majority: majority,
      covers_regions: place.region ? 0 : (body.covers_regions ? 1 : 0),
      extra_steps: text(body.extra_steps, 4000), review_status: status,
      reviewed_by: status === 'reviewed' ? reviewedBy : null, review_by: reviewBy, note: text(body.note, 2000),
    },
  };
}

/** Whether a row's review-by date has passed (a warning for the Super Admin, not a block). */
export const reviewOverdue = (row, today) => Boolean(row?.review_by && row.review_by < today);

const no = (reason, code = null) => ({ allowed: false, reason, code });

/**
 * The decision for one person joining from one place. `country` and `region` are what they told the age gate; `rows`
 * maps code to stored row (the country row and, when a region is given, its region row). Most specific wins: a region
 * row, else the country row, but a country row speaks for its regions only when the lawyer set covers_regions.
 */
export function placeDecision({ country, region, age, rows }) {
  const countryCode = placeCode(country, null);
  if (!countryCode) return no('place_unknown');
  const regionCode = region ? placeCode(country, region) : null;
  if (region && !regionCode) return no('place_unknown');
  const own = regionCode ? rows[regionCode] : null;
  const countryRow = rows[countryCode];
  let row = own;
  if (!row && countryRow) {
    if (!regionCode && !countryRow.covers_regions) return no('region_needed', countryCode);
    if (regionCode && !countryRow.covers_regions) return no('no_place_rule', regionCode);
    row = countryRow;
  }
  if (!row) return no('no_place_rule', regionCode ?? countryCode);
  if (row.review_status !== 'reviewed') return no('place_not_reviewed', row.code);
  if (!['allow', 'allow_with_steps'].includes(row.allow_teens)) return no('place_blocked', row.code);
  if (!whole(age)) return no('age_unknown', row.code);
  if (age < AGE_BOUNDS.lowest || age < row.min_age) return no('under_place_minimum', row.code);
  return {
    allowed: true, reason: null, code: row.code,
    minor: age < row.age_of_majority,
    needsGuardian: age < row.guardian_consent_until_age,
    extraSteps: row.allow_teens === 'allow_with_steps' ? row.extra_steps : null,
  };
}
