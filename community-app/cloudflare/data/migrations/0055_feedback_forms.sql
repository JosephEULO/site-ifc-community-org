-- Report a bug upgrade and Suggest a feature (switches bug_report_v2 and feature_suggestions, src/modules/feedback.js).
-- Both start off. bug_report_v2 adds a category, a severity, up to five attachments (screenshots and files) and the
-- team's triage (confirmed, duplicate of another report, not a bug, spam) to bug reports. feature_suggestions adds the
-- ideas board: an idea per member post, upvotes from other members, and a status the team sets. Moderation reports
-- (reports of posts and members) are separate and unchanged.
insert or ignore into community_modules (id, enabled) values ('bug_report_v2', 0);
insert or ignore into community_modules (id, enabled) values ('feature_suggestions', 0);

alter table bug_reports add column category text check (category is null or category in ('broken', 'looks_wrong', 'too_slow', 'account', 'messages', 'other'));
alter table bug_reports add column severity text check (severity is null or severity in ('minor', 'annoying', 'blocks_me'));
alter table bug_reports add column triage text check (triage is null or triage in ('confirmed', 'duplicate', 'not_a_bug', 'spam'));
alter table bug_reports add column duplicate_of text references bug_reports (id) on delete set null;
alter table bug_reports add column triaged_by text references profiles (id) on delete set null;
alter table bug_reports add column triaged_at text;

create table if not exists feature_suggestions (
  id text primary key,
  author_id text references profiles (id) on delete set null,
  area text not null check (area in ('feed', 'members', 'messages', 'events', 'projects', 'rooms', 'learning', 'account', 'other')),
  title text not null check (length(title) between 1 and 200),
  body text not null check (length(body) between 1 and 4000),
  status text not null default 'new' check (status in ('new', 'under_review', 'planned', 'building', 'done', 'not_planned')),
  triage text check (triage is null or triage in ('duplicate', 'spam')),
  duplicate_of text references feature_suggestions (id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists feature_suggestions_newest on feature_suggestions (created_at);
create index if not exists feature_suggestions_author on feature_suggestions (author_id, created_at);

create table if not exists feature_votes (
  suggestion_id text not null references feature_suggestions (id) on delete cascade,
  profile_id text not null references profiles (id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (suggestion_id, profile_id)
);

-- Attachments on a bug report or an idea: images are private post images (post-images/{member}/...), other files
-- (PDF, text and log files, short video clips) are in the private feedback-files bucket ({member}/{file}).
create table if not exists feedback_files (
  id text primary key,
  item_kind text not null check (item_kind in ('bug', 'idea')),
  item_id text not null,
  bucket text not null check (bucket in ('post-images', 'feedback-files')),
  path text not null unique,
  name text not null default '',
  mime text not null default '',
  size integer not null default 0,
  position integer not null default 0,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists feedback_files_item on feedback_files (item_kind, item_id, position);
