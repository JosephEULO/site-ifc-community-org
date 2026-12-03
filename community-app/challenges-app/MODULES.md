# IFC Challenges modules

Core, always on: the four challenge home pages (Film, Script, Actor, Craft), each challenge's page, Brief and rules, Timeline, community sign-in, and the organizer page.

Every other part is a module with its own switch. In the real database every switch starts **off** (migration 0002). A challenge can also switch a module off for itself.

| Module | From the sketches | Built |
|---|---|---|
| Sign up | Sign up buttons on all four | Yes |
| Crew Up | Crew Up (Film), Pair Up (Script), Reader board (Actor) | Yes: post a team, list yourself, ask to join, invite |
| My team | My team roster and invites | Yes: lead invites, invited member accepts, lead accepts asks, crew on several teams |
| Entries | Entry form and rights boxes | Yes: one entry per team or solo member; late marked; details editable until selected |
| File uploads | Upload boxes | Yes, to R2 in 50 MB parts; release forms private. Needs an R2 bucket |
| Sealed prompt | Prompt sealed / revealed, genre or circumstance draw | Yes: sealed text never leaves the server before kickoff |
| Screening | Watch party, table read, showcase schedule | Schedule yes; the player is its own module |
| Jury scorecards | FilmFreeway-style judging | Yes: weighted 0–10 criteria, flags, private notes; blind reads for Script |
| Written feedback | Feedback to the team | Yes: released after winners only if the challenge shares it; scores never shown |
| Audience Award | Votes | Yes: up to N votes, none for your own entry |
| Winners and laurels | Laurel downloads | Yes, using ifc-laurel.js and the IFC logo unchanged |
| Past challenges | Archive | Yes |
| Casting pool | Actor tapes for other challenges | Switch and data only; search screen later |
| Craft material packs | "What everyone starts with" | Shown on the brief; the pack download needs R2 |
| Add to calendar | Add all to calendar | Yes (.ics) |
| Theater player | Open the Theater | Not built: needs Cloudflare Stream (paid) |
| Live chat and Q&A | Live chat | Not built |
| Entry fees | Fees and waiver codes | Not built: no payments |
