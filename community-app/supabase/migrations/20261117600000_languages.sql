-- Languages module (Joey 2026-11-16: "Ok do it", a member language picker; and "when those members type in their
-- language it's automatically translated to English on the English site"). File 60. Safe to run more than once.
-- Rollback: supabase/rollbacks/20261117600000_languages.down.sql
--
-- 1. Each member's language and their "translate posts automatically" switch, on their own settings row.
-- 2. The site's language settings (which languages are offered, the automatic translation switch and its daily
--    allowance), changed only by the Super Admin; the Languages module's own on/off is in community_modules.
-- 3. What members write records its language when it's written (posts, comments, messages, Lounge chat, bios,
--    Actors & Crew headlines, events, projects), from its common words. Nothing a member wrote is changed.
-- 4. Translations are made once per item and language by the translate function and kept in content_translations.
--    A saved translation is readable by exactly the people who can read the original; it is cleared when the
--    original is edited or deleted.
-- 5. Emails and phone notifications go out in the member's language.

-- 1. The member's language ----------------------------------------------------------------------------------------

alter table public.account_settings add column if not exists language text check (language is null or language ~ '^[a-z]{2,3}$');
alter table public.account_settings add column if not exists auto_translate boolean not null default true;

-- A visitor's newsletter language (file 56's sign-up list): the language the site showed when they signed up, so the
-- confirm email and the newsletters come in it. Null: English.
do $$
begin
  if to_regclass('public.newsletter_subscribers') is not null then
    alter table public.newsletter_subscribers add column if not exists lang text check (lang ~ '^[a-z]{2,3}$');
  end if;
end $$;

-- 2. The site's settings ------------------------------------------------------------------------------------------

create table if not exists public.language_settings (
  id boolean primary key default true check (id),
  -- The languages members can pick. English is always offered.
  enabled_languages text[] not null default '{en,es,fr,pt}'
    check ('en' = any (enabled_languages) and cardinality(enabled_languages) between 1 and 20),
  -- Automatic translation of what members write (the module's own switch).
  auto_translate boolean not null default true,
  -- Tokens a day the translate function may use: Workers AI's free 10,000 neurons a day are about 322,000 tokens of
  -- this model (in and out), so 300,000 keeps a margin. It can't be set above the free amount (no card on file).
  daily_token_cap integer not null default 300000,
  -- Tokens a day one member's reading may use, so nobody uses up the whole allowance (20,000 is about 100 posts).
  member_daily_token_cap integer not null default 20000,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
-- Safe to run again: the limits are (re)stated here, as the table may already exist.
alter table public.language_settings add column if not exists member_daily_token_cap integer not null default 20000;
alter table public.language_settings drop constraint if exists language_settings_daily_token_cap_check;
alter table public.language_settings add constraint language_settings_daily_token_cap_check check (daily_token_cap between 0 and 320000);
alter table public.language_settings drop constraint if exists language_settings_member_daily_token_cap_check;
alter table public.language_settings add constraint language_settings_member_daily_token_cap_check
  check (member_daily_token_cap between 0 and 320000);
insert into public.language_settings (id) values (true) on conflict (id) do nothing;
alter table public.language_settings enable row level security;
drop policy if exists "anyone reads the language settings" on public.language_settings;
create policy "anyone reads the language settings" on public.language_settings for select to anon, authenticated using (true);
revoke all on public.language_settings from anon, authenticated;
grant select on public.language_settings to anon, authenticated;
grant all on public.language_settings to service_role;

insert into public.community_modules (id, enabled) values ('languages', true) on conflict (id) do nothing;

-- How much of today's allowance is used (UTC days, as Cloudflare counts them).
create table if not exists public.translation_usage (
  day date primary key,
  tokens integer not null default 0,
  translations integer not null default 0,
  refused integer not null default 0,
  failures integer not null default 0
);
alter table public.translation_usage enable row level security;
revoke all on public.translation_usage from anon, authenticated;
grant all on public.translation_usage to service_role;

-- Each member's use today (the reader whose page asked for the translation).
create table if not exists public.translation_member_usage (
  day date not null,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  tokens integer not null default 0,
  primary key (day, profile_id)
);
alter table public.translation_member_usage enable row level security;
revoke all on public.translation_member_usage from anon, authenticated;
grant all on public.translation_member_usage to service_role;

-- What the site offers. translateOn: the module and its translation switch are both on.
create or replace function public.language_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'module', private.module_on('languages'),
    'languages', case when private.module_on('languages') then to_jsonb(s.enabled_languages) else '["en"]'::jsonb end,
    'autoTranslate', s.auto_translate,
    'translateOn', private.module_on('languages') and s.auto_translate)
  from public.language_settings s where s.id
$$;
-- The translate function's name for the same answer.
create or replace function public.translation_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', (c ->> 'translateOn')::boolean, 'languages', c -> 'languages') from (select public.language_config() c) x
$$;

drop function if exists public.set_language_settings(text[], boolean, integer);
create or replace function public.set_language_settings(enabled text[], translate boolean, token_cap integer default null,
  member_token_cap integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare before_row public.language_settings; langs text[];
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can change the site''s languages.'; end if;
  if token_cap is not null and (token_cap < 0 or token_cap > 320000) then
    raise exception 'The daily limit can be 0 to 320,000 tokens, Workers AI''s free amount.';
  end if;
  if member_token_cap is not null and (member_token_cap < 0 or member_token_cap > 320000) then
    raise exception 'Each member''s daily limit can be 0 to 320,000 tokens.';
  end if;
  select array_agg(distinct l order by l) into langs from unnest(coalesce(enabled, '{}') || array['en']) l where l ~ '^[a-z]{2,3}$';
  if cardinality(langs) > 20 then raise exception 'That''s more languages than the site can offer.'; end if;
  select * into before_row from public.language_settings where id;
  update public.language_settings set enabled_languages = langs, auto_translate = coalesce(translate, auto_translate),
    daily_token_cap = coalesce(token_cap, daily_token_cap), member_daily_token_cap = coalesce(member_token_cap, member_daily_token_cap),
    updated_at = now(), updated_by = auth.uid() where id;
  perform private.write_audit_about('module', 'Changed the site''s languages', null, null,
    jsonb_build_object('languages', before_row.enabled_languages, 'autoTranslate', before_row.auto_translate,
      'dailyTokenCap', before_row.daily_token_cap, 'memberDailyTokenCap', before_row.member_daily_token_cap),
    jsonb_build_object('languages', langs, 'autoTranslate', coalesce(translate, before_row.auto_translate),
      'dailyTokenCap', coalesce(token_cap, before_row.daily_token_cap),
      'memberDailyTokenCap', coalesce(member_token_cap, before_row.member_daily_token_cap)));
  return public.language_config();
end $$;

create or replace function public.my_language() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('language', s.language, 'autoTranslate', coalesce(s.auto_translate, true))
  from (select auth.uid() me) m left join public.account_settings s on s.profile_id = m.me
  where m.me is not null
$$;

create or replace function public.set_my_language(lang text, auto boolean default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in to save your language.'; end if;
  if lang is not null and not exists (select 1 from public.language_settings s where s.id and lang = any (s.enabled_languages)) then
    raise exception 'That language isn''t offered on the site.';
  end if;
  insert into public.account_settings (profile_id, language, auto_translate) values (me, lang, coalesce(auto, true))
    on conflict (profile_id) do update set language = excluded.language,
      auto_translate = coalesce(auto, public.account_settings.auto_translate);
  return public.my_language();
end $$;

-- The translate function's side (service role only): take tokens from today's allowance and from the reading
-- member's own daily share, or say no. Both checks happen in one transaction, so a refusal takes nothing.
drop function if exists public.translation_take_budget(integer);
create or replace function public.translation_take_budget(tokens integer, member uuid default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare cap integer; member_cap integer; used integer; today date := (now() at time zone 'utc')::date;
begin
  if tokens is null or tokens < 1 then return false; end if;
  select daily_token_cap, member_daily_token_cap into cap, member_cap from public.language_settings where id;
  insert into public.translation_usage (day) values (today) on conflict (day) do nothing;
  if member is not null then
    insert into public.translation_member_usage (day, profile_id) values (today, member) on conflict (day, profile_id) do nothing;
    update public.translation_member_usage set tokens = translation_member_usage.tokens + take_budget.tokens
      from (select tokens) take_budget
     where day = today and profile_id = member and translation_member_usage.tokens + take_budget.tokens <= coalesce(member_cap, 0)
    returning translation_member_usage.tokens into used;
    if used is null then
      update public.translation_usage set refused = refused + 1 where day = today;
      return false;
    end if;
    used := null;
  end if;
  update public.translation_usage set tokens = translation_usage.tokens + take_budget.tokens, translations = translations + 1
    from (select tokens) take_budget
   where day = today and translation_usage.tokens + take_budget.tokens <= coalesce(cap, 0)
  returning translation_usage.tokens into used;
  if used is null then
    -- Give the member's share back: the site's allowance said no.
    if member is not null then
      update public.translation_member_usage set tokens = greatest(0, translation_member_usage.tokens - take_budget.tokens)
        from (select tokens) take_budget where day = today and profile_id = member;
    end if;
    update public.translation_usage set refused = refused + 1 where day = today;
    return false;
  end if;
  return true;
end $$;

create or replace function public.translation_failed() returns void
language sql security definer set search_path = '' as $$
  insert into public.translation_usage (day, failures) values ((now() at time zone 'utc')::date, 1)
  on conflict (day) do update set failures = translation_usage.failures + 1
$$;

-- For Admin, Languages: today's use of the free allowance.
create or replace function public.translation_usage_today() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then raise exception 'Only the Super Admin can see this.'; end if;
  return (select jsonb_build_object(
    'tokens', coalesce(u.tokens, 0), 'translations', coalesce(u.translations, 0), 'refused', coalesce(u.refused, 0),
    'failures', coalesce(u.failures, 0), 'cap', s.daily_token_cap, 'memberCap', s.member_daily_token_cap,
    'saved', (select count(*) from public.content_translations))
    from public.language_settings s left join public.translation_usage u on u.day = (now() at time zone 'utc')::date where s.id);
end $$;

-- 3. The language of what members write -----------------------------------------------------------------------------

-- The same rules as detectLanguage() in supabase/functions/_shared/translate.ts: common words and telltale letters.
-- Null when the text is too short or unclear (then nothing is translated automatically).
create or replace function private.detect_lang(body text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  plain text := lower(coalesce(body, ''));
  words text[];
  codes text[] := array['en', 'es', 'fr', 'pt'];
  marks text[] := array[
    '\m(\w+ing|\w+''s|i''m|don''t|it''s)\M',
    '[ñ¿¡]|ción\M|\mciones\M',
    '[èêëœ]|\m(qu|l|d|c|j|n)[''’]\w|\meaux?\M',
    '[ãõ]|ção\M|ções\M|\mlh|nh(a|o)\M'];
  scores numeric[] := array[0, 0, 0, 0];
  list text[];
  i int;
  best int := 1;
  second numeric := -1;
begin
  plain := regexp_replace(plain, '```.*?```|`[^`]*`', ' ', 'g');
  plain := regexp_replace(plain, 'https?://\S+|www\.\S+', ' ', 'g');
  plain := regexp_replace(plain, '[@#][[:alnum:]_.-]+', ' ', 'g');
  select array_agg(m[1]) into words from regexp_matches(plain, '([[:alpha:]'']+)', 'g') m;
  if coalesce(cardinality(words), 0) < 3 then return null; end if;
  for i in 1..4 loop
    list := case i
      when 1 then array['the','and','is','are','was','were','you','your','with','this','that','for','have','has','what','who','will','would','just','about','they','it','of','to','my','we','our','be','from','looking','anyone','shoot','film','thanks','need','can','how','there','their','here','want']
      when 2 then array['el','los','las','del','y','es','son','está','están','una','por','para','con','que','pero','como','muy','yo','tú','mi','tu','nosotros','hay','esto','este','esta','gracias','busco','buscamos','alguien','rodaje','película','cortometraje','hola','quiero','tengo','necesito','también','cuando','donde','sí','pues']
      when 3 then array['le','les','des','et','est','sont','une','pour','avec','que','qui','mais','comme','très','je','tu','vous','nous','il','elle','ce','cette','sur','dans','pas','merci','cherche','cherchons','quelqu','tournage','film','court','bonjour','veux','avons','aussi','quand','où','oui','au','aux','du']
      else array['o','os','as','da','do','das','dos','e','é','são','está','estão','uma','um','por','para','com','que','mas','como','muito','eu','você','nós','meu','minha','isso','este','esta','obrigado','obrigada','procuro','procuramos','alguém','filmagem','filme','curta','olá','quero','tenho','preciso','também','quando','onde','sim','não','na','no','nas','nos','em']
    end;
    scores[i] := (select count(*) from unnest(words) w where w = any (list))
      + 1.5 * (select count(*) from regexp_matches(plain, marks[i], 'g'));
  end loop;
  -- The highest score wins (ties go to the earlier language, as in the app); it must be clear enough.
  for i in 2..4 loop
    if scores[i] > scores[best] then best := i; end if;
  end loop;
  for i in 1..4 loop
    if i <> best and scores[i] > second then second := scores[i]; end if;
  end loop;
  if scores[best] < 2 or scores[best] < second * 1.3 + 0.5 then return null; end if;
  return codes[best];
end $$;

-- The language column, set when the text is written. Readers' pages and the translate function use it.
alter table public.posts add column if not exists lang text;
alter table public.comments add column if not exists lang text;
alter table public.direct_messages add column if not exists lang text;
alter table public.lounge_messages add column if not exists lang text;
alter table public.profiles add column if not exists lang text;
alter table public.talent_listings add column if not exists lang text;
alter table public.events add column if not exists lang text;
alter table public.projects add column if not exists lang text;
-- A column added to profiles needs the column grants made again (file 46).
do $$ begin
  if to_regprocedure('private.grant_profile_columns()') is not null then perform private.grant_profile_columns(); end if;
end $$;

-- BEFORE insert or update of the text: records its language.
create or replace function private.set_content_lang() returns trigger
language plpgsql security definer set search_path = '' as $$
declare row_data jsonb;
begin
  -- Read through jsonb: each table has its own text column.
  row_data := to_jsonb(new);
  new.lang := private.detect_lang(case tg_table_name
    when 'profiles' then row_data ->> 'bio'
    when 'talent_listings' then row_data ->> 'headline'
    when 'events' then concat_ws(E'\n', row_data ->> 'summary', row_data ->> 'description')
    when 'projects' then row_data ->> 'summary'
    else row_data ->> 'body' end);
  return new;
end $$;

-- AFTER the text changes or the item is deleted: its saved translations go (tg_argv[0] is the kind).
create or replace function private.clear_translations() returns trigger
language plpgsql security definer set search_path = '' as $$
declare item uuid := (to_jsonb(old) ->> case when tg_table_name = 'talent_listings' then 'profile_id' else 'id' end)::uuid;
begin
  delete from public.content_translations t where t.kind = tg_argv[0] and t.item_id = item;
  return null;
end $$;

-- 4. Saved translations -------------------------------------------------------------------------------------------

create table if not exists public.content_translations (
  kind text not null check (kind in ('post', 'comment', 'message', 'lounge', 'profile', 'listing', 'event', 'project')),
  -- The item's id (a member's id for profile and listing).
  item_id uuid not null,
  field text not null check (field in ('body', 'bio', 'headline', 'summary', 'description')),
  lang text not null check (lang ~ '^[a-z]{2,3}$'),
  source_lang text check (source_lang is null or source_lang ~ '^[a-z]{2,3}$'),
  body text not null check (char_length(body) <= 12000),
  created_at timestamptz not null default now(),
  primary key (kind, item_id, field, lang)
);
alter table public.content_translations enable row level security;
-- Readable by exactly the people who can read the original: the check reads the original under the reader's own rules.
-- Visitors can't read messages, Lounge chat or Actors & Crew listings at all, so those rows are for signed-in readers only.
drop policy if exists "read like the original" on public.content_translations;
create policy "read like the original" on public.content_translations for select to anon, authenticated using (
  case kind
    when 'post' then exists (select 1 from public.posts x where x.id = item_id)
    when 'comment' then exists (select 1 from public.comments x where x.id = item_id)
    -- A members-only profile's bio is hidden from visitors, so its translation is too.
    when 'profile' then exists (select 1 from public.profiles x where x.id = item_id)
      and (auth.uid() is not null or private.profile_is_public(item_id))
    when 'event' then exists (select 1 from public.events x where x.id = item_id)
    when 'project' then exists (select 1 from public.projects x where x.id = item_id)
    else false
  end);
drop policy if exists "members read like the original" on public.content_translations;
create policy "members read like the original" on public.content_translations for select to authenticated using (
  case kind
    when 'message' then exists (select 1 from public.direct_messages x where x.id = item_id)
    when 'lounge' then exists (select 1 from public.lounge_messages x where x.id = item_id)
    when 'listing' then exists (select 1 from public.talent_listings x where x.profile_id = item_id)
    else false
  end);
revoke all on public.content_translations from anon, authenticated;
grant select on public.content_translations to anon, authenticated;
grant all on public.content_translations to service_role;

do $$
declare t record;
begin
  for t in select * from (values
    ('posts', 'post', 'body'), ('comments', 'comment', 'body'), ('direct_messages', 'message', 'body'),
    ('lounge_messages', 'lounge', 'body'), ('profiles', 'profile', 'bio'), ('talent_listings', 'listing', 'headline'),
    ('events', 'event', 'summary, description'), ('projects', 'project', 'summary')) v(tbl, kind, cols)
  loop
    execute format('drop trigger if exists set_lang on public.%I', t.tbl);
    execute format('create trigger set_lang before insert or update of %s on public.%I for each row execute function private.set_content_lang()', t.cols, t.tbl);
    execute format('drop trigger if exists clear_translations_on_edit on public.%I', t.tbl);
    execute format('create trigger clear_translations_on_edit after update of %s on public.%I for each row when (old.lang is distinct from new.lang or %s) execute function private.clear_translations(%L)',
      t.cols, t.tbl, (select string_agg(format('old.%1$I is distinct from new.%1$I', trim(c)), ' or ') from unnest(string_to_array(t.cols, ',')) c), t.kind);
    execute format('drop trigger if exists clear_translations_on_delete on public.%I', t.tbl);
    execute format('create trigger clear_translations_on_delete after delete on public.%I for each row execute function private.clear_translations(%L)', t.tbl, t.kind);
  end loop;
end $$;

-- 5. Emails and phone notifications in the member's language ------------------------------------------------------

-- The email templates read data.lang (supabase/functions/_shared/email.ts); English when it's missing.
create or replace function private.email_in_member_language() returns trigger
language plpgsql security definer set search_path = '' as $$
declare lang text;
begin
  if new.data ? 'lang' then return new; end if;
  select s.language into lang from public.account_settings s where s.profile_id = new.profile_id;
  if lang is not null and lang <> 'en' and private.module_on('languages') then new.data := new.data || jsonb_build_object('lang', lang); end if;
  return new;
end $$;
drop trigger if exists email_in_member_language on public.email_outbox;
create trigger email_in_member_language before insert on public.email_outbox for each row execute function private.email_in_member_language();

-- A push's words in Spanish, French or Portuguese: names and fixed words only, like private.push_text (file 54).
create or replace function private.push_text_in(what text, actor uuid, lang text) returns text
language sql stable security definer set search_path = '' as $$
  select left(case lang
  when 'es' then case what
    when 'mention' then who || ' te mencionó'
    when 'everyone' then who || ' publicó para todos'
    when 'reply' then who || ' respondió a tu publicación'
    when 'answer' then who || ' respondió a tu pregunta'
    when 'best_answer' then 'Tu respuesta fue elegida como la mejor'
    when 'message' then 'Nuevo mensaje de ' || who
    when 'connection_request' then who || ' quiere conectar contigo'
    when 'connection_accepted' then who || ' aceptó tu solicitud de conexión'
    when 'event_update' then 'Cambió un evento al que vas'
    when 'waitlist_spot' then 'Se liberó un lugar para ti en un evento'
    when 'space_post' then who || ' publicó en uno de tus Espacios'
    when 'space_invite' then who || ' te invitó a un Espacio'
    when 'space_request' then 'Alguien pidió unirse a tu Espacio'
    when 'space_request_answer' then 'Respondieron tu solicitud para unirte a un Espacio'
    when 'join_request' then 'Alguien pidió unirse a tu proyecto'
    when 'join_answer' then 'Respondieron tu solicitud para unirte a un proyecto'
    when 'application' then 'Tienes una nueva postulación'
    when 'application_update' then 'Hay novedades en tu postulación'
    when 'film_feedback' then who || ' dejó comentarios sobre tu película'
    when 'film_review' then who || ' reseñó tu película'
    when 'film_award' then 'Tu película ganó un premio'
    when 'live_now' then who || ' está en vivo ahora'
    when 'listing_contact' then who || ' te escribió por tu anuncio'
    when 'invite_accepted' then who || ' aceptó tu invitación'
    else 'Tienes una nueva notificación' end
  when 'fr' then case what
    when 'mention' then who || ' vous a mentionné'
    when 'everyone' then who || ' a publié pour tout le monde'
    when 'reply' then who || ' a répondu à votre publication'
    when 'answer' then who || ' a répondu à votre question'
    when 'best_answer' then 'Votre réponse a été choisie comme la meilleure'
    when 'message' then 'Nouveau message de ' || who
    when 'connection_request' then who || ' souhaite se connecter avec vous'
    when 'connection_accepted' then who || ' a accepté votre demande de connexion'
    when 'event_update' then 'Un événement auquel vous participez a changé'
    when 'waitlist_spot' then 'Une place s''est libérée pour vous à un événement'
    when 'space_post' then who || ' a publié dans l''un de vos Espaces'
    when 'space_invite' then who || ' vous a invité dans un Espace'
    when 'space_request' then 'Quelqu''un demande à rejoindre votre Espace'
    when 'space_request_answer' then 'Votre demande pour rejoindre un Espace a reçu une réponse'
    when 'join_request' then 'Quelqu''un demande à rejoindre votre projet'
    when 'join_answer' then 'Votre demande pour rejoindre un projet a reçu une réponse'
    when 'application' then 'Vous avez une nouvelle candidature'
    when 'application_update' then 'Du nouveau sur votre candidature'
    when 'film_feedback' then who || ' a laissé un retour sur votre film'
    when 'film_review' then who || ' a critiqué votre film'
    when 'film_award' then 'Votre film a remporté un prix'
    when 'live_now' then who || ' est en direct'
    when 'listing_contact' then who || ' vous a écrit au sujet de votre annonce'
    when 'invite_accepted' then who || ' a accepté votre invitation'
    else 'Vous avez une nouvelle notification' end
  when 'pt' then case what
    when 'mention' then who || ' mencionou você'
    when 'everyone' then who || ' publicou para todos'
    when 'reply' then who || ' respondeu à sua publicação'
    when 'answer' then who || ' respondeu à sua pergunta'
    when 'best_answer' then 'Sua resposta foi escolhida como a melhor'
    when 'message' then 'Nova mensagem de ' || who
    when 'connection_request' then who || ' quer se conectar com você'
    when 'connection_accepted' then who || ' aceitou seu pedido de conexão'
    when 'event_update' then 'Um evento em que você vai mudou'
    when 'waitlist_spot' then 'Abriu uma vaga para você em um evento'
    when 'space_post' then who || ' publicou em um dos seus Espaços'
    when 'space_invite' then who || ' convidou você para um Espaço'
    when 'space_request' then 'Alguém pediu para entrar no seu Espaço'
    when 'space_request_answer' then 'Seu pedido para entrar em um Espaço foi respondido'
    when 'join_request' then 'Alguém pediu para entrar no seu projeto'
    when 'join_answer' then 'Seu pedido para entrar em um projeto foi respondido'
    when 'application' then 'Você tem uma nova candidatura'
    when 'application_update' then 'Sua candidatura tem uma novidade'
    when 'film_feedback' then who || ' deixou um comentário sobre seu filme'
    when 'film_review' then who || ' avaliou seu filme'
    when 'film_award' then 'Seu filme ganhou um prêmio'
    when 'live_now' then who || ' está ao vivo agora'
    when 'listing_contact' then who || ' entrou em contato sobre seu anúncio'
    when 'invite_accepted' then who || ' aceitou seu convite'
    else 'Você tem uma nova notificação' end
  end, 120)
  -- An AI account always says so (Joey's rule), in the reader's language: "Maya (IA)".
  from (select coalesce((select left(p.display_name, 55) || case when p.is_ai then ' (IA)' else '' end
                         from public.profiles p where p.id = actor and p.deleted_at is null),
                        case lang when 'es' then 'Alguien' when 'fr' then 'Quelqu''un' else 'Alguém' end) as who) w
$$;

-- Rewrites a queued push in the member's language (only es, fr and pt; English stays as file 54 wrote it).
create or replace function private.push_in_member_language() returns trigger
language plpgsql security definer set search_path = '' as $$
declare lang text; n record;
begin
  if new.notification_id is null or not private.module_on('languages') then return new; end if;
  select s.language into lang from public.account_settings s where s.profile_id = new.profile_id;
  if lang is null or lang not in ('es', 'fr', 'pt') then return new; end if;
  select x.kind, x.actor_id into n from public.notifications x where x.id = new.notification_id;
  if n.kind is null then return new; end if;
  new.body := private.push_text_in(n.kind, n.actor_id, lang);
  return new;
end $$;
do $$ begin
  if to_regclass('public.push_outbox') is not null then
    drop trigger if exists push_in_member_language on public.push_outbox;
    create trigger push_in_member_language before insert on public.push_outbox for each row execute function private.push_in_member_language();
  end if;
end $$;

-- Who may call what ------------------------------------------------------------------------------------------------

revoke execute on function private.detect_lang(text), private.set_content_lang(), private.clear_translations(),
  private.email_in_member_language(), private.push_text_in(text, uuid, text), private.push_in_member_language() from public, anon, authenticated;
revoke execute on function public.language_config(), public.translation_config(), public.set_language_settings(text[], boolean, integer, integer),
  public.my_language(), public.set_my_language(text, boolean), public.translation_take_budget(integer, uuid), public.translation_failed(),
  public.translation_usage_today() from public;
grant execute on function public.language_config() to anon, authenticated;
grant execute on function public.set_language_settings(text[], boolean, integer, integer), public.my_language(), public.set_my_language(text, boolean),
  public.translation_usage_today() to authenticated;
grant execute on function public.translation_config(), public.translation_take_budget(integer, uuid), public.translation_failed() to service_role;
