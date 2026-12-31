# BANNER-001: the member banner, blended with a badge and laurel row

Records for this task, kept in one file because other open pull requests edit the shared logs (as REEL-002 does).
Owner's ask, Dec 31, 2026: combine the layout he liked with our member banner. He saw a mock-up first, then asked for the
build, with the faces of everyone the member is connected to.

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T01:40:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | BANNER-001 | In progress] Branch from main d15de252.
- **Kit feature `profile_banner_blend`** (You group, feature of core_profiles, off to start). It changes how the profile banner v2 (`profile_banner_v2`) is laid out, and does nothing while that switch is off. With this switch off, both the banner and the page under it are as they are today.
  - One row at the foot of the banner holds the featured badge, Founding Member, the pinned badges with the month each was earned, and festival laurels. It replaces the three places badges show today.
  - A connections line: how many, and up to eight faces (six on a phone).
  - One gold button (Connect, or Message once connected; Invite friends for the owner). Share gets its own button. Staff links move into the menu.
- **Privacy.** Until now a connection was seen only by the two people in it. With the switch on, signed-in members see a member's connections. Visitors never do. Each member can hide theirs in Settings, Privacy, which also takes their face off other members' banners. Blocks are respected both ways. The switch is the owner's to turn on.
- **Database.** One new table of the module's own (block 0470-0479), for that setting. Nothing existing changes. It runs only on the owner's yes.
- Affected: the member profile (Studio and classic layouts), its signed-out card, one new row in Settings, two new data-service routes and one setting route.
- Not affected: `ProfileOverview.tsx` and Featured Work (REEL-002, PR #215), member cards, the connections page.
- Rollback: turn the switch off, or revert the merge. The table can stay.
