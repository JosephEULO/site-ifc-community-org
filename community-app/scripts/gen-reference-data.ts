/**
 * Writes supabase/migrations/20261112100300_reference_data.sql from the app's own configuration,
 * so the database starts with exactly the roles, departments, modules and tier rules the prototype
 * uses. Run: pnpm db:gen-reference
 */
import { writeFileSync } from 'node:fs';
import { categories, departments, roles } from '../src/core/taxonomy/config';
import { COMMUNITY_MODULES } from '../src/core/api/adminStore';
import { DEFAULT_ACCESS } from '../src/core/membership/moduleAccess';

const q = (v: string | null | undefined) => (v === null || v === undefined ? 'null' : `'${v.replace(/'/g, "''")}'`);
const arr = (v: string[] | undefined) => `array[${(v ?? []).map(q).join(', ')}]::text[]`;

const lines: string[] = [
  '-- Phase 2, milestone 1: starting reference data, generated from the app configuration by',
  '-- scripts/gen-reference-data.ts. Edit the configuration and regenerate rather than editing by hand.',
  '-- Undo: supabase/rollbacks/20261112100300_reference_data.down.sql',
  '',
  'insert into public.role_categories (id, label, description, sort_order, active) values',
  categories.map((c) => `  (${q(c.id)}, ${q(c.label)}, ${q(c.description)}, ${c.order}, ${c.active})`).join(',\n') + ';',
  '',
  'insert into public.departments (id, label, sort_order) values',
  departments.map((d) => `  (${q(d.id)}, ${q(d.label)}, ${d.order})`).join(',\n') + ';',
  '',
  'insert into public.roles (id, label, category_id, department_id, aliases, display_labels, portfolio_sections, active) values',
  roles.map((r) => `  (${q(r.id)}, ${q(r.label)}, ${q(r.categoryId)}, ${q(r.department)}, ${arr(r.aliases)}, ${arr(r.displayLabels)}, ${arr(r.portfolioSections)}, ${r.active})`).join(',\n') + ';',
  '',
  'insert into public.community_modules (id, enabled) values',
  COMMUNITY_MODULES.map((m) => `  (${q(m.id)}, true)`).join(',\n') + ';',
  '',
  '-- Starting tier for each module, approved by Joey on 2026-11-12.',
  'insert into public.module_access (module_id, rule) values',
  Object.entries(DEFAULT_ACCESS).map(([id, rule]) => `  (${q(id)}, ${q(JSON.stringify(rule))}::jsonb)`).join(',\n') + ';',
  '',
  '-- The two Spaces every install has. Everyone joins the Lounge; the Lab is application-only.',
  "insert into public.spaces (slug, name, tagline, description, visibility, kind, accent) values",
  "  ('lounge', 'Lounge', 'Everyone in the Collective, in one place.', 'The open room for every member: introductions, questions, wins and what you''re making next.', 'public', 'lounge', 'tungsten'),",
  "  ('lab', 'Indie Film Lab', 'Shoot with what you got.', 'Workshops, monthly challenges and Rough Cuts screenings for approved members.', 'application', 'lab', 'projector');",
  '',
  "insert into public.space_modules (space_id, module_id, enabled)",
  "  select s.id, m.module_id, true from public.spaces s cross join (values ('activity'), ('events'), ('members_list')) as m (module_id);",
  '',
];
writeFileSync(new URL('../supabase/migrations/20261112100300_reference_data.sql', import.meta.url), lines.join('\n'));
console.log(`roles: ${roles.length}, departments: ${departments.length}, modules: ${COMMUNITY_MODULES.length}`);
