-- Undo 20261117540000_newsletter_cards.sql: no more post and event cards. Drafts and sent issues lose their cards; the
-- text stays. Undo before file 56.
drop function if exists public.newsletter_admin_cards();
drop function if exists public.newsletter_issue_cards(uuid[]);
drop function if exists public.set_newsletter_cards(uuid, jsonb);
drop function if exists public.newsletter_card_choices();
drop function if exists private.newsletter_event_card(uuid);
drop function if exists private.newsletter_post_card(uuid);
drop function if exists private.newsletter_colour(jsonb);
drop function if exists private.newsletter_image(jsonb);
drop function if exists private.newsletter_plain(text);
alter table public.newsletter_issues drop constraint if exists newsletter_issues_cards_list;
alter table public.newsletter_issues drop column if exists cards;
