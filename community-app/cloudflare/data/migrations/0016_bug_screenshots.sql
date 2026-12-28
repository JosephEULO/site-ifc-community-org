-- Screenshots on bug reports (Joey, Nov 28, 2026: "For report a bug form allow people to upload a screen shot").
-- Up to 3 images per report. The files are stored by the media Worker in R2 like a post image (post-images, under the
-- reporter's own folder); this table says which report each one belongs to, so only the reporter and the support team
-- (moderators and the Super Admin) may read it. Does not depend on 0015.
create table if not exists bug_report_screenshots (
  bug_id text not null references bug_reports (id) on delete cascade,
  path text not null,
  position integer not null default 0,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (bug_id, path)
);
create index if not exists bug_report_screenshots_path on bug_report_screenshots (path);

-- The switch starts off (the Worker also reads a missing row as off).
insert or ignore into community_modules (id, enabled) values ('bug_screenshots', 0);
