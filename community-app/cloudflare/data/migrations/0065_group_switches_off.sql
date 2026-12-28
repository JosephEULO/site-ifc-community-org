-- The Production and Learning group switches (KIT-001, review finding 4): new switches start off (owner rule R-001), so
-- their rows are seeded off here. The app also lists both in MODULES_OFF_BY_DEFAULT, and the Worker keeps them in SEEDED_OFF.
-- They only hide menu groups, matter only while Grouped menu is on, and have no tables or routes of their own.
insert or ignore into community_modules (id, enabled) values ('group_production', 0), ('group_learning', 0);
