-- Rough Cuts Events: the event's cover picture (Joey, Nov 28, 2026: "Allow image uploads for Rough Cut Events when creating
-- an Event"). The Super Admin uploads it with the community's picture editor, so it keeps its crop and position the way a
-- resource picture does: {"path": "...", "focusX": 50, "focusY": 50, "zoom": 1}, or {"url": "https://..."} for an older link.
-- cover_url stays and is still read; an event that only has a cover link gets it carried over here.
alter table rough_cut_events add column cover text check (cover is null or json_valid(cover));
update rough_cut_events set cover = json_object('url', cover_url, 'focusX', 50, 'focusY', 50, 'zoom', 1)
  where cover is null and cover_url is not null and cover_url like 'https://%';
