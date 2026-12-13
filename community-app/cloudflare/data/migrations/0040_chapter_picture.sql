-- A chapter's own picture (its avatar, square), next to its cover. The same shape as cover: a JSON picture from the
-- picture editor (an upload under chapter/{id}/ or an https link, and its crop). Additive; null means none yet.
alter table chapters add column picture text;
