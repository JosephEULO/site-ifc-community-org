-- Undo 20261117152000_module_switches: the switches are kept by the browser only, as before.
do $$
declare t text; def text;
begin
  foreach t in array array['events', 'event_rsvps', 'event_features', 'projects', 'project_members', 'project_requests',
    'project_follows', 'project_bookmarks', 'project_features', 'talent_listings', 'talent_contacts', 'resources',
    'resource_versions', 'conversations', 'conversation_members', 'direct_messages', 'lounge_messages', 'casting_calls',
    'jobs', 'applications', 'films', 'film_feedback', 'film_votes', 'film_awards', 'film_versions', 'poll_options',
    'poll_votes', 'answer_votes'] loop
    continue when to_regclass('public.' || t) is null;
    execute format('drop policy if exists "module switch" on public.%I', t);
    execute format('drop trigger if exists module_switch_guard on public.%I', t);
  end loop;
  def := pg_get_functiondef('public.find_talent(text, text, text, text, boolean, integer)'::regprocedure);
  if position('module_open' in def) > 0 then
    execute replace(def, '  if not private.module_open(''talent'') then raise exception ''Actors & Crew is switched off right now.''; end if;
', '');
  end if;
  def := pg_get_functiondef('public.my_conversations(boolean)'::regprocedure);
  if position('module_open' in def) > 0 then
    execute replace(def, 'where private.module_open(''messages'') and mine.profile_id', 'where mine.profile_id');
  end if;
end $$;
drop function if exists private.module_insert_guard();
drop function if exists private.module_off_message(text);
drop function if exists private.project_open(uuid);
drop function if exists private.film_open(uuid);
drop function if exists private.film_module(text);
drop function if exists private.module_open(text);
drop function if exists private.module_on(text);
