-- The Luminary badge (Joey, Nov 29-30, 2026: a badge named Luminary for a SparkScore of 100, with a pop-up; style: the
-- festival laurel). Earned the first time a member's SparkScore reaches 100 and kept if the score dips later. It lives in
-- member_badges with the other badges (badge = 'luminary'); D1 keeps no check on badge names, so no table change.
-- Switch luminary_badge starts off; a missing row also reads as off. While it's off nobody earns it.
insert or ignore into community_modules (id, enabled) values ('luminary_badge', 0);
