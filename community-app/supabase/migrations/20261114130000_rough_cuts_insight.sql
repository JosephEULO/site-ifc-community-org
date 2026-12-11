-- Rough Cuts Insight, part 1 (Joey, 2026-11-14: "Rough Cuts Insight — Film Screening & Feedback System").
--   * A Rough Cut can be shared with Insight on: the filmmaker picks which feedback categories viewers answer (13 fixed
--     ones plus their own), writes questions, names the version (V1, V2, Picture Lock…) and sets when feedback opens
--     and closes. Genre, format, stage, director and a filmmaker statement go with it.
--   * Viewers leave notes at moments in the film: a category the filmmaker chose, how it landed (works, concern or
--     mixed), an optional 1 to 5 rating where the filmmaker asked for one, words and an optional time code.
--   * Privacy, enforced here and not in the app: a viewer reads only their own notes; the film's owner reads every
--     note on their film; nobody else does. Moderators read notes only through moderate_insight_notes, which is
--     logged in the audit trail. Notes are written only through the functions below, which check the film, the
--     window, the category and the writer every time.
--   * Each change to the categories or questions is a new numbered set; every note keeps the set it answered, so old
--     notes still make sense after the filmmaker edits the questions.
--   * Each version keeps its own notes. The film's public notes (film_feedback) are off for Insight films, so viewers
--     can't see each other's reactions there either.
--   * Deleting an account removes that person's notes.
-- Undo: supabase/rollbacks/20261114130000_rough_cuts_insight.down.sql

alter table public.films
  add column insight boolean not null default false,
  add column genre text not null default '' check (char_length(genre) <= 40),
  add column film_format text not null default '' check (char_length(film_format) <= 40),
  add column stage text not null default '' check (char_length(stage) <= 40),
  add column director text not null default '' check (char_length(director) <= 100),
  add column statement text not null default '' check (char_length(statement) <= 1500),
  add column feedback_opens_at timestamptz,
  add column feedback_closes_at timestamptz,
  add constraint feedback_window check (feedback_closes_at is null or feedback_opens_at is null or feedback_closes_at > feedback_opens_at),
  add constraint insight_is_rough_cut check (not insight or kind = 'rough_cut');

create table public.film_versions (
  id uuid primary key default gen_random_uuid(),
  film_id uuid not null references public.films (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 30),
  video_url text not null check (char_length(video_url) <= 300 and video_url ~ '^https://'),
  runtime_seconds int check (runtime_seconds between 1 and 18000),
  is_current boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  constraint one_label_per_film unique (film_id, label)
);
create unique index film_versions_one_current on public.film_versions (film_id) where is_current;

create table public.insight_configs (
  id uuid primary key default gen_random_uuid(),
  film_id uuid not null references public.films (id) on delete cascade,
  revision int not null check (revision >= 1),
  -- [{key, label, custom, rating, timecode}], in the filmmaker's order.
  categories jsonb not null check (jsonb_typeof(categories) = 'array'),
  -- [{id, categoryKey (or null for the whole film), text}]
  questions jsonb not null default '[]' check (jsonb_typeof(questions) = 'array'),
  created_at timestamptz not null default clock_timestamp(),
  constraint one_revision unique (film_id, revision)
);

create table public.insight_notes (
  id uuid primary key default gen_random_uuid(),
  film_id uuid not null references public.films (id) on delete cascade,
  version_id uuid not null references public.film_versions (id) on delete cascade,
  config_id uuid not null references public.insight_configs (id) on delete cascade,
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  category_key text not null check (char_length(category_key) between 1 and 40),
  sentiment text not null check (sentiment in ('positive', 'concern', 'mixed')),
  rating smallint check (rating between 1 and 5),
  question_id text check (char_length(question_id) <= 40),
  body text not null check (char_length(body) between 2 and 2000),
  at_seconds int check (at_seconds between 0 and 18000),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  hidden_at timestamptz
);
create index insight_notes_by_film on public.insight_notes (film_id, version_id, at_seconds);
create index insight_notes_by_viewer on public.insight_notes (viewer_id, film_id);

-- Moderation looks at a film's notes are logged against the film.
alter table public.audit_log drop constraint audit_log_target_kind_check;
alter table public.audit_log add constraint audit_log_target_kind_check
  check (target_kind in ('space', 'event', 'project', 'post', 'comment', 'member', 'support', 'bug_report', 'film'));

-- Reading rules --------------------------------------------------------------------------------------------------

create function private.owns_film(film uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.films f where f.id = film and f.owner_id = auth.uid() and auth.uid() is not null)
$$;

alter table public.film_versions enable row level security;
alter table public.insight_configs enable row level security;
alter table public.insight_notes enable row level security;
create policy "versions show with their film" on public.film_versions for select using (private.can_watch_film(film_id));
create policy "questions show with their film" on public.insight_configs for select using (private.can_watch_film(film_id));
-- The core privacy rule: your own notes, or every note on a film you own. Moderators are not let in here.
create policy "your own notes, or all notes on your film" on public.insight_notes for select
  using (auth.uid() is not null and (viewer_id = auth.uid() or private.owns_film(film_id)));

revoke all on public.film_versions, public.insight_configs, public.insight_notes from public, anon, authenticated;
grant select on public.film_versions, public.insight_configs, public.insight_notes to authenticated;
grant all on public.film_versions, public.insight_configs, public.insight_notes to service_role;

-- The public notes stay off on Insight films.
create function private.no_public_notes_on_insight() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.films f where f.id = new.film_id and f.insight) then
    raise exception 'This film collects private notes. Use the notes beside the player.';
  end if;
  return new;
end $$;
create trigger no_public_notes_on_insight before insert on public.film_feedback for each row execute function private.no_public_notes_on_insight();

-- Checking the filmmaker's categories and questions ---------------------------------------------------------------

create function private.insight_category_keys() returns text[]
language sql immutable set search_path = '' as $$
  select array['story', 'structure', 'dialogue', 'pacing', 'editing', 'performances', 'direction', 'cinematography', 'sound',
    'design', 'originality', 'engagement', 'technical']::text[]
$$;

-- The categories and questions, cleaned, or an exception in the app's words.
create function private.clean_insight_config(categories jsonb, questions jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  c jsonb; q jsonb; key text; label text; out_c jsonb := '[]'; out_q jsonb := '[]'; keys text[] := '{}'; n int := 0;
begin
  if jsonb_typeof(categories) <> 'array' or jsonb_array_length(categories) = 0 then raise exception 'Choose at least one feedback category.'; end if;
  if jsonb_array_length(categories) > 20 then raise exception 'Choose up to 20 feedback categories.'; end if;
  for c in select * from jsonb_array_elements(categories) loop
    key := lower(btrim(coalesce(c->>'key', '')));
    label := btrim(coalesce(c->>'label', ''));
    if coalesce((c->>'custom')::boolean, false) then
      if key !~ '^custom-[a-z0-9-]{1,30}$' then raise exception 'A custom category needs a name.'; end if;
      if char_length(label) not between 2 and 40 then raise exception 'Name each custom category in 2 to 40 characters.'; end if;
    elsif not key = any (private.insight_category_keys()) then
      raise exception 'That feedback category isn''t one of the choices.';
    end if;
    if key = any (keys) then raise exception 'Each category can be chosen once.'; end if;
    keys := keys || key;
    out_c := out_c || jsonb_build_array(jsonb_build_object('key', key, 'label', left(label, 40),
      'custom', coalesce((c->>'custom')::boolean, false), 'rating', coalesce((c->>'rating')::boolean, false),
      'timecode', coalesce((c->>'timecode')::boolean, true)));
  end loop;
  if jsonb_typeof(coalesce(questions, '[]')) <> 'array' then raise exception 'Questions are a list.'; end if;
  if jsonb_array_length(coalesce(questions, '[]')) > 10 then raise exception 'Ask up to 10 questions.'; end if;
  for q in select * from jsonb_array_elements(coalesce(questions, '[]')) loop
    n := n + 1;
    if char_length(btrim(coalesce(q->>'text', ''))) not between 5 and 300 then raise exception 'Each question is 5 to 300 characters.'; end if;
    if q->>'categoryKey' is not null and not (q->>'categoryKey') = any (keys) then raise exception 'A question belongs to one of the chosen categories, or to the whole film.'; end if;
    out_q := out_q || jsonb_build_array(jsonb_build_object('id', 'q' || n, 'categoryKey', q->>'categoryKey', 'text', btrim(q->>'text')));
  end loop;
  return jsonb_build_object('categories', out_c, 'questions', out_q);
end $$;

-- Whether feedback is open on a film right now: listed, and inside the filmmaker's window.
create function private.insight_open(film uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.films f where f.id = film and f.insight and f.status = 'listed'
    and (f.feedback_opens_at is null or f.feedback_opens_at <= now()) and (f.feedback_closes_at is null or f.feedback_closes_at > now()))
$$;

-- For the app: whether the reader can leave notes on this film right now.
create function public.insight_film_open(film uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_watch_film(film) and private.insight_open(film) and not private.owns_film(film)
$$;

-- Sharing a Rough Cut with Insight ---------------------------------------------------------------------------------

create function public.submit_insight_film(d jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); film uuid; cfg jsonb; label text := btrim(coalesce(d->>'versionLabel', 'V1'));
  opens timestamptz; closes timestamptz;
begin
  if me is null then raise exception 'Sign in to share a film.'; end if;
  cfg := private.clean_insight_config(coalesce(d->'categories', '[]'), coalesce(d->'questions', '[]'));
  if char_length(label) not between 1 and 30 then raise exception 'Name the version in up to 30 characters, like V1.'; end if;
  begin
    opens := nullif(d->>'opensAt', '')::timestamptz;
    closes := nullif(d->>'closesAt', '')::timestamptz;
  exception when others then raise exception 'Check the dates feedback opens and closes.';
  end;
  if closes is not null and closes <= coalesce(opens, now()) then raise exception 'Feedback has to close after it opens.'; end if;
  -- The usual checks for a Rough Cut (tier, title, logline, link, consent, five a day) happen in submit_film.
  film := public.submit_film(jsonb_build_object('kind', 'rough_cut', 'title', d->>'title', 'logline', d->>'logline', 'videoUrl', d->>'videoUrl',
    'runtimeMinutes', d->'runtimeMinutes', 'credits', d->>'credits', 'feedbackWanted', '', 'audience', coalesce(d->>'audience', 'members'),
    'consentRights', d->'consentRights', 'consentPeople', d->'consentPeople'));
  update public.films set insight = true,
    genre = left(btrim(coalesce(d->>'genre', '')), 40), film_format = left(btrim(coalesce(d->>'format', '')), 40),
    stage = left(btrim(coalesce(d->>'stage', '')), 40), director = left(btrim(coalesce(d->>'director', '')), 100),
    statement = left(btrim(coalesce(d->>'statement', '')), 1500), feedback_opens_at = opens, feedback_closes_at = closes
  where id = film;
  insert into public.film_versions (film_id, label, video_url, runtime_seconds, is_current)
    select film, label, f.video_url, f.runtime_minutes * 60, true from public.films f where f.id = film;
  insert into public.insight_configs (film_id, revision, categories, questions) values (film, 1, cfg->'categories', cfg->'questions');
  return film;
end $$;

-- The filmmaker changes the categories or questions: a new numbered set. Notes already left keep theirs.
create function public.set_insight_config(film uuid, categories jsonb, questions jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare cfg jsonb; next_rev int;
begin
  if not exists (select 1 from public.films f where f.id = film and f.insight and f.owner_id = auth.uid()) then
    raise exception 'Only the filmmaker changes the questions.';
  end if;
  cfg := private.clean_insight_config(categories, questions);
  select coalesce(max(c.revision), 0) + 1 into next_rev from public.insight_configs c where c.film_id = film;
  insert into public.insight_configs (film_id, revision, categories, questions) values (film, next_rev, cfg->'categories', cfg->'questions');
  return next_rev;
end $$;

-- A new cut of the same film. It becomes the version viewers watch; earlier versions keep their notes.
create function public.add_film_version(film uuid, label text, url text, minutes int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare id uuid; l text := btrim(coalesce(label, '')); u text := btrim(coalesce(url, ''));
begin
  if not exists (select 1 from public.films f where f.id = film and f.insight and f.owner_id = auth.uid() and f.status <> 'withdrawn') then
    raise exception 'Only the filmmaker adds versions.';
  end if;
  if char_length(l) not between 1 and 30 then raise exception 'Name the version in up to 30 characters, like V2.'; end if;
  if exists (select 1 from public.film_versions v where v.film_id = film and lower(v.label) = lower(l)) then raise exception 'That version name is taken.'; end if;
  if not private.is_reel_link(u) then raise exception 'Add a YouTube or Vimeo link. Films are shown from those sites, never uploaded here.'; end if;
  if minutes is not null and minutes not between 1 and 300 then raise exception 'Runtime is 1 to 300 minutes.'; end if;
  update public.film_versions set is_current = false where film_id = film and is_current;
  insert into public.film_versions (film_id, label, video_url, runtime_seconds, is_current) values (film, l, u, minutes * 60, true)
    returning film_versions.id into id;
  update public.films f set video_url = u, runtime_minutes = coalesce(minutes, f.runtime_minutes) where f.id = film;
  return id;
end $$;

-- Notes ------------------------------------------------------------------------------------------------------------

-- Leave a note, or change one of your own (note.id set). Checked every time: you can watch the film, you aren't its
-- filmmaker, feedback is open, the category is one the filmmaker chose (in the current set), a rating only where the
-- filmmaker asked for one, the time code inside the film.
create function public.save_insight_note(film uuid, note jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); existing public.insight_notes; cfg public.insight_configs; version uuid; cat jsonb;
  key text := btrim(coalesce(note->>'categoryKey', '')); feel text := note->>'sentiment'; words text := btrim(coalesce(note->>'body', ''));
  stars int; at int; q text := nullif(btrim(coalesce(note->>'questionId', '')), ''); runtime int; id uuid; first_note boolean;
begin
  if me is null then raise exception 'Sign in to leave feedback.'; end if;
  if not private.can_watch_film(film) then raise exception 'That film isn''t here.'; end if;
  if private.owns_film(film) then raise exception 'Filmmakers read the notes; viewers write them.'; end if;
  if not private.insight_open(film) then raise exception 'Feedback isn''t open on this film right now.'; end if;
  if note->>'id' is not null then
    select * into existing from public.insight_notes n where n.id = private.try_uuid(note->>'id') and n.film_id = film and n.viewer_id = me;
    if existing.id is null then raise exception 'That note isn''t yours to change.'; end if;
    select * into cfg from public.insight_configs c where c.id = existing.config_id;
    version := existing.version_id;
  else
    select * into cfg from public.insight_configs c where c.film_id = film order by c.revision desc limit 1;
    select v.id into version from public.film_versions v where v.film_id = film and v.is_current;
  end if;
  select c into cat from jsonb_array_elements(cfg.categories) c where c->>'key' = key;
  if cat is null then raise exception 'Choose one of the categories the filmmaker asked about.'; end if;
  if feel is null or feel not in ('positive', 'concern', 'mixed') then raise exception 'Say whether it works, is a concern, or is mixed.'; end if;
  if char_length(words) not between 2 and 2000 then raise exception 'A note is 2 to 2,000 characters.'; end if;
  if note->>'rating' is not null then
    if not coalesce((cat->>'rating')::boolean, false) then raise exception 'The filmmaker didn''t ask for a rating here.'; end if;
    if (note->>'rating') !~ '^[1-5]$' then raise exception 'Ratings are 1 to 5.'; end if;
    stars := (note->>'rating')::int;
  end if;
  if note->>'atSeconds' is not null then
    if (note->>'atSeconds') !~ '^\d{1,5}$' then raise exception 'That time code isn''t in the film.'; end if;
    at := (note->>'atSeconds')::int;
    select v.runtime_seconds into runtime from public.film_versions v where v.id = version;
    if at > coalesce(runtime, 18000) then raise exception 'That time code is past the end of the film.'; end if;
  end if;
  if q is not null and not exists (select 1 from jsonb_array_elements(cfg.questions) x where x->>'id' = q) then raise exception 'That question isn''t asked here.'; end if;
  if existing.id is not null then
    update public.insight_notes set category_key = key, sentiment = feel, rating = stars, question_id = q, body = words, at_seconds = at, updated_at = clock_timestamp()
      where insight_notes.id = existing.id;
    return existing.id;
  end if;
  if (select count(*) from public.insight_notes n where n.viewer_id = me and n.created_at > now() - interval '10 minutes') >= 40 then
    raise exception 'You''re leaving notes very fast. Wait a few minutes.';
  end if;
  first_note := not exists (select 1 from public.insight_notes n where n.film_id = film and n.version_id = version and n.viewer_id = me);
  insert into public.insight_notes (film_id, version_id, config_id, viewer_id, category_key, sentiment, rating, question_id, body, at_seconds)
    values (film, version, cfg.id, me, key, feel, stars, q, words, at) returning insight_notes.id into id;
  -- One notice per viewer per version, with no words in it.
  if first_note then
    perform private.notify_link((select f.owner_id from public.films f where f.id = film), 'film_feedback', me, '/rough-cuts/' || film::text);
  end if;
  return id;
end $$;

create function public.delete_insight_note(note uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare n public.insight_notes;
begin
  select * into n from public.insight_notes x where x.id = note and x.viewer_id = auth.uid();
  if n.id is null then raise exception 'That note isn''t yours to delete.'; end if;
  if not private.insight_open(n.film_id) then raise exception 'Feedback has closed, so notes can''t change now.'; end if;
  delete from public.insight_notes where id = note;
end $$;

-- Moderation, kept apart from watching: every look is written to the audit trail.
create function public.moderate_insight_notes(film uuid) returns setof public.insight_notes
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_moderate() then raise exception 'Only community moderators review notes.'; end if;
  if not exists (select 1 from public.films f where f.id = film and f.insight) then raise exception 'That film isn''t here.'; end if;
  perform private.write_audit_about('content', 'Opened the private notes on a film for moderation', 'film', film::text, null, '{}'::jsonb);
  return query select * from public.insight_notes n where n.film_id = film order by n.created_at;
end $$;

create function public.hide_insight_note(note uuid, hidden boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare f uuid;
begin
  if not private.can_moderate() then raise exception 'Only community moderators can hide notes.'; end if;
  update public.insight_notes set hidden_at = case when hidden then now() else null end where id = note returning film_id into f;
  if f is null then raise exception 'That note isn''t here.'; end if;
  perform private.write_audit_about('content', case when hidden then 'Hid a private film note' else 'Restored a private film note' end, 'film', f::text, null, '{}'::jsonb);
end $$;

-- Deleting an account removes that person's notes.
create function private.forget_insight_notes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then delete from public.insight_notes where viewer_id = new.id; end if;
  return null;
end $$;
create trigger forget_insight_notes after update of deleted_at on public.profiles for each row execute function private.forget_insight_notes();

grant execute on function private.owns_film(uuid), private.insight_open(uuid) to anon, authenticated, service_role;
revoke execute on function private.clean_insight_config(jsonb, jsonb), private.no_public_notes_on_insight(), private.forget_insight_notes()
  from public, anon, authenticated;
revoke execute on function public.submit_insight_film(jsonb), public.set_insight_config(uuid, jsonb, jsonb), public.add_film_version(uuid, text, text, int),
  public.save_insight_note(uuid, jsonb), public.delete_insight_note(uuid), public.moderate_insight_notes(uuid), public.hide_insight_note(uuid, boolean),
  public.insight_film_open(uuid)
  from public, anon;
grant execute on function public.submit_insight_film(jsonb), public.set_insight_config(uuid, jsonb, jsonb), public.add_film_version(uuid, text, text, int),
  public.save_insight_note(uuid, jsonb), public.delete_insight_note(uuid), public.moderate_insight_notes(uuid), public.hide_insight_note(uuid, boolean),
  public.insight_film_open(uuid)
  to authenticated;
