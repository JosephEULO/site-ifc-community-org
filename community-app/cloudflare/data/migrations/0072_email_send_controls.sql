-- Send, resend and batch-send onboarding emails from the Admin sign-up card (owner, Dec 20, 2026; EMAILSEND-001).
-- Switch email_send_controls, a feature of admin_card_v2, off to start; the Worker also reads a MISSING row as off, so
-- deploying the Worker before this migration keeps today's card and every new route answers 404 module_off.
insert or ignore into community_modules (id, enabled) values ('email_send_controls', 0);
-- One row per person in a batch send: the batch id the Super Admin's screen made when the batch was confirmed, the card,
-- the email (series id), and what happened. The primary key is what makes a batch idempotent: a double-click or a retry
-- of the same batch finds the row and never sends to that person again. No address, name or email body is kept here.
-- Only ids, the outcome and times: nothing here names or reaches a person once their card is removed.
create table if not exists email_send_batch_items (
  batch_id text not null,
  signup_id text not null,
  series text not null,
  outcome text not null default 'sending' check (outcome in ('sending', 'sent', 'failed')),
  created_by text,
  created_at text not null,
  finished_at text,
  primary key (batch_id, signup_id)
);
create index if not exists email_send_batch_items_signup on email_send_batch_items (signup_id);
