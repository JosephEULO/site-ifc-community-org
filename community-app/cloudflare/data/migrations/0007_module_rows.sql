-- Module switches as Supabase's migrations leave them on a fresh install, so a new D1 database agrees with the app.
-- The app reads a missing switch as on (unless it is in MODULES_OFF_BY_DEFAULT) while several data-service helpers
-- port private.*_on functions that read a missing row as off (challenges, connections, newsletter_signup and others).
-- With every row present both sides read the same value.
--
-- Safe with the data move: tools/move-data writes community_modules with "insert or replace", so Supabase's own rows
-- replace these on staging and production. "insert or ignore" leaves any switch a Super Admin already set.
--
-- Sources (each value is the one the latest Supabase migration leaves; no later migration changes them at the top level):
-- 20261112100300_reference_data: lab_applications, members, events, projects, talent, messages
-- 20261113120000_community_features: discovery, polls, resources
-- 20261113130000_community_features_two: lounge_chat, casting, jobs, rough_cuts, screening
-- 20261113140000_ai_guide_live: live
-- 20261116100000_fiscal_sponsorship: fiscal_sponsorship (off)
-- 20261116160000_demo_content: demo_content (off)
-- 20261116233000_distributor_report_card, 20261116234000_member_perks, 20261117100000_challenges,
-- 20261117120000_connections_module: distributor_report_card, member_perks, challenges, connections
-- 20261117300000_service_modules: turnstile, posthog, realtime_video, web_analytics (off)
-- 20261117500000_newsletter_module: newsletter, push_notifications (off)
-- 20261117530000_newsletter_public_signup: newsletter_signup
-- 20261117600000_languages, 20261117700000_member_projects, 20261117710000_member_places: languages, member_projects, member_location
-- 20261117800000_member_score, 20261117900000_onboarding_signups, 20261118000000_member_badges: member_score, onboarding, badges (off)
-- 20261118100000_front_site_settings: front_site
-- (open_join is the Worker's own switch, seeded by 0004_auth.sql.)
insert or ignore into community_modules (id, enabled) values
  ('lab_applications', 1),
  ('members', 1),
  ('events', 1),
  ('projects', 1),
  ('talent', 1),
  ('messages', 1),
  ('discovery', 1),
  ('polls', 1),
  ('resources', 1),
  ('lounge_chat', 1),
  ('casting', 1),
  ('jobs', 1),
  ('rough_cuts', 1),
  ('screening', 1),
  ('live', 1),
  ('fiscal_sponsorship', 0),
  ('demo_content', 0),
  ('distributor_report_card', 1),
  ('member_perks', 1),
  ('challenges', 1),
  ('connections', 1),
  ('turnstile', 0),
  ('posthog', 0),
  ('realtime_video', 0),
  ('web_analytics', 0),
  ('newsletter', 0),
  ('push_notifications', 0),
  ('newsletter_signup', 1),
  ('languages', 1),
  ('member_projects', 1),
  ('member_location', 1),
  ('member_score', 0),
  ('onboarding', 0),
  ('badges', 0),
  ('front_site', 1);
