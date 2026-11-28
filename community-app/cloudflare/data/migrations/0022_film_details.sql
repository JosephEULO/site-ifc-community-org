-- Film details on the Screening Room's Submit a film form (Joey, Nov 28, 2026: "For the Screening Room- Submit a film
-- workflow, add a optional Synopsis, poster image, and Genre Dropdown", then "Add all of them" for logline, runtime and
-- year, format, credits linked to member profiles, festivals and awards as laurels, trailer link, language and subtitles,
-- and a content advisory). Every field is optional. Behind the screening_film_details switch, off to start (the Worker
-- also reads a missing row as off). Genre and format reuse films.genre and films.film_format; the logline and runtime
-- were already there.
-- films.synopsis is also what Rough Cuts' 4,000-character synopsis box (Nov 26) saves into; until now the data service
-- had no column for it and dropped it.
-- The poster is uploaded like a post image (post-images/{member}/{file}.webp) and the film keeps its path; anyone who
-- may watch the film may read it, while the switch is on.
alter table films add column synopsis text not null default '';
alter table films add column poster_path text;
alter table films add column release_year integer;
-- [{ "role": "director" | "writer" | "dop", "name": "...", "member_id": "<profile id>" | null }], up to 12.
alter table films add column film_people text not null default '[]';
-- [{ "festival": "...", "award": "..." , "year": 2026 | null }], up to 12.
alter table films add column laurels text not null default '[]';
alter table films add column trailer_url text not null default '';
alter table films add column film_language text not null default '';
alter table films add column subtitles text not null default '';
alter table films add column content_advisory text not null default '';

create index if not exists films_poster_path on films (poster_path);

insert or ignore into community_modules (id, enabled) values ('screening_film_details', 0);
