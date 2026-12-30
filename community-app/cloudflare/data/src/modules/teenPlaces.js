// Teen (13-17) membership, module 04: place rules (switch teen_jurisdiction_rules, a feature of teen_membership;
// migrations/0071_teen_place_rules.sql; plan: docs/teen-membership/modules/04-jurisdiction-rules/). The pure rule is in
// rules/teenPlaces.js. A lawyer fills in one row per place; the Super Admin types it in here and every save is audited
// with before and after. The editor is open to the Super Admin while the switch is off, so the rules can be set up and
// reviewed before launch. placeRuleFor() is the read modules 02 and 03 use: while this switch is off it says no.
import { superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { checkPlaceEdit, placeDecision, placeCode, reviewOverdue } from '../rules/teenPlaces.js';

const fail = (errors, status = 400) => json({ error: 'refused', errors }, status);

/** The switch: on only when its row says so (it starts off; a missing row reads as off). */
export async function placeRulesOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'teen_jurisdiction_rules'").first();
  return row?.enabled === 1;
}

async function hasTable(env) {
  return Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = 'teen_place_rules'").first());
}

const COLUMNS = 'code, country, region, allow_teens, min_age, guardian_consent_until_age, age_of_majority, covers_regions, extra_steps, review_status, reviewed_by, reviewed_at, review_by, note, updated_at';

/**
 * Whether a person of `age` may join from country (and region), as modules 02 and 03 ask it. Fails closed: switch off,
 * table missing, no rule, unreviewed rule or blocked place all answer { allowed: false, reason }.
 */
export async function placeRuleFor(env, { country, region = null, age }) {
  if (!(await placeRulesOn(env))) return { allowed: false, reason: 'place_rules_off', code: null };
  if (!(await hasTable(env))) return { allowed: false, reason: 'no_place_rule', code: null };
  const codes = [placeCode(country, null), region ? placeCode(country, region) : null].filter(Boolean);
  const rows = {};
  if (codes.length) {
    const { results } = await env.DB.prepare(`select ${COLUMNS} from teen_place_rules where code in (${codes.map((_, i) => '?' + (i + 1)).join(',')})`)
      .bind(...codes).all();
    for (const r of results) rows[r.code] = r;
  }
  return placeDecision({ country, region, age, rows });
}

const today = () => nowIso().slice(0, 10);
const shape = (r, day) => ({ ...r, covers_regions: r.covers_regions === 1, overdue: reviewOverdue(r, day) });

/** GET /admin/teen/places (Super Admin): every rule, with counts and warnings. No member data. */
async function listPlaces({ env }) {
  if (!(await hasTable(env))) return json({ on: false, rules: [], counts: { total: 0, reviewed: 0, needsReview: 0, overdue: 0 } });
  const day = today();
  const { results } = await env.DB.prepare(`select ${COLUMNS} from teen_place_rules order by code`).all();
  const rules = results.map((r) => shape(r, day));
  return json({
    on: await placeRulesOn(env),
    rules,
    counts: {
      total: rules.length,
      reviewed: rules.filter((r) => r.review_status === 'reviewed').length,
      needsReview: rules.filter((r) => r.review_status !== 'reviewed').length,
      overdue: rules.filter((r) => r.overdue).length,
    },
  });
}

/** PUT /admin/teen/places/:code (Super Admin): add or change one rule. Audited with before and after. */
async function savePlace({ env, actor, params, request }) {
  if (!(await hasTable(env))) return fail(['Place rules aren’t set up yet.'], 404);
  const body = await readJson(request);
  const code = String(params.code ?? '').toUpperCase();
  const checked = checkPlaceEdit(code, body && typeof body === 'object' ? body : {});
  if (checked.problems) return fail(checked.problems);
  const before = await env.DB.prepare(`select ${COLUMNS} from teen_place_rules where code = ?1`).bind(code).first();
  const r = checked.row;
  const at = nowIso();
  // reviewed_at is set when a save marks the rule reviewed (kept as is when it was already reviewed by the same person).
  const reviewedAt = r.review_status !== 'reviewed' ? null
    : (before?.review_status === 'reviewed' && before.reviewed_by === r.reviewed_by && before.reviewed_at ? before.reviewed_at : at);
  const after = { ...r, reviewed_at: reviewedAt };
  await env.DB.batch([
    env.DB.prepare(`insert into teen_place_rules (code, country, region, allow_teens, min_age, guardian_consent_until_age, age_of_majority,
        covers_regions, extra_steps, review_status, reviewed_by, reviewed_at, review_by, note, updated_by, updated_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
      on conflict (code) do update set allow_teens = excluded.allow_teens, min_age = excluded.min_age,
        guardian_consent_until_age = excluded.guardian_consent_until_age, age_of_majority = excluded.age_of_majority,
        covers_regions = excluded.covers_regions, extra_steps = excluded.extra_steps, review_status = excluded.review_status,
        reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at, review_by = excluded.review_by, note = excluded.note,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(r.code, r.country, r.region, r.allow_teens, r.min_age, r.guardian_consent_until_age, r.age_of_majority,
        r.covers_regions, r.extra_steps, r.review_status, r.reviewed_by, reviewedAt, r.review_by, r.note, actor.id, at),
    auditStatement(env, actor.id, 'teen', `${before ? 'Changed' : 'Added'} the teen place rule ${code}`, {
      kind: 'teen_place_rule', target: code, action: before ? 'edit' : 'create', before: before ?? null, after,
    }),
  ]);
  const saved = await env.DB.prepare(`select ${COLUMNS} from teen_place_rules where code = ?1`).bind(code).first();
  return json(shape(saved, today()));
}

export const teenPlaceRoutes = [
  { method: 'GET', path: '/admin/teen/places', module: 'teen_jurisdiction_rules', allow: superAdmin, handler: listPlaces },
  { method: 'PUT', path: '/admin/teen/places/:code', module: 'teen_jurisdiction_rules', allow: superAdmin, handler: savePlace },
];
