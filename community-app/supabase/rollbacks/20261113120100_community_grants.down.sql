-- Undo the community grants follow-up: back to exactly what community_features granted.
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
