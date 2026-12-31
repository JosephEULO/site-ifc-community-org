-- Twelve more languages a chapter's site can open in (LANG-015, Dec 23, 2026, and Persian, LANG-016,
-- Dec 31, 2026). chapters.language keeps its check (en, es, fr, pt), because changing a check means rebuilding the table. A chapter set to one of the newer languages keeps it here, with
-- 'en' in language; null means language is the answer. src/modules/chapters.js reads and writes the two as one, and works
-- without this column too: until this migration runs, choosing a newer language is refused with the reason.
-- Additive only: no row changes. Number 0082 is in the site range 0001-0099 (0076-0079 stay with the teen block, 0091 is
-- KC-004's, 0083 is free).
alter table chapters add column newer_language text
  check (newer_language is null or newer_language in ('zh', 'ja', 'ko', 'hi', 'it', 'de', 'tl', 'ar', 'fa', 'ru', 'vi', 'th'));
