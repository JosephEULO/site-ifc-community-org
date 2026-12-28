/** Supabase has no member themes: it is a Cloudflare data service feature. The browser copy still applies. */
import type * as Mock from './mockThemes';

export const getMyTheme: typeof Mock.getMyTheme = async () => undefined;
export const saveMyTheme: typeof Mock.saveMyTheme = async (_c, id) => ({ ok: true, value: id });
