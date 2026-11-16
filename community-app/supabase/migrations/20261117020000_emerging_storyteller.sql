-- Joey (Nov 16): the $9.99 tier is "Emerging Storyteller", not "Aspiring Storyteller". The tier id stays 'storyteller';
-- only words people read change. Any database function whose message names the old tier is rewritten in place
-- (today that is request_to_join's "Joining projects starts at ..." refusal). Grants and owners are kept.
do $$
declare f record; def text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f' and p.prosrc like '%Aspiring Storyteller%'
  loop
    def := replace(pg_get_functiondef(f.oid), 'Aspiring Storyteller', 'Emerging Storyteller');
    execute def;
  end loop;
end $$;
