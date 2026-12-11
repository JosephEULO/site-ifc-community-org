-- Undo 20261117540000_newsletter_cards.sql: no more post and event cards. Drafts and sent issues lose their cards; the
-- text stays. Undo before file 56.

-- Take the card check back out of the test copy and the send.
do $$
declare fn text; def text;
begin
  foreach fn in array array['public.send_newsletter_test(uuid)', 'public.send_newsletter(uuid)'] loop
    def := pg_get_functiondef(fn::regprocedure);
    if position('newsletter_refresh_cards' in def) > 0 then
      execute replace(def, chr(10) || '  perform private.newsletter_refresh_cards(issue);', '');
    end if;
  end loop;
end $$;
drop function if exists private.newsletter_refresh_cards(uuid);
drop function if exists public.newsletter_admin_cards();
drop function if exists public.newsletter_issue_cards(uuid[]);
drop function if exists private.newsletter_card_now(jsonb);
drop function if exists public.set_newsletter_cards(uuid, jsonb);
drop function if exists public.newsletter_card_choices();
drop function if exists private.newsletter_event_card(uuid);
drop function if exists private.newsletter_post_card(uuid);
drop function if exists private.newsletter_colour(jsonb);
drop function if exists private.newsletter_image(jsonb);
drop function if exists private.newsletter_plain(text);
alter table public.newsletter_issues drop constraint if exists newsletter_issues_cards_list;
alter table public.newsletter_issues drop column if exists cards;
