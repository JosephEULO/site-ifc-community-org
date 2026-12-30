// Casting alerts' rules (casting_alerts; CAST-001): what a member may ask for, how it is cleaned, and whether a casting
// call matches. No database here, so the rules are tested on their own.

/** The kinds of role, unions and productions casting calls use (listings.js ROLE_KINDS, UNION, PRODUCTION). */
export const ROLE_KINDS = ['lead', 'supporting', 'featured', 'background', 'voice', 'stunt', 'dance', 'host'];
export const PRODUCTION_TYPES = ['short', 'feature', 'series', 'commercial', 'music_video', 'web', 'documentary', 'student', 'theater', 'other'];
export const UNION_CHOICES = ['any', 'non_union', 'union'];
export const PLACE_MAX = 80;

const parse = (s, fallback) => { if (typeof s !== 'string') return s ?? fallback; try { return JSON.parse(s); } catch { return fallback; } };
/** Lower case, no accents, single spaces: "São Paulo" and "sao  paulo" are the same place. */
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * A saved alert from what the member sent: { rule } or { problems }. Unknown kinds, unions and productions are refused, not
 * dropped, so the member never thinks they asked for something they didn't get.
 */
export function cleanRule(d) {
  const problems = [];
  const list = (x, allowed, what) => {
    if (x === undefined || x === null) return [];
    if (!Array.isArray(x) || x.some((k) => !allowed.includes(k))) { problems.push(`Pick ${what} from the list.`); return []; }
    return [...new Set(x)];
  };
  const roleKinds = list(d?.role_kinds, ROLE_KINDS, 'kinds of role');
  const productionTypes = list(d?.production_types, PRODUCTION_TYPES, 'kinds of production');
  const place = typeof d?.place === 'string' ? d.place.replace(/\s+/g, ' ').trim() : '';
  if (d?.place !== undefined && d.place !== null && typeof d.place !== 'string') problems.push('Write a town, city or region, or leave it empty.');
  if ([...place].length > PLACE_MAX) problems.push(`Keep the place to ${PLACE_MAX} characters.`);
  const union = d?.union_status ?? 'any';
  if (!UNION_CHOICES.includes(union)) problems.push('Pick union, non-union or either.');
  const bool = (x, dflt) => (x === undefined || x === null ? dflt : x === true);
  if (problems.length) return { problems };
  return {
    rule: {
      role_kinds: roleKinds, production_types: productionTypes, place, include_remote: bool(d?.include_remote, true),
      union_status: union, paid_only: bool(d?.paid_only, false), push: bool(d?.push, true), paused: bool(d?.paused, false),
    },
  };
}

/** A stored row as the member sees it. */
export const ruleOut = (r) => ({
  role_kinds: parse(r.role_kinds, []), production_types: parse(r.production_types, []), place: r.place ?? '',
  include_remote: r.include_remote === 1, union_status: r.union_status, paid_only: r.paid_only === 1, push: r.push === 1,
  paused: r.paused === 1, created_at: r.created_at, updated_at: r.updated_at,
});

/**
 * Whether a casting call matches an alert (both as stored: JSON text or arrays, 0/1 or booleans). What the call doesn't say
 * never rules it out: a role with no kind, a call with no union status or no production type still matches.
 *   kinds        any role of the call is one of them
 *   productions  the call's production is one of them
 *   union        non_union: non-union or either; union: SAG-AFTRA, union or either
 *   paid only    the call is paid
 *   place        the call's location has the place in it, or the call is remote and remote calls are wanted
 */
export function matches(ruleRow, call) {
  const kinds = parse(ruleRow.role_kinds, []);
  const productions = parse(ruleRow.production_types, []);
  const on = (x) => x === 1 || x === true;
  if (kinds.length) {
    const roles = parse(call.roles, []);
    const callKinds = (Array.isArray(roles) ? roles : []).map((r) => r?.kind ?? null);
    if (callKinds.length && !callKinds.some((k) => k === null || kinds.includes(k))) return false;
  }
  if (productions.length && call.production_type && !productions.includes(call.production_type)) return false;
  const u = call.union_status;
  if (ruleRow.union_status === 'non_union' && u && !['non_union', 'either'].includes(u)) return false;
  if (ruleRow.union_status === 'union' && u && !['sag_aftra', 'union', 'either'].includes(u)) return false;
  if (on(ruleRow.paid_only) && !on(call.paid)) return false;
  const place = fold(ruleRow.place);
  if (place) {
    const near = fold(call.location).includes(place);
    const remote = on(call.remote) && on(ruleRow.include_remote);
    if (!near && !remote) return false;
  }
  return true;
}
