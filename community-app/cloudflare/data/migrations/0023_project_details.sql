-- Project details (Joey, Nov 28, 2026: "Allow an Image and banner upload, and a video embed link on the Create a Project
-- workflow", then "Add all of them": logline and synopsis, timeline, pay type, lookbook or pitch deck, budget range,
-- production company, a crowdfunding or website link and target festivals). All optional, one row per project, behind
-- the project_details switch, which starts OFF (the Worker also reads a missing row as off).
-- The image and banner are uploaded like post images (post-images/{member}/{file}.webp); the lookbook is a PDF the media
-- Worker keeps in project-files/{member}/{file}.pdf. Whoever may see the project may read them. Deleting a project takes
-- its row with it.
create table if not exists project_details (
  project_id text not null primary key references projects (id) on delete cascade,
  image_path text,
  banner_path text,
  video_url text not null default '',
  logline text not null default '',
  synopsis text not null default '',
  shoot_month text not null default '' check (shoot_month = '' or shoot_month glob '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  timeline text not null default '',
  pay_type text not null default '' check (pay_type in ('', 'paid', 'deferred', 'sweat_equity')),
  budget_range text not null default '' check (budget_range in ('', 'micro', 'low', 'mid')),
  lookbook_path text,
  lookbook_name text not null default '',
  production_company text not null default '',
  website_url text not null default '',
  festivals text not null default '[]' check (json_valid(festivals) and json_type(festivals) = 'array'),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists project_details_image on project_details (image_path);
create index if not exists project_details_banner on project_details (banner_path);
create index if not exists project_details_lookbook on project_details (lookbook_path);

-- Where "Sweat equity" links to: the Super Admin sets it in Admin (empty: the pay type shows without a link).
create table if not exists project_settings (
  id integer not null primary key check (id = 1),
  sweat_equity_url text not null default '',
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by text references profiles (id) on delete set null
);
insert or ignore into project_settings (id) values (1);

insert or ignore into community_modules (id, enabled) values ('project_details', 0);
