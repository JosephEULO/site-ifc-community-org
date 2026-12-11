-- Undo 20261117800000_member_score: the private activity score and its Admin switch go away. Nothing is stored, so no
-- member data is lost.
drop function if exists public.my_member_score();
drop function if exists private.counts_as_person(uuid);
delete from public.community_modules where id = 'member_score';
