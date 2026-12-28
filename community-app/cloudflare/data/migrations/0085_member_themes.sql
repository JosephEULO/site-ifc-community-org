-- Member themes (THEMES-001, owner Dec 2026; src/modules/memberThemes.js, app src/core/themes/themes.ts). Switch
-- member_themes, off to start; a missing row reads as off (moduleGate.js SEEDED_OFF). While it is on, members choose a
-- matched colour theme in Settings, Appearance (Golden Hour, today's look, is the default) and the logo's clapperboard
-- follows it. account_settings.palette keeps each member's choice; null means "not chosen", so the old dark / light /
-- system choice still applies. No CHECK on the column: the list of themes lives in the app and the Worker's generated copy
-- (src/themeIds.generated.js), so dropping a theme stays a one-line change.
insert or ignore into community_modules (id, enabled) values ('member_themes', 0);

alter table account_settings add column palette text;
