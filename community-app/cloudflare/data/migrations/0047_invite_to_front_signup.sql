-- Invite links open the main site's sign-up (switch invite_to_front_signup; owner, Dec 14, 2026: "The referral link should
-- point them to the onboard sign up link at https://www.theindiefilmcollective.org"). src/modules/inviteFrontSignup.js.
--   * The switch starts off; a missing row also reads as off. While it is off nothing changes: the main site keeps
--     forwarding /r/<code> to the community's own /r/<code> page.
--   * onboarding_signups.referral_code: the invite code a sign-up card came with (from the main site's card, copied by the
--     front-site job, or sent to POST /onboarding-signup). When that card's person joins through their invite link, the
--     referral is recorded for the member who shared the code, the same as Join does for a remembered link.
--   * front_invite_lookups: hashed connections only, for the main site's lookup limit; rows older than a day are deleted.
insert or ignore into community_modules (id, enabled) values ('invite_to_front_signup', 0);

alter table onboarding_signups add column referral_code text check (referral_code is null or length(referral_code) between 3 and 64);

create table if not exists front_invite_lookups (
  id integer primary key autoincrement,
  ip_hash text not null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists front_invite_lookups_ip on front_invite_lookups (ip_hash, created_at);
create index if not exists front_invite_lookups_day on front_invite_lookups (created_at);
