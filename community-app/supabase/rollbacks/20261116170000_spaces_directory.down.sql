-- Undo 20261116170000_spaces_directory. Spaces made from requests stay; their requests, invites, read marks,
-- featured list and topics go.
delete from public.notifications where kind in ('space_invite', 'space_request', 'space_request_answer');
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'mention', 'reply', 'reaction', 'report_outcome', 'invite_accepted',
  'event_update', 'waitlist_spot', 'answer', 'best_answer', 'listing_contact', 'space_post',
  'message', 'application', 'application_update', 'join_request', 'join_answer', 'film_feedback', 'film_review', 'film_award',
  'live_now', 'everyone'));
drop function public.my_space_invites();
drop function public.cancel_space_invite(uuid);
drop function public.respond_space_invite(uuid, boolean);
drop function public.invite_to_space(uuid, uuid, text);
drop table public.space_member_invites;
drop function public.review_space_request(uuid, boolean, text);
drop function public.request_space(text, text, text, public.space_visibility, text[], text);
drop function public.create_space(text, text, text, public.space_visibility, uuid[], text[]);
drop function private.make_space(text, text, text, public.space_visibility, text[], uuid[]);
drop function private.new_space_slug(text);
drop table public.space_requests;
drop function public.space_directory();
drop function public.mark_space_read(uuid);
drop table public.space_reads;
drop function public.save_featured_spaces(uuid[]);
drop table public.space_features;
drop function public.save_space_topics(uuid, text[]);
drop function private.clean_topics(text[]);
alter table public.spaces drop column topics;
