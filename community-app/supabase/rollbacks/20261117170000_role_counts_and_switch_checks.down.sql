-- Undo 20261117170000_role_counts_and_switch_checks: the send functions stop everyone again while switched off, and
-- role counts go back to the app.
do $$
declare f record; def text;
begin
  for f in select * from (values
    ('public.send_direct_message(uuid, text)', 'messages'),
    ('public.guide_chat_send(uuid, text)', 'messages'),
    ('public.post_lounge_message(text)', 'lounge_chat')
  ) v(fn, module)
  loop
    def := pg_get_functiondef(f.fn::regprocedure);
    if position(format('not private.module_open(%L)', f.module) in def) = 0 then continue; end if;
    execute replace(def, format('not private.module_open(%L)', f.module),
                         format('not coalesce((select m.enabled from public.community_modules m where m.id = %L), true)', f.module));
  end loop;
end $$;
drop function if exists public.role_holder_counts();
