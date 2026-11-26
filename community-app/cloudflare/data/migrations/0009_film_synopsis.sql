-- Rough Cuts: a synopsis beside the logline (Joey, 2026-11-26: "Make the Synopsis Box for Share a Rough Cut 4000 characters
-- and add a Log-Line Text box below title and above synopsis").
--   * films.logline keeps its 10 to 300 characters and is the logline. Until now the Rough Cut form labelled that box
--     "Synopsis", so films shared before this change show their old text as the logline.
--   * films.synopsis is new: empty by default, up to 4,000 characters. The data service checks the length (src/modules/films.js);
--     SQLite can't add a check to an existing table's new column with a value from another column, and none is needed here.
--   * Supabase has no such column and gets none (no new Supabase changes while the community moves to Cloudflare). The data
--     move (tools/move-data) leaves a column missing from the export to its default, so moved films get an empty synopsis.
alter table films add column "synopsis" text not null default '';
