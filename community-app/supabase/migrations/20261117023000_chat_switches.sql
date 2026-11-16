-- The Messages and Lounge chat switches now switch something off (code check H5/H6, Nov 16). Before, switching
-- Messages off only hid the /messages page, and the Lounge chat switch did nothing. Now the database refuses new
-- direct messages (guide chats included) while Messages is off, and new Lounge chat messages while Lounge chat is off. Reading what was
-- already said is unchanged. Each function gets one check line added in place, so other changes to it are kept.
do $$
declare def text;
begin
  select pg_get_functiondef('public.send_direct_message(uuid, text)'::regprocedure) into def;
  if position('Messages are switched off' in def) = 0 then
    def := replace(def, 'if me is null then raise exception ''Sign in to send messages.''; end if;',
      'if me is null then raise exception ''Sign in to send messages.''; end if;' || chr(10) ||
      '  if not coalesce((select m.enabled from public.community_modules m where m.id = ''messages''), true) then raise exception ''Messages are switched off right now.''; end if;');
    if position('Messages are switched off' in def) = 0 then raise exception 'send_direct_message has changed; add the Messages check by hand.'; end if;
    execute def;
  end if;
  -- Guide chats write direct messages too, so they follow the Messages switch (Code Checker, Nov 16).
  select pg_get_functiondef('public.guide_chat_send(uuid, text)'::regprocedure) into def;
  if position('Messages are switched off' in def) = 0 then
    def := replace(def, 'if me is null then raise exception ''Sign in to chat with a guide.''; end if;',
      'if me is null then raise exception ''Sign in to chat with a guide.''; end if;' || chr(10) ||
      '  if not coalesce((select m.enabled from public.community_modules m where m.id = ''messages''), true) then raise exception ''Messages are switched off right now.''; end if;');
    if position('Messages are switched off' in def) = 0 then raise exception 'guide_chat_send has changed; add the Messages check by hand.'; end if;
    execute def;
  end if;
  select pg_get_functiondef('public.post_lounge_message(text)'::regprocedure) into def;
  if position('Lounge chat is switched off' in def) = 0 then
    def := replace(def, 'if me is null then raise exception ''Sign in to chat in the Lounge.''; end if;',
      'if me is null then raise exception ''Sign in to chat in the Lounge.''; end if;' || chr(10) ||
      '  if not coalesce((select m.enabled from public.community_modules m where m.id = ''lounge_chat''), true) then raise exception ''Lounge chat is switched off right now.''; end if;');
    if position('Lounge chat is switched off' in def) = 0 then raise exception 'post_lounge_message has changed; add the Lounge chat check by hand.'; end if;
    execute def;
  end if;
end $$;
