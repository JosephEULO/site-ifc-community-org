-- CARDEDIT-001: the Super Admin edits a sign-up card in Admin, Members, Onboarding (owner request: "Super Admin can edit the
-- signup cards in super admin area"). Switch signup_card_edit, a feature of onboarding, off to start; the Worker also reads
-- a MISSING row as off, so deploying the Worker before this migration keeps today's list and the edit routes answer 404.
-- Editing never changes a card's status and sends nothing. A card whose invite was accepted (status joined) is not editable.
insert or ignore into community_modules (id, enabled) values ('signup_card_edit', 0);
-- The second and third roles the Super Admin picks (labels from the community role list, like role). Null: none.
alter table onboarding_signups add column role_2 text check (role_2 is null or length(role_2) <= 60);
alter table onboarding_signups add column role_3 text check (role_3 is null or length(role_3) <= 60);
-- The place as the Super Admin wrote it for the card (shown in place of the website's place label once edited).
alter table onboarding_signups add column place_label text check (place_label is null or length(place_label) <= 200);
-- The address the card arrived with, kept once the Super Admin changes the email, so the website's own copy of the card
-- (keyed by that address) can still be read. Never sent to the browser.
alter table onboarding_signups add column website_email text check (website_email is null or length(website_email) <= 254);
-- When the Super Admin last edited the card (null: never). Shown as "Edited".
alter table onboarding_signups add column edited_at text;
