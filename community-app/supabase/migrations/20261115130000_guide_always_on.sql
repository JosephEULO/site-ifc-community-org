-- The Community guide is on for every member (Joey, 2026-11-15: "Community guide is on for everyone. They dont get to
-- turn this off. Only Super Admins can."). The Super Admin's site-wide switch (Admin > AI guide) is the only off switch.
--   1. Every member's "mention me", "introduce me" and "message me" go back on.
--   2. Members can no longer change those three, or guide_email, from the app: their settings update covers every
--      other column. "Who can tag me" and "Who can message me" still apply, and so do blocks.
--   3. guide_email is left as each member set it: the one-click unsubscribe link at the end of every guide email
--      stays, because the law requires a way to stop those emails (unsubscribe_guide_emails is unchanged).
-- Rollback: supabase/rollbacks/20261115130000_guide_always_on.down.sql

update public.account_settings
   set guide_mention = true, guide_introduce = true, guide_message = true
 where not (guide_mention and guide_introduce and guide_message)
   -- Deleted accounts keep what deletion set.
   and not exists (select 1 from public.account_deletions d where d.profile_id = account_settings.profile_id);

revoke update on public.account_settings from authenticated;
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'account_settings'
     and column_name not in ('profile_id', 'guide_mention', 'guide_introduce', 'guide_message', 'guide_email');
  execute format('grant update (%s) on public.account_settings to authenticated', cols);
end $$;
