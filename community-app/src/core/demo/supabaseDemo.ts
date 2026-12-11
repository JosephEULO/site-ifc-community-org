/** The site's Demo Content clean-up: remove_demo_content() deletes every demo row and the chats with demo people. */
import { supabase } from '../api/supabaseClient';
import type * as Mock from './mockDemo';

export const removeDemoContent: typeof Mock.removeDemoContent = async () => {
  const { data, error } = await supabase().rpc('remove_demo_content');
  if (error) return { ok: false, errors: [error.message] };
  return { ok: true, value: data as Mock.DemoRemoved };
};
