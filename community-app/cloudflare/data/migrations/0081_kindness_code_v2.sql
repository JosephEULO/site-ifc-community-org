-- The Collective Kindness Code, Version 2 (KC-002, owner decision relayed Dec 20, 2026: "V2, members re-accept"). Switch
-- kindness_code_v2, off to start, folded under code_of_conduct. While it's off the Code stays at Version 1 and nothing
-- changes; a missing row also reads as off (moduleGate.js SEEDED_OFF), so nothing changes before this migration runs.
-- While it's on, every member whose agreement is to an older version is asked once, at their next sign-in, to agree to
-- Version 2. No new table or column: conduct_agreements (0053) already keeps one row per member and version, with when.
-- Number 0081 is in the site range 0001-0099 (0064-0071, 0075, 0080, 0085 and 0090 are on main or open PRs; 0070-0079
-- is the teen block).
insert or ignore into community_modules (id, enabled) values ('kindness_code_v2', 0);
