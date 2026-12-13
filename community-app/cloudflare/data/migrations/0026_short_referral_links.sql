-- Short referral links (Joey, Nov 29, 2026: "EveryMember but can we simplify the refferal link? its too long..." and
-- "Any way we could just use the main domain I. The referral link?"). A link gets a short code: the member's handle when
-- they get it, or six random letters and digits when that is already some link's code. The code never changes, even if the
-- handle does. The long random token still works (token_hash is kept), so links already shared keep counting.
-- Codes are unique without regard to case; a revoked link's code is moved to the member's next link.
alter table referral_links add column short_code text;
create unique index if not exists referral_links_short_code on referral_links (lower(short_code)) where short_code is not null;
-- Switch short_referral_links starts off; a missing row also reads as off.
insert or ignore into community_modules (id, enabled) values ('short_referral_links', 0);
