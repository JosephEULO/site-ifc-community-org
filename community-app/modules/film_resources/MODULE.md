# Film Resources (`film_resources`, FRES-001)

One page (`/film-resources`) for nine kinds of listing: locations to shoot, gear, studios and rehearsal rooms, festivals and
deadlines, film offices and permits, grants and tax credits, classes, meetup spots and local deals. Asked for by the owner
on Dec 23, 2026 ("Lets build this out New, and very useful to filmmakers").

- **Switch:** `film_resources`, off to start. **Level:** Community and up.
- **Who does what:** any member adds a listing (ten waiting at most); a Moderator or the Super Admin approves it before
  anyone else sees it. A member's later change waits for approval again. The team edits, archives and restores any listing;
  only the Super Admin deletes one for good. Everything is in the audit log.
- **Near:** from the place on the reader's own profile, city first and then US state. Never a device's location.
- **Privacy:** a listing holds a city or a state. An address that starts with a number is refused. Contact goes through the
  member's profile.
- **Deadlines:** a listing past its deadline leaves the page by itself.
- **Near Me** shows the nearest listings of each kind while both switches are on (`src/core/filmResources.ts`).
- **While off:** no page, no menu item and every route answers 404. Nothing else changes.
- **Not in this version:** photos on listings, booking and payment.
