# GUIDES-002: the AI label on sample member profiles

Kept as its own file so it doesn't clash with the project logs that pull request #237 is editing.

- 2026-12-31T20:13:20-05:00 | Claude Duet | Anthropic cloud session | model not recorded | GUIDES-002 | Live data change. Owner, Dec 31, 2026 (8:10 PM ET, project chat): "I'd label those 29 as AI first." In production, `profiles.ai_tag` went from 0 to 1 on exactly the 29 accounts where `is_ai = 1 and is_demo = 1`; the count was checked before and after, no other account changed, and one audit entry was written. Way back: `update profiles set ai_tag = 0 where is_ai = 1 and is_demo = 1;`, on the owner's yes only. The guides themselves stay off.
- 2026-12-31T20:15:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | GUIDES-002 | Error found. On the live site, signed out, a members-only sample profile still shows no "AI" label. Cause: `profilePage` in `community-app/cloudflare/data/src/modules/members.js` builds a small card for visitors and left out `is_ai` and `ai_tag`, which every other member card carries. The member cards (Members page and the lists that reuse it) also never drew the label.
- 2026-12-31T20:18:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | GUIDES-002 | Built, waiting for independent review. Branch agent/claude-duet/guides-002-ai-label from main bb860402.
  - `profilePage`: the visitor card now has `is_ai` and `ai_tag`. Nothing else is added to what a visitor can read.
  - `MembersParts.tsx` (grid and list cards) and `ProfileCard.tsx`: the existing AI badge sits beside the name when the label is on.
  - New data service test: a visitor sees the two flags on a members-only AI account and only the card's own fields.
  - Architecture impact: none. No new module, switch, migration, dependency or wording; the badge and its translations already exist.
  - Not run here: the app and data service suites (packages are not installed in this session); GitHub's checks run them on the pull request. Not checked: a signed-in page, a post, a real phone.
  - Left as they are: small picture tiles (Featured members, People near you, Discover rows), which open the labelled profile.
  - Not merged, not released. Release carries the data service and the app; each step waits for the owner.
- 2026-12-31T20:20:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | GUIDES-002 | Added: the welcome email's instruction said "a member who joined yesterday". When the guides are switched on for the first time, members who joined up to a week earlier get it, so it now says "in the last week" and asks the guide not to name the day.
- 2026-12-31T20:20:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | GUIDES-002 | Live switch changes. Owner, Dec 31, 2026 (8:17 PM ET, project chat): "Yes, turn both off", about the AI support helper and automatic translation. Production: support_settings.helper_on 1 to 0 and language_settings.auto_translate 1 to 0, read back, one audit entry each. Way back: both values to 1, on the owner's yes. CURRENT-STATUS.md should carry this with the next release record.
