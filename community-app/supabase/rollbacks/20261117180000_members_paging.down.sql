-- Undo 20261117180000_members_paging: find_members loses `skip` and shows the first 500 people again.
do $$
declare
  new_fn regprocedure := to_regprocedure('public.find_members(text, text, text, text, boolean, uuid, text, integer)');
  def text;
  for_anon boolean;
  for_members boolean;
begin
  if new_fn is null then return; end if;
  def := pg_get_functiondef(new_fn);
  def := replace(def, ', skip integer DEFAULT 0)', ')');
  def := replace(def, 'limit 500 offset greatest(coalesce(skip, 0), 0))', 'limit 500)');
  for_anon := has_function_privilege('anon', new_fn, 'execute');
  for_members := has_function_privilege('authenticated', new_fn, 'execute');
  execute format('drop function %s', new_fn);
  execute def;
  revoke execute on function public.find_members(text, text, text, text, boolean, uuid, text) from public;
  if for_anon then grant execute on function public.find_members(text, text, text, text, boolean, uuid, text) to anon; end if;
  if for_members then grant execute on function public.find_members(text, text, text, text, boolean, uuid, text) to authenticated; end if;
end $$;
