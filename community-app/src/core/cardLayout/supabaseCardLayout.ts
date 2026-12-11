/** Card layouts on the live site: account_settings.card_layouts, so a member's order follows them to any device. */
import { supabase } from '../api/supabaseClient';
import type * as Mock from './mockCardLayout';
import { cardLayoutProblems, type CardColumns } from './layout';

export const getCardLayout: typeof Mock.getCardLayout = async (_claimed, page) => {
  const { data: auth } = await supabase().auth.getUser();
  if (!auth.user) return null;
  const { data } = await supabase().from('account_settings').select('card_layouts').eq('profile_id', auth.user.id).maybeSingle();
  const all = (data?.card_layouts ?? {}) as Record<string, unknown>;
  return (all[page] as CardColumns | undefined) ?? null;
};

export const saveCardLayout: typeof Mock.saveCardLayout = async (_claimed, page, layout) => {
  if (layout) { const problems = cardLayoutProblems(page, layout); if (problems.length) return { ok: false, errors: problems }; }
  const { error } = await supabase().rpc('save_card_layout', { page, layout });
  return error ? { ok: false, errors: [error.message] } : { ok: true, value: true };
};
