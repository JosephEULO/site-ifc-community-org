-- Undo 20261117023000_chat_switches: the two check lines come out again.
do $$
declare def text;
begin
  select pg_get_functiondef('public.send_direct_message(uuid, text)'::regprocedure) into def;
  def := replace(def, chr(10) || '  if not coalesce((select m.enabled from public.community_modules m where m.id = ''messages''), true) then raise exception ''Messages are switched off right now.''; end if;', '');
  execute def;
  select pg_get_functiondef('public.guide_chat_send(uuid, text)'::regprocedure) into def;
  def := replace(def, chr(10) || '  if not coalesce((select m.enabled from public.community_modules m where m.id = ''messages''), true) then raise exception ''Messages are switched off right now.''; end if;', '');
  execute def;
  select pg_get_functiondef('public.post_lounge_message(text)'::regprocedure) into def;
  def := replace(def, chr(10) || '  if not coalesce((select m.enabled from public.community_modules m where m.id = ''lounge_chat''), true) then raise exception ''Lounge chat is switched off right now.''; end if;', '');
  execute def;
end $$;
