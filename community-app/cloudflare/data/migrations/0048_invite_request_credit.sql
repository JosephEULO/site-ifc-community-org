-- Invite requests count for the inviter (switch invite_request_credit; owner, Dec 14, 2026: "Both, shown separately").
-- src/modules/inviteRequestCredit.js.
--   * Each inviter sees two numbers: "Invited" (people who sent the sign-up card through their link) and "Became members"
--     (people who then created their account: the existing referrals rows, unchanged).
--   * The switch starts off; a missing row also reads as off. It only decides whether the counts are shown: requests are
--     recorded either way, so none are lost while it is off.
--   * invite_requests: one row per sign-up card (its id is the key, so a card read again never counts twice). referrer_id is
--     the member whose live link the card's code named; null means the card was checked and earns no credit (an unknown or
--     revoked code, or the inviter's own email). A card deleted from Admin takes its row with it.
insert or ignore into community_modules (id, enabled) values ('invite_request_credit', 0);

create table if not exists invite_requests (
  signup_id text primary key references onboarding_signups (id) on delete cascade,
  referrer_id text references profiles (id) on delete cascade,
  link_id text references referral_links (id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists invite_requests_referrer on invite_requests (referrer_id) where referrer_id is not null;

-- Backfill: cards already holding a code that names a live link by its short code (the shape members share). A code that
-- is a long token can only be matched by its hash, which SQL can't make here: the scheduled job (front-site-signups) checks
-- those within minutes of this migration (recordPendingInviteRequests). Same rules as for a new card.
insert or ignore into invite_requests (signup_id, referrer_id, link_id, created_at)
  select s.id, l.owner_id, l.id, s.created_at
    from onboarding_signups s
    join referral_links l on l.short_code is not null and lower(l.short_code) = lower(s.referral_code) and l.revoked_at is null
    join profiles p on p.id = l.owner_id and p.deleted_at is null
   where s.referral_code is not null
     and lower(coalesce(p.email, '')) <> lower(s.email)
     and (s.profile_id is null or s.profile_id <> l.owner_id);
