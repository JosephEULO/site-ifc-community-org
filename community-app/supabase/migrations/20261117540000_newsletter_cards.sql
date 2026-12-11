-- Post and event cards in the newsletter (Joey 2026-11-16: "Build both", with the header band). File 57. Safe to run
-- more than once. Needs file 56 first. Rollback: supabase/rollbacks/20261117540000_newsletter_cards.down.sql
--
-- While writing a draft, the Super Admin picks up to 6 posts and upcoming events. Each becomes a card in the email:
-- a photo or a colour band, the title, the date (events get the red date tile), and a Read or RSVP button to the site.
-- The newsletter also goes to people who aren't members, so only what anyone may see can be picked: public posts that
-- aren't hidden, and approved, upcoming events that aren't cancelled or in a private Space. Never demo content. What a
-- card shows is copied when it's picked (newsletter_issues.cards), so an edit after sending doesn't change what went out,
-- and a changed choice needs a new test copy, like a changed text.
--
-- Cards are checked again when a test copy is asked for and when the newsletter is sent: if a post or event was taken
-- down or made private since it was picked, that stops with a message to pick again, and the rest are copied afresh
-- so the newest title goes out. While the emails go out over the next days, a card that stops being live or public is
-- left out of the emails that haven't gone yet.
--
-- If file 53, 55 or 56 is ever run again, run this file again after them (it adds the check to their send functions).

alter table public.newsletter_issues add column if not exists cards jsonb not null default '[]'::jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'newsletter_issues_cards_list') then
    alter table public.newsletter_issues add constraint newsletter_issues_cards_list check (jsonb_typeof(cards) = 'array' and jsonb_array_length(cards) <= 6);
  end if;
end $$;

-- A post's first line, without the Markdown signs the app writes.
create or replace function private.newsletter_plain(t text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(coalesce(t, ''), '\[([^\]]*)\]\([^)]*\)', '\1', 'g'), '[*_#>`~|]+', '', 'g'))
$$;

-- A picture a mail app can load: an https address that isn't a signed, short-lived link.
create or replace function private.newsletter_image(pic jsonb) returns text
language sql immutable set search_path = '' as $$
  select case when pic->>'src' ~ '^https://[A-Za-z0-9.-]+/[A-Za-z0-9._~%/+-]*\.(jpe?g|png|webp|gif)$' then pic->>'src' end
$$;
create or replace function private.newsletter_colour(pic jsonb) returns text
language sql immutable set search_path = '' as $$
  select case when pic->>'from' ~ '^#[0-9A-Fa-f]{6}$' then pic->>'from' end
$$;

-- Posts that can go in a newsletter: public, shown, not demo, by a real member; not in the trash, and neither its
-- author nor its Space in the trash (post_is_live, the site's own rule); and a post in a Space only while that Space is
-- still public and its Activity is on, as in the weekly digest.
create or replace function private.newsletter_post_card(post uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', 'post', 'id', p.id,
    'title', left(coalesce(nullif(split_part(private.newsletter_plain(p.body), chr(10), 1), ''), 'A post from ' || a.display_name), 90),
    'summary', nullif(left(btrim(regexp_replace(substr(private.newsletter_plain(p.body), char_length(split_part(private.newsletter_plain(p.body), chr(10), 1)) + 1), '\s+', ' ', 'g')), 160), ''),
    'by', a.display_name || case when a.is_ai then ' (AI)' else '' end,
    'date', p.created_at,
    'image', case when p.media->>'kind' = 'image' then private.newsletter_image(p.media->'still') end,
    'colour', case when p.media->>'kind' in ('image', 'video') then private.newsletter_colour(p.media->'still') end,
    'link', '/posts/' || p.id)
  from public.posts p join public.profiles a on a.id = p.author_id
  where p.id = post and p.visibility = 'public' and p.hidden_at is null and p.trashed_at is null and a.deleted_at is null and not a.is_demo
    and private.post_is_live(p.id)
    and (p.space_id is null or (private.space_visibility_of(p.space_id) = 'public' and private.space_module_on(p.space_id, 'activity')))
$$;

-- Events that can go in: approved, upcoming, not cancelled, not demo, not in a Space only some people can see, in the
-- trash or with its Events switched off, and not a Challenge's event while Challenges is off.
create or replace function private.newsletter_event_card(ev uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', 'event', 'id', e.id, 'title', e.title, 'summary', e.summary, 'where', e.location,
    'date', e.starts_at,
    'image', coalesce(private.newsletter_image(e.image), private.newsletter_image(e.banner)),
    'colour', coalesce(private.newsletter_colour(e.image), private.newsletter_colour(e.banner)),
    'link', '/events/' || e.id)
  from public.events e left join public.spaces s on s.id = e.space_id
  where e.id = ev and e.approval = 'approved' and e.status <> 'cancelled' and e.starts_at > now()
    and e.trashed_at is null and not e.is_demo
    and (e.space_id is null or (s.visibility = 'public' and s.trashed_at is null and private.space_module_on(e.space_id, 'events')))
    and (private.challenges_on() or not private.is_challenge_event(e.id))
$$;

-- What the Super Admin can pick from: public posts from the last 45 days and upcoming events, newest and soonest first.
create or replace function public.newsletter_card_choices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_newsletter_admin();
  return jsonb_build_object(
    'posts', coalesce((select jsonb_agg(c order by (c->>'date') desc) from (
      select private.newsletter_post_card(p.id) c from public.posts p
      where p.visibility = 'public' and p.hidden_at is null and p.trashed_at is null and p.created_at > now() - interval '45 days'
      order by p.created_at desc limit 40) x where c is not null), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(c order by (c->>'date')) from (
      select private.newsletter_event_card(e.id) c from public.events e
      where e.starts_at > now() order by e.starts_at limit 40) x where c is not null), '[]'::jsonb));
end $$;

-- Saves the draft's cards, in the order given. Anything that can't be picked is refused, not dropped.
create or replace function public.set_newsletter_cards(issue uuid, picks jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cur public.newsletter_issues; pick jsonb; card jsonb; out jsonb := '[]'::jsonb;
begin
  perform private.require_newsletter_admin();
  select * into cur from public.newsletter_issues i where i.id = issue for update;
  if cur.id is null then raise exception 'That newsletter isn''t there any more.'; end if;
  if cur.status <> 'draft' then raise exception 'That newsletter has been sent, so it can''t be changed.'; end if;
  if jsonb_typeof(coalesce(picks, '[]'::jsonb)) <> 'array' then raise exception 'Pick posts and events from the list.'; end if;
  if jsonb_array_length(coalesce(picks, '[]'::jsonb)) > 6 then raise exception 'Pick up to 6 posts and events.'; end if;
  for pick in select * from jsonb_array_elements(coalesce(picks, '[]'::jsonb)) loop
    card := case pick->>'kind'
      when 'post' then private.newsletter_post_card(nullif(pick->>'id', '')::uuid)
      when 'event' then private.newsletter_event_card(nullif(pick->>'id', '')::uuid) end;
    if card is null then raise exception 'Only public posts and upcoming public events can go in the newsletter.'; end if;
    if exists (select 1 from jsonb_array_elements(out) o where o->>'id' = card->>'id') then continue; end if;
    out := out || jsonb_build_array(card);
  end loop;
  update public.newsletter_issues set cards = out, updated_at = now() where id = issue;
  -- Changed cards need a new test copy before it can be sent.
  if out is distinct from cur.cards then
    delete from public.newsletter_deliveries where issue_id = issue and is_test and status in ('sent', 'failed', 'skipped');
  end if;
  return private.newsletter_status_json() || jsonb_build_object('cards', out);
end $$;

-- The cards of the issues a sending run has claimed (the send-newsletter function, service role). A card that has
-- stopped being live or public since the newsletter was sent (taken down, made private, an event that has passed) is
-- left out of the emails still to go.
create or replace function private.newsletter_card_now(card jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case card->>'kind'
    when 'post' then private.newsletter_post_card(nullif(card->>'id', '')::uuid)
    when 'event' then private.newsletter_event_card(nullif(card->>'id', '')::uuid) end
$$;

create or replace function public.newsletter_issue_cards(issues uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(i.id, coalesce((
    select jsonb_agg(c.card order by c.n) from jsonb_array_elements(i.cards) with ordinality c(card, n)
    where private.newsletter_card_now(c.card) is not null), '[]'::jsonb)), '{}'::jsonb)
  from public.newsletter_issues i where i.id = any (issues)
$$;

-- Before a test copy or the send: every card must still be live and public, or it stops with a message to pick again.
-- The cards are copied afresh, so an edited title goes out as it is now. A changed copy doesn't need a new test copy.
create or replace function private.newsletter_refresh_cards(issue uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare cur public.newsletter_issues; card jsonb; fresh jsonb; out jsonb := '[]'::jsonb;
begin
  select * into cur from public.newsletter_issues i where i.id = issue and i.status = 'draft';
  if cur.id is null or jsonb_array_length(cur.cards) = 0 then return; end if;
  for card in select * from jsonb_array_elements(cur.cards) loop
    fresh := private.newsletter_card_now(card);
    if fresh is null then raise exception 'A post or event in this newsletter is no longer public. Pick again.'; end if;
    out := out || jsonb_build_array(fresh);
  end loop;
  if out is distinct from cur.cards then update public.newsletter_issues set cards = out where id = issue; end if;
end $$;

-- Adds that check to the test copy and the send (files 53, 55 and 56 wrote them), right after the Super Admin check.
-- Safe to run again: it's only added once.
do $$
declare fn text; def text;
begin
  foreach fn in array array['public.send_newsletter_test(uuid)', 'public.send_newsletter(uuid)'] loop
    def := pg_get_functiondef(fn::regprocedure);
    if position('newsletter_refresh_cards' in def) = 0 then
      if position('perform private.require_newsletter_admin();' in def) = 0 then raise exception 'Can''t find where to add the card check in %.', fn; end if;
      execute replace(def, 'perform private.require_newsletter_admin();',
        'perform private.require_newsletter_admin();' || chr(10) || '  perform private.newsletter_refresh_cards(issue);');
    end if;
  end loop;
end $$;

-- Admin's list carries each issue's cards.
create or replace function public.newsletter_admin_cards() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_newsletter_admin();
  return coalesce((select jsonb_object_agg(i.id, i.cards) from (select id, cards from public.newsletter_issues order by created_at desc limit 30) i), '{}'::jsonb);
end $$;

revoke execute on function private.newsletter_plain(text), private.newsletter_image(jsonb), private.newsletter_colour(jsonb),
  private.newsletter_post_card(uuid), private.newsletter_event_card(uuid), private.newsletter_card_now(jsonb),
  private.newsletter_refresh_cards(uuid) from public, anon, authenticated;
revoke execute on function public.newsletter_card_choices(), public.set_newsletter_cards(uuid, jsonb), public.newsletter_issue_cards(uuid[]),
  public.newsletter_admin_cards() from public, anon;
grant execute on function public.newsletter_card_choices(), public.set_newsletter_cards(uuid, jsonb), public.newsletter_admin_cards() to authenticated;
revoke execute on function public.newsletter_issue_cards(uuid[]) from authenticated;
grant execute on function public.newsletter_issue_cards(uuid[]) to service_role;
