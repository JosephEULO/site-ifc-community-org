-- Phase 2, milestone 3: rich text checked on the server too (plan, section 2e).
-- The app stores rich text as plain text in a small Markdown subset (src/core/richtext) and builds the
-- page from it with its own parser, so nothing a member writes can run as code. These rules make the
-- database hold the same line when someone skips the app:
--   * invisible and control characters are stripped (the zero-width and right-to-left marks that can
--     disguise a link), line endings are made "\n" and tabs become spaces;
--   * a link written as [words](address) must go to a web address (http or https) or an email address
--     (mailto), without a user name or password in it; anything else is refused;
--   * length is counted on the words people see, not the formatting marks: posts 2000, comments 1000,
--     bios 400, Space descriptions 600 and event details 2000 (the app's own limits).
-- Players: a video or audio link alone on its own line becomes a player only when it is from one of the
-- fixed player sites (YouTube, Vimeo, SoundCloud, Spotify, Bandcamp) or a direct https link to an audio or
-- video file. private.rich_text_players() lists them with the same rules as src/core/richtext/embeds.ts
-- (YouTube and Vimeo reuse the reel link check). The player address itself is never stored: the app
-- rebuilds it from the video or track id.
-- Server jobs and migrations (not the app's users) only get the cleaning, never a refusal.
-- Undo: supabase/rollbacks/20261112101000_rich_text.down.sql

-- Cleaning ------------------------------------------------------------------------------------------

create function private.clean_rich_text(body text) returns text
language sql immutable set search_path = '' as $$
  select btrim(
    replace(
      regexp_replace(replace(replace(coalesce(body, ''), E'\r\n', E'\n'), E'\r', E'\n'),
        '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F​‎‏‪-‮⁠⁦-⁩﻿]', '', 'g'),
      E'\t', ' '),
    E' \n')
$$;

-- The parser's safeHref(): http(s) with a host and no user name or password, or mailto.
create function private.is_safe_href(href text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    href ~* '^mailto:[^\s@]+@[^\s@]+$'
    or (href ~* '^https?://[^\s]+$' and coalesce(substring(href from '^[A-Za-z]+://([^/?#]*)'), '') ~ '^[^@]+$'),
    false)
$$;

-- What a link on its own line plays, or null: the same sites and forms as embedFromUrl().
create function private.player_site(url text) returns text
language sql immutable set search_path = '' as $$
  select case
    when url is null or url ~ '\s' or coalesce(substring(url from '^[A-Za-z]+://([^/?#]*)'), '@') ~ '@' then null
    when private.is_reel_link(regexp_replace(url, '^http://', 'https://'))
      or url ~ '^https?://((www|m|music)\.)?(youtube\.com|youtube-nocookie\.com)/(watch\?([^#]*&)?v=[A-Za-z0-9_-]{11}([&#].*)?|(shorts|embed|live|v)/[A-Za-z0-9_-]{11}([/?#].*)?)$'
      or url ~ '^https?://((www|m|music)\.)?youtu\.be/[A-Za-z0-9_-]{11}([/?#].*)?$' then
      case when url ~ 'vimeo\.com/' then 'Vimeo' else 'YouTube' end
    when url ~ '^https?://((www|m)\.)?soundcloud\.com/[A-Za-z0-9_-]{1,100}/[A-Za-z0-9_-]{1,100}(/[A-Za-z0-9_-]{1,100})?/?([?#].*)?$' then 'SoundCloud'
    when url ~ '^https?://open\.spotify\.com/(intl-[a-z]{2}(-[a-z]{2})?/)?(track|album|playlist|episode|show|artist)/[A-Za-z0-9]{22}/?([?#].*)?$' then 'Spotify'
    when url ~ '^https?://[a-z0-9-]{1,60}\.bandcamp\.com/(track|album)/[a-z0-9-]{1,120}/?([?#].*)?$' then 'Bandcamp'
    when url ~* '^https://[^?#]+\.(mp4|webm|mov|m4v|mp3|wav|m4a|aac|ogg|oga|opus|flac)([?#].*)?$' then 'Media file'
  end
$$;

-- The players a rich text value shows: links alone on their own line, at the top level (not in a
-- quote or list), that player_site() recognises. Anything else stays an ordinary link.
create function private.rich_text_players(body text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(line order by n), '{}')
  from (select btrim(l) as line, n from unnest(string_to_array(coalesce(body, ''), E'\n')) with ordinality t(l, n)) x
  where line ~* '^https?://\S+$' and private.player_site(line) is not null
$$;

-- Everything wrong with a rich text value, in the app's words. Escaped characters (\[ and the like)
-- are text, so they are set aside before looking for links.
create function private.rich_text_problems(body text, max_plain int, what text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  problems text[] := '{}';
  link text[];
begin
  for link in select regexp_matches(regexp_replace(coalesce(body, ''), '\\.', 'x', 'g'), '\[[^\]\n]+\]\(([^)\s]+)\)', 'g') loop
    if not private.is_safe_href(link[1]) then
      problems := problems || 'Links must be web addresses (https://) or email addresses (mailto:), with no password in them.'::text;
      exit;
    end if;
  end loop;
  if private.plain_length(body) > max_plain then
    problems := problems || format('%s can be up to %s characters.', what, max_plain);
  end if;
  return problems;
end $$;

-- Before a rich text column is saved: clean it, then refuse what the app would never send.
-- Arguments: the column, the limit on visible characters, and what it's called in the message.
create function private.check_rich_text() returns trigger
language plpgsql set search_path = '' as $$
declare
  col text := tg_argv[0];
  value text := to_jsonb(new) ->> col;
  cleaned text;
begin
  if value is null or (tg_op = 'UPDATE' and value is not distinct from (to_jsonb(old) ->> col)) then return new; end if;
  cleaned := private.clean_rich_text(value);
  if private.from_app_user() then
    perform private.raise_problems(private.rich_text_problems(cleaned, tg_argv[1]::int, tg_argv[2]));
  end if;
  if cleaned is distinct from value then new := jsonb_populate_record(new, jsonb_build_object(col, cleaned)); end if;
  return new;
end $$;

-- "check_rich_text" sorts before the guard triggers, so they see the cleaned words.
create trigger check_rich_text before insert or update of body on public.posts
  for each row execute function private.check_rich_text('body', '2000', 'Posts');
create trigger check_rich_text before insert or update of body on public.comments
  for each row execute function private.check_rich_text('body', '1000', 'Comments');
create trigger check_rich_text before update of bio on public.profiles
  for each row execute function private.check_rich_text('bio', '400', 'Bios');
create trigger check_rich_text before insert or update of description on public.spaces
  for each row execute function private.check_rich_text('description', '600', 'Descriptions');
create trigger check_rich_text before insert or update of description on public.events
  for each row execute function private.check_rich_text('description', '2000', 'Event details');
