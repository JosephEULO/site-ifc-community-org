# LAUREL-001: awards on film credits are checked before they reach another member's banner

Records for this task, kept in one file because other open pull requests edit the shared logs (as BANNER-001 does).

## The gap

The blended member banner (BANNER-001, live since Dec 31, 2026) shows festival laurels from listed Screening Room films a
member is credited on. The team looks at a film before listing it, but the filmmaker could add an award or credit a member
afterwards, and the laurel showed on that member's banner with nobody asked and nobody having looked.

## The fix, and why this one

- [2026-12-31T03:45:00-05:00 | Claude Duet | Anthropic cloud session | model not recorded | LAUREL-001 | In progress] Branch from main 94d7737a.
- **Chosen: the team checks it.** Films already wait for a moderator before they are listed, so the check, its page and its button exist. What was missing is the same look at what is added later.
- **Not chosen: the credited member accepts each credit.** The site has nothing for that yet: it needs a table, a notification and a screen, and laurels shown today would disappear until each member answered. It can still come later on top of this.
- What the filmmaker adds to a saved film is stored with `unchecked: true` on that one award or credit, inside the film's own `laurels` and `film_people` lists. The banner skips those for everyone but the filmmaker. Awards already checked stay up meanwhile.
- A moderator opens the film and presses "They're right"; the film stays listed throughout, and the filmmaker isn't told "listed" twice. Nobody checks their own film.
- **No migration, no new switch, no new route.** Existing films carry no mark, so what shows today keeps showing.
- Live effect, counted on production on Dec 31 (counts only): 3 banner laurels show today, 2 of them through a credit on someone else's film; 0 would disappear.

## Affected

`filmDetails.js`, `films.js` and `bannerBlend.js` in the data service; the Screening Room page and film page (team and filmmaker only); the preview's copy of the same rules; four words files (en, es, fr, pt).

Not affected: the film page still shows every award and credit to members, as before; Rough Cuts; awards given by the community; challenge awards.

## Known limits

- An award a filmmaker claims on their own film still shows on their own banner at once.
- The check is a person looking; it doesn't prove an award was won.
- Awards added after listing and before this goes live carry no mark, so they count as checked.
- If the filmmaker saves again between a moderator opening the film and pressing the button, that addition is marked checked unseen. Listing a film has always had the same small window. A save at the very moment of the click is caught.
- Spanish, French and Portuguese words need a native speaker's read.
- Rollback: revert the merge. The marks left in the lists are ignored by the older code.
