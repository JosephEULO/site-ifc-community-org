-- Wording editor for onboarding emails (owner, Dec 20, 2026; EMAILSEND-002). Part of the email_send_controls switch from
-- 0072: no new switch row. Every save makes a new version and nothing is ever edited in place; sends use the latest
-- APPROVED version of a template (approved_at), never a draft; with no approved version the built-in words are used,
-- exactly as before. Only the subject and the text blocks are stored (JSON of plain text): the layout, links, signature,
-- footer and unsubscribe line are not part of a version. Deploying the Worker before this migration is safe: the
-- wording routes answer 409 not_ready (or 404 while the switch is off) and sends use the built-in words.
create table if not exists email_wording_versions (
  id text primary key,
  template text not null,
  version integer not null,
  subject text not null,
  blocks text not null,
  status text not null default 'draft' check (status in ('draft', 'approved')),
  restored_from text,
  created_by text,
  created_at text not null,
  approved_by text,
  approved_at text,
  unique (template, version)
);
create index if not exists email_wording_versions_live on email_wording_versions (template, status, approved_at);
