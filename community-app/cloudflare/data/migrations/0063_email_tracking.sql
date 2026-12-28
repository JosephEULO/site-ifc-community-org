-- Email tracking on the request cards (owner, Dec 18, 2026: "I want the email banners on the sign up cards too";
-- src/modules/emailTracking.js). Switch email_tracking, a feature of onboarding, off to start. On, Brevo's transactional
-- webhook (POST /hooks/brevo, bearer token in the Authorization header) reports what happened to each email of the onboarding series (0 to 7, A to C), and
-- the Super Admin sees one envelope per email on each request card in Admin, Members, Onboarding.
-- One row per Brevo event. id is a hash of the address, series, message, event, its time and the link, so Brevo sending the
-- same event again changes nothing. kind is Brevo's own event name; event is ours (sent, delivered, opened, clicked,
-- bounced, complained, unsubscribed). link only for clicks, as origin and path (never a query or fragment). Only emails of
-- the series are kept (mapped from their Brevo tag). Rows go with the card or the account, and after 12 months (daily job).
insert or ignore into community_modules (id, enabled) values ('email_tracking', 0);
create table if not exists email_events (
  id text primary key,
  email text not null check (length(email) <= 254),
  series text not null check (series in ('0', '1', '2', '3', '4', '5', '6', '7', 'A', 'B', 'C')),
  event text not null check (event in ('sent', 'delivered', 'opened', 'clicked', 'bounced', 'complained', 'unsubscribed')),
  kind text not null check (length(kind) <= 40),
  link text check (link is null or length(link) <= 500),
  message_id text check (message_id is null or length(message_id) <= 200),
  happened_at text not null,
  created_at text not null
);
create index if not exists email_events_email on email_events (email, series, happened_at);
create index if not exists email_events_happened on email_events (happened_at);
