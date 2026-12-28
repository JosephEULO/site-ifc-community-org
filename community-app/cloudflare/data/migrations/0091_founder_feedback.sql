-- FOUNDER-001 (owner, Dec 27, 2026: "Build the fixes", from a founding member's feedback). Three switches, all off until the
-- Super Admin turns them on, and two columns they use. Additive only: no row that is already there changes.
insert or ignore into community_modules (id, enabled) values ('quiet_online_dot', 0);
insert or ignore into community_modules (id, enabled) values ('chat_icon_setting', 0);
insert or ignore into community_modules (id, enabled) values ('handle_choice', 0);

-- chat_icon_setting: "Show the chat button only in Messages" (0: on every page, as now). Read and saved only while the switch is on.
alter table account_settings add column chat_icon_messages_only integer not null default 0;

-- handle_choice: when a member used their one early handle change inside the 30 days. Empty: not used. Read only while the switch is on.
alter table profiles add column handle_early_fix_at text;
