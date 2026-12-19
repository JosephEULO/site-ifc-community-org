-- Required profile (switch profile_required, src/modules/profileRequired.js). Starts off. While on, the photo, name and
-- place, roles and bio steps of profile setup can't be skipped, and members missing any of them are sent to finish them.
-- Nothing new is stored: the profile's own fields decide.
insert or ignore into community_modules (id, enabled) values ('profile_required', 0);
