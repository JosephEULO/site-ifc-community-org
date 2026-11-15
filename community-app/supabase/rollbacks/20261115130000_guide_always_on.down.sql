-- Undoes 20261115130000_guide_always_on.sql: members can change their Community guide settings again.
-- Members' guide settings stay on (the old values were not kept); each member can switch them off again.
revoke update on public.account_settings from authenticated;
grant update on public.account_settings to authenticated;
