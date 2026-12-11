-- Undo 20261117020000_emerging_storyteller: messages name "Aspiring Storyteller" again.
do $$
declare f record; def text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f' and p.prosrc like '%Emerging Storyteller%'
  loop
    def := replace(pg_get_functiondef(f.oid), 'Emerging Storyteller', 'Aspiring Storyteller');
    execute def;
  end loop;
end $$;
