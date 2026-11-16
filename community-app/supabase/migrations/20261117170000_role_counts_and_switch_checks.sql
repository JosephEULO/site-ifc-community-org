-- Code check M8 and the batch 4 Lows (Nov 16).
-- M8: Admin's "N members hold this role" is counted in the database. The app used to download every role assignment,
--     and the API's 1,000-row cap cut the list off, so counts went wrong past 1,000.
-- L3: Messages and Lounge chat follow one rule while switched off: moderators and the Super Admin still get through,
--     in the send functions (file 43) as in the table rules (file 45).
-- L1: file 45's checks in Actors & Crew search and the Messages inbox are confirmed; this file stops with an error if
--     either is missing, instead of carrying on without it.

create or replace function public.role_holder_counts() returns table (role_id text, holders bigint)
language sql stable security definer set search_path = '' as $$
  select pr.role_id, count(*)
    from public.profile_roles pr
    join public.profiles p on p.id = pr.profile_id
   where auth.uid() is not null and p.deleted_at is null and p.trashed_at is null
     and (not p.is_demo or private.demo_counts())
   group by pr.role_id
$$;
revoke execute on function public.role_holder_counts() from public, anon;
grant execute on function public.role_holder_counts() to authenticated;

do $$
declare
  f record;
  def text;
begin
  for f in select * from (values
    ('public.send_direct_message(uuid, text)', 'messages'),
    ('public.guide_chat_send(uuid, text)', 'messages'),
    ('public.post_lounge_message(text)', 'lounge_chat')
  ) v(fn, module)
  loop
    def := pg_get_functiondef(f.fn::regprocedure);
    if position(format('private.module_open(%L)', f.module) in def) > 0 then continue; end if;
    def := replace(def, format('not coalesce((select m.enabled from public.community_modules m where m.id = %L), true)', f.module),
                        format('not private.module_open(%L)', f.module));
    if position(format('private.module_open(%L)', f.module) in def) = 0 then
      raise exception '% has changed; run file 43 first, or add the % check by hand.', f.fn, f.module;
    end if;
    execute def;
  end loop;

  if position('module_open' in pg_get_functiondef('public.find_talent(text, text, text, text, boolean, integer)'::regprocedure)) = 0 then
    raise exception 'find_talent has no Actors & Crew switch check; run file 45 first, or add it by hand.';
  end if;
  if position('module_open' in pg_get_functiondef('public.my_conversations(boolean)'::regprocedure)) = 0 then
    raise exception 'my_conversations has no Messages switch check; run file 45 first, or add it by hand.';
  end if;
end $$;
