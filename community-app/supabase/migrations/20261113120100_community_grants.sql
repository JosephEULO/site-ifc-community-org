-- Milestone 8 follow-up: table grants on the community tables, in the same shape as every earlier milestone.
-- The community_features migration granted reads and writes but did not first clear what Supabase hands out by
-- default, so on a hosted project the signed-out and signed-in roles also held TRUNCATE, REFERENCES and TRIGGER on
-- these tables, and the server role (used by scheduled jobs and backups) held none of the ordinary ones.
-- This clears every grant on the 14 tables and sets them again. Nothing about who can read or write what changes:
-- the reading rules (row-level security) and the functions are untouched.

revoke all on public.saved_posts, public.post_tags, public.event_rsvps, public.talent_listings, public.talent_contacts,
  public.poll_options, public.poll_votes, public.answer_votes, public.resource_categories, public.resources,
  public.resource_versions, public.discussion_categories, public.discovery_settings, public.digest_runs
  from anon, authenticated, service_role;

grant select on public.saved_posts, public.post_tags, public.event_rsvps, public.talent_listings, public.talent_contacts,
  public.poll_options, public.poll_votes, public.answer_votes, public.resource_categories, public.resources,
  public.resource_versions, public.discussion_categories, public.discovery_settings, public.digest_runs to authenticated;
grant select on public.post_tags, public.poll_options, public.resource_categories, public.discussion_categories, public.discovery_settings to anon;
grant insert, delete on public.saved_posts, public.answer_votes to authenticated;
grant insert, update, delete on public.event_rsvps, public.talent_listings, public.discussion_categories, public.resource_categories to authenticated;
grant update on public.talent_contacts to authenticated;
grant insert, update on public.resources to authenticated;
grant insert on public.resource_versions to authenticated;

grant all on public.saved_posts, public.post_tags, public.event_rsvps, public.talent_listings, public.talent_contacts,
  public.poll_options, public.poll_votes, public.answer_votes, public.resource_categories, public.resources,
  public.resource_versions, public.discussion_categories, public.discovery_settings, public.digest_runs to service_role;
