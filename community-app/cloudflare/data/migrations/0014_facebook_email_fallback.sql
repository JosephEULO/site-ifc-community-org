-- Facebook email fallback (Joey, Nov 27, 2026). Facebook sometimes keeps a member's email back even with the email
-- permission granted. With this switch on, the person types their email and proves it with the emailed 6-digit code;
-- only then is the Facebook login linked. Starts off (the Worker also reads a missing row as off).
insert or ignore into community_modules (id, enabled) values ('facebook_email_fallback', 0);

-- A Facebook sign-in waiting for its email: the Facebook id and name only, under a keyed hash of a single-use code that
-- lives 15 minutes. No account is made until the code is right.
create table if not exists facebook_pending (
  token_hash text primary key,
  subject text not null,      -- Facebook's id for the person in this app
  name text,
  expires_at text not null
);
create index if not exists facebook_pending_expires on facebook_pending (expires_at);
