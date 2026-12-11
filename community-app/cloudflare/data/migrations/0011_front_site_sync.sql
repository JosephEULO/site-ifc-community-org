-- Front-site sign-ups (frontSiteSync.js): how far the 10-minute copy has read the front site's cards, so each front card
-- is copied once. A card the Super Admin removes, or that goes with a deleted account, then stays gone.
create table if not exists front_site_sync (
  id integer primary key check (id = 1),
  last_front_id integer not null default 0
);
insert or ignore into front_site_sync (id, last_front_id) values (1, 0);
