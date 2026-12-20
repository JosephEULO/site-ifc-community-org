// Member themes (THEMES-001, owner Dec 2026; migrations/0085_member_themes.sql). Switch member_themes, off to start; a
// missing row reads as off (SEEDED_OFF). While it is off every route here answers 404 module_off, for everyone.
//
// Each member's choice is account_settings.palette: one of THEME_IDS (the app's src/core/themes/themes.ts, copied by
// `pnpm gen:modules`), or null for "not chosen yet" (the member's old dark / light / system choice still applies).
import { member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { THEME_IDS } from '../themeIds.generated.js';

export const MODULE = 'member_themes';
const OFF = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);

/** One literal read, so the module-catalog test can see the switch is read. */
export const themesOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'member_themes'").first())?.enabled === 1 && (await gateOpen(env, MODULE));

const whenOn = (handler) => async (ctx) => ((await themesOn(ctx.env)) ? handler(ctx) : OFF());

/** GET /me/theme (signed in): { theme: id or null, themes: every id the app offers }. */
async function myTheme({ env, actor }) {
  const row = await env.DB.prepare('select palette from account_settings where profile_id = ?1').bind(actor.id).first();
  const theme = THEME_IDS.includes(row?.palette) ? row.palette : null; // a theme since dropped reads as not chosen
  return json({ theme, themes: THEME_IDS });
}

/** PUT /me/theme (signed in): { theme: id } chooses a theme; { theme: null } goes back to not chosen. */
async function saveTheme({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  const b = await readJson(request);
  if (!b || !('theme' in b)) return refused('Choose a theme.');
  const theme = b.theme;
  if (theme !== null && (typeof theme !== 'string' || !THEME_IDS.includes(theme))) return refused('That isn’t one of the themes.');
  await env.DB.prepare(`insert into account_settings (profile_id, palette, updated_at) values (?1, ?2, ?3)
    on conflict (profile_id) do update set palette = excluded.palette, updated_at = excluded.updated_at`).bind(actor.id, theme, nowIso()).run();
  return json({ theme, themes: THEME_IDS });
}

export const memberThemeRoutes = [
  { method: 'GET', path: '/me/theme', module: MODULE, allow: member, handler: whenOn(myTheme) },
  { method: 'PUT', path: '/me/theme', module: MODULE, allow: member, handler: whenOn(saveTheme) },
];
