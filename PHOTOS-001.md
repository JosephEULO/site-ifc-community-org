# PHOTOS-001: photos on a member's profile

Records for this task, kept in one file because other open pull requests edit the shared logs (as BANNER-001 and REEL-002 do).
Owner's ask, Dec 31, 2026: new sections for member profiles. He saw a mock-up of all of them, was asked which part to
build first, and answered "Photos".

## BUILD-PLAN supplement: scope and impact

- [2026-12-31T03:45:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | PHOTOS-001 | In progress] Branch `agent/claude-duet/photos-001-profile-photos` from main 94d7737a.
- **Kit feature `profile_photos`** (You group, feature of core_profiles, off to start). With the switch off, profiles are exactly as they are today.
  - A Photos section on the profile: the member's photos in the order they chose, in three collections (Headshots, Stills, On set), with a viewer to look through them.
  - The member adds a photo, writes a description, picks the collection and who can see it, puts them in order, and removes one for good.
  - Other members can report a photo; moderators hide it or leave it up.
- **Why its own table.** Who can see each photo, blocks, reports and hiding have to be decided by the data service for every single photo, and by the media service for every file. The profile's `portfolio` text can't do that.
- **Database.** Two new tables of the module's own (block 0480-0489). Nothing existing changes. They are created only on the owner's yes.
- **Media.** Uses the existing photo upload and storage. Nothing new is stored in a new place, and no test uploads anything to the live storage.
- Affected: the member profile (Studio and classic layouts), the moderation page, the rule for reading a profile file (`media.js`).
- Not affected: Featured Work and the video work on #220 and #174 (`ProfileOverview.tsx`, `PortfolioEditor.tsx`, `renderers.tsx`), and the languages work on #217.
- Not in this task: comments on photos, videos, credits, focus, and projects in development. Each is its own later part.
- Rollback: turn the switch off, or revert the merge. The tables can stay.
