/** A member's theme on the Cloudflare data service (cloudflare/data/src/modules/memberThemes.js, GET and PUT /me/theme). */
import { call } from '../api/cloudflareClient';
import type * as Mock from './mockThemes';
import { isThemeId } from './themes';

type Row = { theme: string | null; themes: string[] };

export const getMyTheme: typeof Mock.getMyTheme = async (claimed) => {
  if (!claimed.member) return undefined;
  const r = await call<Row>('/me/theme');
  if (!r.ok) return undefined;
  return isThemeId(r.value.theme) ? r.value.theme : null;
};
export const saveMyTheme: typeof Mock.saveMyTheme = async (_c, id) => {
  const r = await call<Row>('/me/theme', { method: 'PUT', body: { theme: id } });
  return r.ok ? { ok: true, value: isThemeId(r.value.theme) ? r.value.theme : null } : { ok: false, errors: r.error.errors.length ? r.error.errors : ['That didn’t work. Try again.'] };
};
