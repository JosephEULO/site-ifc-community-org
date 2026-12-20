-- The Collective Kindness Code in four short cards (KC-004, owner Dec 20, 2026: "break that into separate cards so people
-- can get a little bit at a time"). Switch kindness_cards_split, off to start, folded under code_of_conduct. It only
-- changes how the agree screen is laid out (four cards with Back and Next instead of one long card); the words, the one
-- tick box and the version agreed to are the same, so no table or column is added. While it's off, or before this
-- migration runs (a missing row reads as off, moduleGate.js SEEDED_OFF), the single card shows as today.
-- Number 0086 is the next free number after main's highest (0085); 0090 is taken by an open PR.
insert or ignore into community_modules (id, enabled) values ('kindness_cards_split', 0);
