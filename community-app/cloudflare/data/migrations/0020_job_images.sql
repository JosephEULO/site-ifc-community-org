-- Images on job posts (Joey, Nov 28, 2026: "Allow Jobs to have images attached"). Up to 5 images per job, in the order
-- the poster sets; the first one shows on the job card. The files are stored by the media Worker in R2 like a post image
-- (post-images, under the uploader's own folder); this table says which job each one belongs to, so anyone who may see
-- the job may read its images, and only while the job_images switch is on (it starts on). Deleting a job takes its rows with it.
create table if not exists job_images (
  job_id text not null references jobs (id) on delete cascade,
  path text not null,
  position integer not null default 0,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (job_id, path)
);
create index if not exists job_images_path on job_images (path);

-- The switch starts ON: Joey's own exception for this module (Nov 28: "have it on"). Admin > Modules still turns it off.
-- (The Worker reads a missing row as off.)
insert or ignore into community_modules (id, enabled) values ('job_images', 1);
