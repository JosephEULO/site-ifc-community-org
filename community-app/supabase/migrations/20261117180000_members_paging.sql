-- Code check M7 (Nov 16): the member directory stopped at 500 people. find_members() gains `skip`, so the site can
-- read the directory 500 at a time and member 501 onward can be found by browsing. The function body is kept as it
-- is (files 22 and 44 changed it in place); only its last line, `limit 500`, gains an offset.
do $$
declare
  old_fn regprocedure := to_regprocedure('public.find_members(text, text, text, text, boolean, uuid, text)');
  def text;
  for_anon boolean;
  for_members boolean;
begin
  if to_regprocedure('public.find_members(text, text, text, text, boolean, uuid, text, integer)') is not null then return; end if;
  if old_fn is null then raise exception 'find_members has changed; add the skip argument by hand.'; end if;
  def := pg_get_functiondef(old_fn);
  def := replace(def, 'skill text DEFAULT NULL::text)', 'skill text DEFAULT NULL::text, skip integer DEFAULT 0)');
  def := replace(def, 'limit 500)', 'limit 500 offset greatest(coalesce(skip, 0), 0))');
  if position('skip integer DEFAULT 0' in def) = 0 or position('offset greatest(coalesce(skip, 0), 0)' in def) = 0 then
    raise exception 'find_members has changed; add the skip argument by hand.';
  end if;
  for_anon := has_function_privilege('anon', old_fn, 'execute');
  for_members := has_function_privilege('authenticated', old_fn, 'execute');
  execute format('drop function %s', old_fn);
  execute def;
  revoke execute on function public.find_members(text, text, text, text, boolean, uuid, text, integer) from public;
  if for_anon then grant execute on function public.find_members(text, text, text, text, boolean, uuid, text, integer) to anon; end if;
  if for_members then grant execute on function public.find_members(text, text, text, text, boolean, uuid, text, integer) to authenticated; end if;
end $$;
