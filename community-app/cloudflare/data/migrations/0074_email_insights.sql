-- Email tracking details, sent copies and a daily digest (owner, Dec 20, 2026; EMAILSEND-003). Switch email_insights, a
-- feature of onboarding that also needs email_tracking on, off to start; the Worker also reads a MISSING row as off, so
-- deploying the Worker before this migration keeps today's cards, the sent-copy route answers 404 module_off and the
-- digest job skips.
insert or ignore into community_modules (id, enabled) values ('email_insights', 0);
-- What a sent email said, so the Super Admin can look at it later: the card, the email, the address it went to
-- (lowercase), the wording version and the merge values it was drawn with. Never a join token, an unsubscribe token or a
-- link: the copy is drawn again with a placeholder join link and every link turned off. Rows go with the card or the
-- account, and after 12 months (daily job).
create table if not exists email_sent_copies (
  id text primary key,
  signup_id text,
  series text not null,
  email text not null check (length(email) <= 254),
  wording_id text,
  wording_version integer not null default 0,
  first_name text check (first_name is null or length(first_name) <= 120),
  layout text not null default 'legacy' check (layout in ('legacy', 'v2')),
  message_id text check (message_id is null or length(message_id) <= 200),
  sent_at text not null
);
create index if not exists email_sent_copies_signup on email_sent_copies (signup_id, series, sent_at);
create index if not exists email_sent_copies_email on email_sent_copies (email);
create index if not exists email_sent_copies_sent on email_sent_copies (sent_at);
-- One row per day the digest went out, so a second run that day (a retry, or Run now) sends nothing.
create table if not exists email_digest_runs (
  day text primary key,
  recipients integer not null default 0,
  sends integer not null default 0,
  created_at text not null
);
