// ROLES-002: the five role categories behind the switch role_categories_v2 (owner, Dec 20, 2026: role categories "for
// people that will be fans of film, sponsors and such"): Film Lover, Sponsor, Supporter, Industry, Learning. Migration
// 0067 seeds the switch off; turning it on adds their rows to role_categories and roles (roleRowsStatements); the app
// has the same ids in src/core/taxonomy/config.ts (categoriesV2, rolesV2). The switch starts off and a missing row reads off, so before the
// migration runs (no row, no roles) nothing changes and nothing here reads a table the migration makes.
// While it is off:
//   - the new roles can't be newly chosen (rules/profile.js roleSelectionProblems, admin.js add member), and no role can
//     be added to or moved into a new category (admin.js addRole, editRole); members who already hold one keep it;
//   - the website bridge's role names (frontSiteSync.js, onboarding.js, onboardingCards.js) leave them out, so a website
//     card is copied and claimed exactly as before.
import { gateOpen } from './modules.js';

export const ROLE_CATEGORIES_V2_SWITCH = 'role_categories_v2';
export const ROLE_CATEGORIES_V2 = Object.freeze(['film-lover', 'sponsor', 'supporter', 'industry', 'learning']);
const V2 = new Set(ROLE_CATEGORIES_V2);

/**
 * The website card's older role ids that aren't community role ids, linked to the community role that now covers them
 * (only while the switch is on). "Student / Emerging" (emerging) is the new Learning role Student.
 */
export const WEBSITE_ROLE_LINKS = Object.freeze({ emerging: 'student' });

// The five categories and their 20 roles, the same ids, names, aliases and portfolio sections as the app's
// src/core/taxonomy/config.ts categoriesV2 and rolesV2. Casting Director is not added again: the app lists the existing
// casting-director role under Industry too. insert or ignore: a role id the Super Admin already made by hand is kept.
const CATEGORY_ROWS = `insert or ignore into role_categories (id, label, description, sort_order, active) values
  ('film-lover', 'Film Lover', 'Fans, festival-goers, critics, podcasters and film club hosts.', 4, 1),
  ('sponsor', 'Sponsor', 'Sponsors, brand partners and investors who back independent film.', 5, 1),
  ('supporter', 'Supporter', 'Donors, patrons, venue and location owners and volunteers.', 6, 1),
  ('industry', 'Industry', 'Agents, managers, casting, distribution, festivals, publicity and sales.', 7, 1),
  ('learning', 'Learning', 'Students, teachers, mentors and aspiring filmmakers.', 8, 1)`;
const ROLE_ROWS = `insert or ignore into roles (id, label, category_id, department_id, aliases, display_labels, portfolio_sections, active, custom) values
  ('film-fan', 'Film Fan', 'film-lover', null, '["fan","cinephile","movie lover","film lover"]', '[]', '[]', 1, 0),
  ('festival-goer', 'Festival-goer', 'film-lover', null, '["festival goer","festivals"]', '[]', '[]', 1, 0),
  ('critic', 'Critic or Reviewer', 'film-lover', null, '["critic","reviewer","film critic","film reviewer"]', '[]', '["writing-samples"]', 1, 0),
  ('podcaster', 'Podcaster', 'film-lover', null, '["podcast","podcast host"]', '[]', '["audio-samples"]', 1, 0),
  ('film-club-host', 'Film Club Host', 'film-lover', null, '["film club","film society","screening host"]', '[]', '[]', 1, 0),
  ('sponsor', 'Sponsor', 'sponsor', null, '["sponsorship"]', '[]', '[]', 1, 0),
  ('brand-partner', 'Brand Partner', 'sponsor', null, '["brand","partner","brand partnership"]', '[]', '[]', 1, 0),
  ('investor', 'Investor', 'sponsor', null, '["financier","film finance","backer"]', '[]', '[]', 1, 0),
  ('donor', 'Donor or Patron', 'supporter', null, '["donor","patron","philanthropist"]', '[]', '[]', 1, 0),
  ('venue-owner', 'Venue or Location Owner', 'supporter', null, '["venue","location owner","property owner","cinema owner"]', '[]', '["gallery"]', 1, 0),
  ('volunteer', 'Volunteer', 'supporter', null, '["volunteering"]', '[]', '[]', 1, 0),
  ('agent-manager', 'Agent or Manager', 'industry', null, '["agent","manager","talent agent","talent manager","literary agent"]', '[]', '[]', 1, 0),
  ('distributor', 'Distributor', 'industry', null, '["distribution","film distributor"]', '[]', '[]', 1, 0),
  ('festival-programmer', 'Festival Programmer', 'industry', null, '["programmer","festival director","curator"]', '[]', '[]', 1, 0),
  ('publicist', 'Publicist', 'industry', null, '["pr","publicity","press"]', '[]', '[]', 1, 0),
  ('sales-agent', 'Sales Agent', 'industry', null, '["sales","international sales","sales agency"]', '[]', '[]', 1, 0),
  ('student', 'Student', 'learning', null, '["film student","emerging","student / emerging"]', '[]', '[]', 1, 0),
  ('film-teacher', 'Film Teacher or Educator', 'learning', null, '["teacher","educator","film teacher","professor","instructor"]', '[]', '[]', 1, 0),
  ('mentor', 'Mentor', 'learning', null, '["mentoring","coach"]', '[]', '[]', 1, 0),
  ('aspiring-filmmaker', 'Aspiring Filmmaker', 'learning', null, '["aspiring","beginner","emerging filmmaker","new filmmaker"]', '[]', '[]', 1, 0)`;

/** The statements that add the categories and roles (idempotent): run with the switch's turn-on (admin.js). */
export function roleRowsStatements(env) {
  return [env.DB.prepare(CATEGORY_ROWS), env.DB.prepare(ROLE_ROWS)];
}

export const isV2Category = (categoryId) => V2.has(String(categoryId ?? ''));

/** Whether role_categories_v2 is on: its own row (a missing row is off) and its parent. */
export async function roleCategoriesV2On(env) {
  const row = await env.DB.prepare('select enabled from community_modules where id = ?1').bind(ROLE_CATEGORIES_V2_SWITCH).first();
  return row?.enabled === 1 && (await gateOpen(env, ROLE_CATEGORIES_V2_SWITCH));
}

/**
 * The role names the website bridge uses, by lower-case role id: every role while the switch is on (plus the website's
 * linked older ids), and while it is off every role except those in the new categories, as before the switch existed.
 */
export async function bridgeRoleLabels(env) {
  const on = await roleCategoriesV2On(env);
  const { results } = await env.DB.prepare('select id, label, category_id from roles').all();
  const labels = new Map(results.filter((r) => on || !isV2Category(r.category_id)).map((r) => [String(r.id).toLowerCase(), r.label]));
  if (on) {
    for (const [from, to] of Object.entries(WEBSITE_ROLE_LINKS)) if (labels.has(to) && !labels.has(from)) labels.set(from, labels.get(to));
  }
  return labels;
}

/** The problem with choosing these roles now: a role in a new category while the switch is off (not one they keep). */
export async function v2RoleProblems(env, roles, keep = []) {
  const fresh = roles.filter((r) => r && isV2Category(r.category_id) && !keep.includes(r.id));
  if (!fresh.length || (await roleCategoriesV2On(env))) return [];
  return fresh.map((r) => `${r.label} is no longer offered as a new choice.`);
}
