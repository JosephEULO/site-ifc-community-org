-- Reactions on comments (Joey, 2026-11-27: "add these to comments and make the heart red"): the same three reactions as
-- posts (Applause, Insightful, Love), one of each kind per member per comment.
--   * Behind the comment_reactions switch, which starts off: a missing community_modules row reads as off for this
--     switch (src/modules/content.js, commentReactionsOn), so no row is seeded here and the data move leaves it alone.
--   * The data service reads this table only while the switch is on, and reads it as empty if the table is missing, so
--     the Worker can go out before this migration runs without breaking the feed.
--   * Supabase gets no matching table (no new Supabase changes while the community moves to Cloudflare).
create table if not exists "comment_reactions" (
  "comment_id" text not null,
  "profile_id" text not null,
  "kind" text not null check ("kind" in ('applause', 'insight', 'heart')),
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("comment_id", "profile_id", "kind"),
  foreign key ("comment_id") references "comments" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create index if not exists "comment_reactions_profile_idx" on "comment_reactions" ("profile_id");
