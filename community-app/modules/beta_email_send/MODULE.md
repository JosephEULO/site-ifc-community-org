# Send pilot emails (beta_email_send)

A switch only, beside Pilot emails (beta_emails) under Onboarding; it does nothing unless Pilot emails is on too. Its routes and its panel live in beta_emails
(worker/send.js), whose send handlers read this switch strictly: while it is off they answer 404 to everyone.

What it allows, while on:

- **Which email:** Founding email 7, "The pilot begins", and no other. The other pilot emails stay drafts.
- **Which words:** the version the Super Admin approved in Admin › Pilot emails, as the preview showed it. The press
  names that version; a newer approval or a draft after it means pressing again.
- **Who gets it:** every Founding Member (joined before midnight in New York on Jan 1, 2027, or granted by hand, and not
  revoked), not deleted, AI, demo or trashed, not suspended or hibernated (by the Super Admin or for inactivity), with an email address, who hasn't unsubscribed
  or reported one of our emails as spam. Checked at the press and again at each email's turn. Pilot Members, who join
  from Jan 1, don't get it. Each email has an unsubscribe line and a one-click unsubscribe header.
- **How it goes:** the press puts one email per person in the site's email outbox, which sends them a few a minute after
  the site's other emails. It keeps 100 of the day's Brevo emails for sign-in codes: past that, the rest go through a
  backup sender if one is set up, otherwise the next day.
- **Once:** an email already waiting or sent to someone is never queued for them again, so pressing twice sends nothing
  new. One that Brevo refused or that was stopped can be sent by pressing again.
- **Only the Super Admin presses Send,** not in View as, and the press must name the number of people the page showed.
- **Off stops it:** switching this off (or Pilot emails, or Onboarding) cancels every one still waiting when its turn comes.

Starts off. No tables of its own: it uses email_outbox.
