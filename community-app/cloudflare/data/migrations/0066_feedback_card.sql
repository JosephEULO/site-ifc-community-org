-- Send Feedback card (switch feedback_card, src/modules/feedbackCard.js; owner, Dec 20, 2026: "I want this style of card for
-- Bugs, Ideas and Questions in the community"). Starts off; the Worker also reads a missing row as off.
--
-- The card files into the existing stores: a Bug is a bug_reports row, an Idea a feature_suggestions row, a Question a
-- support chat (support_conversations + support_messages). This table only keeps what was sent with it, for the team:
-- the page (a path, never a query string), the member's sign-in email (read from their session on the server), up to five
-- recent browser errors (trimmed and redacted) and the screenshot's path (a private post image in the member's own folder,
-- readable by its uploader and, once it is here, by moderators and the Super Admin; media.js).
insert or ignore into community_modules (id, enabled) values ('feedback_card', 0);

create table if not exists feedback_card_context (
  id text primary key,
  kind text not null check (kind in ('bug', 'idea', 'question')),
  item_id text not null,
  profile_id text references profiles (id) on delete set null,
  page text not null default '',
  email text not null default '',
  errors text not null default '[]',
  screenshot_path text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists feedback_card_context_item on feedback_card_context (kind, item_id);
create index if not exists feedback_card_context_shot on feedback_card_context (screenshot_path);
