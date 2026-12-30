// The pilot program's emails (docs/beta/BETA-PROGRAM.md build step 9; owner Dec 30, 2026: "Start building"). Each one
// here is a PROPOSED DRAFT: the words the Super Admin reads in Admin › Pilot emails, edits, and approves. Nothing in this
// file is ever sent on its own, and approving words sends nothing either (worker/routes.js has no send route). The site says
// "Pilot" wherever people read it (PILOT-001); ids keep "beta".
//
// Plain data only (no imports), so a test, the preview script and the screen can read it without the Worker.
//
// Every email has the same editable parts as the invite's wording editor (emailWording.js): subject, heading (a *word*
// between stars is drawn gold), greeting, body (a line of "1. " is a numbered step, "- " a bullet, a line wholly between
// stars a small heading, and a *word* inside a paragraph is gold), button words and small print. The layout, the button's
// address, the signature, the footer and the unsubscribe line are the layout's own and never part of the words.
//
// Placeholders are filled when an email is drawn: {{first_name}} and the email's own numbers (vars), and the link
// placeholders, which become links whose words and addresses are set in routes.js (never typed into the words).

/** What each placeholder stands for (the screen shows these). */
export const BETA_PLACEHOLDERS = Object.freeze({
  first_name: 'The person’s first name',
  points: 'The Pilot points this report earned',
  points_total: 'Their Pilot points so far',
  points_to_next: 'Pilot points to their next step',
  step: 'The step they just reached',
  months: 'Free months of Collective+ earned so far',
  level: 'Their new community level',
  link_days: 'How many days the join link works (30)',
  whatsapp_link: 'A link to the Founding Members WhatsApp group',
  whatsapp_beta_link: 'A link to the pilot WhatsApp group',
  kindness_code_link: 'A link to the Kindness Code',
});

/** The link placeholders and the words each link shows. */
export const BETA_LINK_WORDS = Object.freeze({ whatsapp_link: 'WhatsApp group', whatsapp_beta_link: 'WhatsApp group', kindness_code_link: 'Kindness Code' });

/** Made-up values for previews, so a draft reads as it would for a real person. */
export const SAMPLE_VALUES = Object.freeze({ first_name: 'Alex', points: '10', points_total: '85', points_to_next: '15', step: '3', months: '3', level: 'Rising', link_days: '30' });

/** The four groups, in the order the screen lists them. */
export const BETA_GROUPS = Object.freeze([
  { id: 'founding', label: 'Founding Members' },
  { id: 'triggered', label: 'When something happens (both groups)' },
  { id: 'pilot', label: 'Pilot Members (sign up from January 1)' },
  { id: 'phase', label: 'Phase starts (everyone in the pilot)' },
]);

/** Why the person got the email, in the footer (the layout draws it). */
export const BETA_REASONS = Object.freeze({
  founding: 'You’re getting this because you’re a Founding Member of the indie film collective.',
  triggered: 'You’re getting this because you’re testing with the indie film collective’s pilot program.',
  pilot: 'You’re getting this because you joined the indie film collective’s pilot program.',
  phase: 'You’re getting this because you’re part of the indie film collective’s pilot program.',
  signup: 'You’re getting this because you signed up on the indie film collective’s site.',
});

const e = (o) => Object.freeze({ ...o, vars: Object.freeze(o.vars ?? []), links: Object.freeze(o.links ?? []), words: Object.freeze({ ...o.words, blocks: Object.freeze(o.words.blocks) }) });
const FOUNDING_SIGN = 'founding';

/**
 * The emails, in order. id: what the plan calls it (2 to 7, A to D, B0 to B7, P2 to P4). when / who: for the screen.
 * button: a path inside the community site, or 'join_link' (made at send time, never in a preview). sentBy: 'website' when
 * the main site's own Worker would send it (B0), else 'community'. reason: the footer's why-you-got-this.
 */
export const BETA_EMAILS = Object.freeze([
  // Founding Members, after they join (Day 0 is the invite, email 1, in the invite's own wording editor).
  e({ id: '2', group: 'founding', name: 'Your front door', when: 'Day 2 after joining', who: 'Founding Members who haven’t done both steps', button: '/welcome', reason: FOUNDING_SIGN,
    links: ['whatsapp_link', 'kindness_code_link'],
    words: { subject: 'Two quick steps and you’re all the way in', blocks: {
      heading: 'Two steps to your *front door*',
      greeting: 'Hi {{first_name}},',
      body: 'Welcome in. There are two things every member does once, and together they take about five minutes.\n\n1. Read and agree to the Code of Conduct. It’s how we take care of each other, online and on set, and our {{kindness_code_link}} is the heart of it.\n2. Finish your profile: a photo, your name and where you’re based, your roles, and a line about what you make.\n\nA short tour follows. You can skip it and play it again any time.\n\nQuestions along the way? Ask in our Founding Members {{whatsapp_link}}.',
      button: 'Finish setting up',
      small: 'Already done both? Thank you. You can ignore this one.',
    } } }),
  e({ id: '3', group: 'founding', name: 'Find your people', when: 'Day 4 after joining', who: 'Founding Members', button: '/members', reason: FOUNDING_SIGN,
    words: { subject: 'Who would you love to make something with?', blocks: {
      heading: 'Find your *people*',
      greeting: 'Hi {{first_name}},',
      body: 'Independent filmmaking shouldn’t mean filmmaking alone.\n\n*Bring in your five*\nThink of the five people you’d most love to create with, and send them your invite link. It’s on your profile, ready to share.\n\n*Meet who’s already here*\nSearch members by role and by where they’re based. Say hello to someone whose work you like. That’s how a lot of good films start.',
      button: 'Find collaborators',
      small: 'Good things begin with good people.',
    } } }),
  e({ id: '4', group: 'founding', name: 'How to earn Collective+', when: 'Day 7 after joining', who: 'Founding Members', button: '/beta-hq/scorecard', reason: FOUNDING_SIGN,
    words: { subject: 'You can earn up to 18 months of Collective+. Here’s how.', blocks: {
      heading: 'Earn up to *18 months* of Collective+',
      greeting: 'Hi {{first_name}},',
      body: 'Membership is always free. As a Founding Member, you can also earn free months of Collective+, our extra options: Emerging, Talent, Creator, or Talent & Creator. You choose which.\n\n*How it works*\n- Testing earns Pilot points: finishing To test items, reporting bugs the team confirms, and checking fixes.\n- Every step of Pilot points is one free month: 25 points for the first, then 60, 100, 150 and on up to 700 for month 12.\n- The effort bonus adds up to 6 more months, for 18 in all: keep earning past 700, test in all four phases, or be named Tester of the Phase.\n\nPoints count once the team confirms them.\n\nPosting, helping and welcoming people earns community points and badges. That’s recognition, not Collective+, because the community always comes first.',
      button: 'See your scorecard',
      small: 'Testing is optional, encouraged and rewarded. The team approves every month before it’s added. Accounts that stay quiet for 60 days are hidden from other members until they sign back in.',
    } } }),
  e({ id: '5', group: 'founding', name: 'Show us your work', when: 'Day 12 after joining', who: 'Founding Members', button: '/projects', reason: FOUNDING_SIGN,
    words: { subject: 'What are you working on, {{first_name}}?', blocks: {
      heading: 'Show us your *work*',
      greeting: 'Hi {{first_name}},',
      body: 'We’d love to see what you make. Pick one:\n\n- Share a project you’re working on, so people can find you and join in.\n- Post a Rough Cut and get kind, honest notes from other filmmakers.\n- Come to an event and meet people, in person or on screen.\n\nSharing your work earns community points and badges along the way.',
      button: 'Share something',
      small: 'Good things happen when we show up.',
    } } }),
  e({ id: '6', group: 'founding', name: 'A note from Joseph', when: 'Day 21 after joining', who: 'Founding Members', button: '/beta-hq/scorecard', reason: FOUNDING_SIGN,
    vars: ['points_total'], links: ['whatsapp_link'],
    words: { subject: 'Three weeks in. How’s it going?', blocks: {
      heading: 'Three weeks *in*',
      greeting: 'Hi {{first_name}},',
      body: 'I wanted to check in myself. You’ve been a Founding Member for three weeks, and I’d love to know how it’s going.\n\nSo far you have {{points_total}} Pilot points. Your scorecard shows your community level and the reports the team has confirmed.\n\nWhat’s working for you? What isn’t? What do you wish the Collective did? Just hit reply. This comes straight to me, and I read every note.\n\nOr tell me in our Founding Members {{whatsapp_link}}.',
      button: 'Open my scorecard',
      small: 'Thank you for being here at the start.',
    } } }),
  e({ id: '7', group: 'founding', name: 'The pilot begins: Phase 1, Desktop', when: 'January 1, 2027 (to every Founding Member at once)', who: 'All Founding Members', button: '/beta-hq', reason: FOUNDING_SIGN,
    words: { subject: 'The pilot starts today. Phase 1 is Desktop.', blocks: {
      heading: 'The pilot *begins*',
      greeting: 'Hi {{first_name}},',
      body: 'Today is the first day of the pilot program, and you’re the reason it can start. Thank you. Your Founding Member badge is yours for good.\n\n*Phase 1: Desktop, January 1 to 31*\nThis month we test every part of the site on a computer. Open Pilot HQ, pick a To test item, and tell us whether it works or what went wrong. Most items take a few minutes.\n\n- Each answer is It works, Found a problem, or Skip.\n- Testing on a computer counts double this month.\n- Points count once the team confirms them.\n\nTesting is optional, encouraged and rewarded. After Desktop come Mobile, Tablet and a final check, and the public launch is Monday, April 19, 2027.',
      button: 'Open Pilot HQ',
      small: 'Dates can move: a phase ends only when no serious bug has been open for two weeks.',
    } } }),

  // When something happens, for Founding and Pilot Members alike.
  e({ id: 'A', group: 'triggered', name: 'You earned points', when: 'When the team confirms a report (at most one a day, bundled)', who: 'The member who reported it', button: '/beta-hq/scorecard', reason: 'triggered',
    vars: ['points', 'points_total', 'points_to_next'],
    words: { subject: 'You just earned {{points}} Pilot points', blocks: {
      heading: 'Nice *catch*',
      greeting: 'Hi {{first_name}},',
      body: 'The team confirmed your report, and you earned {{points}} Pilot points. Thank you. Clear reports like yours are how the site gets better for everyone.\n\nYou have {{points_total}} Pilot points now, {{points_to_next}} away from your next step and another free month of Collective+.',
      button: 'See your scorecard',
      small: 'We bundle these, so you get at most one a day.',
    } } }),
  e({ id: 'B', group: 'triggered', name: 'You reached a new step', when: 'When a member’s Pilot points reach a new step', who: 'The member', button: '/beta-hq/scorecard', reason: 'triggered',
    vars: ['step', 'months'],
    words: { subject: 'Step {{step}}: another free month of Collective+', blocks: {
      heading: 'You reached *step {{step}}*',
      greeting: 'Hi {{first_name}},',
      body: 'Your Pilot points just reached step {{step}}. That’s one more free month of Collective+, for {{months}} months so far.\n\nThe team approves each month within a few days. It goes on the Collective+ option you chose: Emerging, Talent, Creator, or Talent & Creator. You can change your choice on your scorecard.',
      button: 'Choose my Collective+ option',
      small: 'Collective+ months come from testing only. Membership itself is always free.',
    } } }),
  e({ id: 'C', group: 'triggered', name: 'We miss you', when: '7 days before a quiet account is hidden', who: 'Members with no activity for 53 days', button: '/', reason: 'triggered',
    words: { subject: 'We miss you, {{first_name}}', blocks: {
      heading: 'We *miss* you',
      greeting: 'Hi {{first_name}},',
      body: 'It’s been a while since we’ve seen you in the Collective. To keep the community feeling alive, accounts that stay quiet are hidden from other members, and yours will be hidden in 7 days.\n\nNothing is deleted. Your profile, your work and your messages stay just as they are, and signing in any time makes you visible again.',
      button: 'Sign in and say hello',
      small: 'Accounts are hidden after 60 days without any activity.',
    } } }),
  e({ id: 'D', group: 'triggered', name: 'You reached a new community level', when: 'When a member reaches Spark, Rising, Thriving, Inspiring or Legacy', who: 'The member', button: '/beta-hq/scorecard', reason: 'triggered',
    vars: ['level'],
    words: { subject: 'You’re {{level}} now', blocks: {
      heading: 'You reached *{{level}}*',
      greeting: 'Hi {{first_name}},',
      body: 'Posting, helping and welcoming people adds up. You’ve reached {{level}}, and your new badge is on your profile.\n\nCommunity levels are about recognition: Spark, Rising, Thriving, Inspiring and Legacy. They don’t add Collective+ months. Those come from testing, and the community always comes first.',
      button: 'See my scorecard',
      small: 'Thank you for making this a good place to be.',
    } } }),

  // Pilot Members: people who sign up from January 1, 2027 and wait for an invite.
  e({ id: 'B0', group: 'pilot', name: 'You’re on the waitlist', when: 'Right away, when someone signs up on the main site from January 1', who: 'New sign-ups', button: '/beta', sentBy: 'website', reason: 'signup',
    words: { subject: 'You’re on the list, {{first_name}}. Your invite is on its way.', blocks: {
      heading: 'You’re on the *list*',
      greeting: 'Hi {{first_name}},',
      body: 'Thanks for raising your hand. The Indie Film Collective is a home for actors, artists and filmmakers who share their work, crew up and make films together.\n\n*What happens next*\n1. Sit tight. There’s nothing else to do right now.\n2. Watch your inbox. We invite people into the pilot in small groups, and your personal invite comes with your own link.\n3. Come in as a Pilot Member. You’ll help us test the site before the public launch on April 19, 2027, and you can earn up to 6 free months of Collective+, or 12 with the effort bonus.\n\nKeep telling stories. Keep creating. And remember, you don’t have to do it alone.',
      button: 'Learn about the pilot',
      small: 'Lights. Camera. Community.',
    } } }),
  e({ id: 'B1', group: 'pilot', name: 'Your invite', when: 'When the team invites them in', who: 'Pilot sign-ups', button: 'join_link', reason: 'signup',
    vars: ['link_days'], links: ['kindness_code_link'],
    words: { subject: 'You’re invited to the pilot, {{first_name}}', blocks: {
      heading: 'Your pilot spot is *ready*',
      greeting: 'Hi {{first_name}},',
      body: 'Good news: your spot in the Indie Film Collective’s pilot program is ready.\n\nAs a Pilot Member, you’ll help us test the site before it opens to everyone on April 19, 2027. Testing is optional, and it’s rewarded with free months of Collective+.\n\nBefore you come in, take a minute with our {{kindness_code_link}}. It’s how we take care of each other here.',
      button: 'Come join us',
      small: 'The link works for {{link_days}} days. You sign in with a code we email you, or with Google. If this wasn’t you, ignore this email.',
    } } }),
  e({ id: 'B2', group: 'pilot', name: 'Welcome to the pilot', when: 'Day 0, when they join', who: 'Pilot Members', button: '/beta-hq', reason: 'pilot',
    links: ['whatsapp_beta_link'],
    words: { subject: 'Welcome in, {{first_name}}. Here’s how the pilot works.', blocks: {
      heading: 'Welcome to the *pilot*',
      greeting: 'Hi {{first_name}},',
      body: 'You’re in. Thank you for helping us build this.\n\n*The four phases*\n1. Desktop: January 1 to 31\n2. Mobile: February 1 to March 14\n3. Tablet: March 15 to April 4\n4. Release candidate: April 5 to 18\n\nThe public launch is Monday, April 19, 2027. A phase moves on only when no serious bug has been open for two weeks, so dates can move.\n\n*What you can earn*\nTesting earns Pilot points, and every step of points is a free month of Collective+: up to 6 months, or 12 with the effort bonus.\n\nCome say hello in our pilot {{whatsapp_beta_link}}.',
      button: 'Open Pilot HQ',
      small: 'Membership is always free. Collective+ months come from testing only.',
    } } }),
  e({ id: 'B3', group: 'pilot', name: 'How testing works', when: 'Day 2 after joining', who: 'Pilot Members', button: '/beta-hq', reason: 'pilot',
    words: { subject: 'How testing works, in two minutes', blocks: {
      heading: 'How testing *works*',
      greeting: 'Hi {{first_name}},',
      body: 'Each phase has a list of things to try, called To test. Most items take a few minutes.\n\n1. Open an item in Pilot HQ and follow its steps.\n2. Tell us what happened: It works, Found a problem, or Skip.\n3. Found a problem? Say what you did and what you saw. A screenshot or a short video helps a lot.\n\nTick each kind of device you use: computer, tablet or phone. Points count once the team confirms them, and To test points stop at 20 a day so everyone has a fair chance.\n\nThe current phase’s device counts double, and so do the bug bash weekends we announce.',
      button: 'See what to test',
      small: 'Testing is optional, encouraged and rewarded.',
    } } }),
  e({ id: 'B4', group: 'pilot', name: 'Your first To test items', when: 'Day 4 after joining', who: 'Pilot Members', button: '/beta-hq', reason: 'pilot',
    links: ['whatsapp_beta_link'],
    words: { subject: 'Your first things to try are ready', blocks: {
      heading: 'Your first *To test* items',
      greeting: 'Hi {{first_name}},',
      body: 'Your first To test items for this phase are waiting in Pilot HQ. Even one item helps.\n\nItems nobody has tested yet earn 2 extra points, and finishing every item in a phase on one device earns 10 more.\n\nStuck on a step? Ask in our pilot {{whatsapp_beta_link}}.',
      button: 'Start testing',
      small: 'Testing is optional, encouraged and rewarded.',
    } } }),
  e({ id: 'B5', group: 'pilot', name: 'How to earn Collective+', when: 'Day 7 after joining', who: 'Pilot Members', button: '/beta-hq/scorecard', reason: 'pilot',
    words: { subject: 'You can earn up to 12 months of Collective+. Here’s how.', blocks: {
      heading: 'Earn up to *12 months* of Collective+',
      greeting: 'Hi {{first_name}},',
      body: 'Membership is always free. As a Pilot Member, you can also earn free months of Collective+, our extra options: Emerging, Talent, Creator, or Talent & Creator. You choose which.\n\n*How it works*\n- Every step of Pilot points is one free month: 25 points for the first, then 60, 100, 150, 200 and 260 for month 6.\n- The effort bonus adds up to 6 more months, for 12 in all: keep earning past 260, test in all four phases, or be named Tester of the Phase.\n- A confirmed bug earns 5, 10 or 20 points, depending on how serious it is, plus 3 for clear steps, a screenshot or a video.\n\nYour scorecard shows your points, your step and how far you are from the next one.',
      button: 'See your scorecard',
      small: 'The team approves every month before it’s added.',
    } } }),
  e({ id: 'B6', group: 'pilot', name: 'A note from Joseph', when: 'Day 14 after joining', who: 'Pilot Members', button: '/beta-hq/scorecard', reason: 'pilot',
    vars: ['points_total'], links: ['whatsapp_beta_link'],
    words: { subject: 'Two weeks in. How’s testing going?', blocks: {
      heading: 'Two weeks *in*',
      greeting: 'Hi {{first_name}},',
      body: 'I wanted to check in myself. You’ve been testing with us for two weeks, and you have {{points_total}} Pilot points so far.\n\nWhat’s been easy? What’s been confusing? What would you change? Just hit reply. This comes straight to me, and I read every note.\n\nOr tell me in our pilot {{whatsapp_beta_link}}.',
      button: 'Open my scorecard',
      small: 'Thank you for giving your time to this.',
    } } }),
  e({ id: 'B7', group: 'pilot', name: 'Phase results', when: 'When a phase ends (the team sends it)', who: 'Pilot Members', button: '/beta-hq/scorecard', reason: 'pilot',
    words: { subject: 'This phase is done. Here’s what you helped fix.', blocks: {
      heading: 'What you helped *fix*',
      greeting: 'Hi {{first_name}},',
      body: 'This phase is done, and the site is better because of you. Thank you.\n\nYour numbers, the fixes you helped with and this phase’s Tester of the Phase are on your scorecard. Every fix is on the changelog too, with credit to the people who found it.\n\nThe next phase starts soon, and we’ll email you the day it does.',
      button: 'See my scorecard',
      small: 'Didn’t get a chance to test this phase? You can jump in any time.',
    } } }),

  // The start of each later phase, to everyone in the pilot (Founding and Pilot Members). Phase 1 is email 7.
  e({ id: 'P2', group: 'phase', name: 'Phase 2 starts: Mobile', when: 'February 1, 2027 (or the day Phase 2 starts)', who: 'Everyone in the pilot', button: '/beta-hq', reason: 'phase',
    words: { subject: 'Phase 2 starts today: Mobile', blocks: {
      heading: 'Phase 2: *Mobile*',
      greeting: 'Hi {{first_name}},',
      body: 'Desktop is done. Thank you to everyone who tested it.\n\n*Phase 2: Mobile, February 1 to March 14*\nNow we test the site on phones. Open Pilot HQ on your phone, pick a To test item, and tell us how it went. Testing on a phone counts double this phase.\n\nIf you use the site from your phone’s home screen, test it that way too. That’s how a lot of people will use it.',
      button: 'Open Pilot HQ',
      small: 'Dates can move: a phase ends only when no serious bug has been open for two weeks.',
    } } }),
  e({ id: 'P3', group: 'phase', name: 'Phase 3 starts: Tablet', when: 'March 15, 2027 (or the day Phase 3 starts)', who: 'Everyone in the pilot', button: '/beta-hq', reason: 'phase',
    words: { subject: 'Phase 3 starts today: Tablet', blocks: {
      heading: 'Phase 3: *Tablet*',
      greeting: 'Hi {{first_name}},',
      body: 'Phones are done. Thank you for every report.\n\n*Phase 3: Tablet, March 15 to April 4*\nNow we test on tablets, held both ways. Open Pilot HQ on a tablet, pick a To test item, and tell us how it went. Testing on a tablet counts double this phase.\n\nNo tablet? You can still help by checking fixes from earlier phases on any device.',
      button: 'Open Pilot HQ',
      small: 'Dates can move: a phase ends only when no serious bug has been open for two weeks.',
    } } }),
  e({ id: 'P4', group: 'phase', name: 'The final check: Release candidate', when: 'April 5, 2027 (or the day the last phase starts)', who: 'Everyone in the pilot', button: '/beta-hq', reason: 'phase',
    words: { subject: 'The final check starts today', blocks: {
      heading: 'The final *check*',
      greeting: 'Hi {{first_name}},',
      body: 'This is the last phase before the public launch on Monday, April 19, 2027.\n\n*Release candidate, April 5 to 18*\nWe check everything one more time, on every kind of device. Every point counts double in these two weeks.\n\nIf you tested in Desktop, Mobile and Tablet, finishing this phase too earns the every-phase bonus: one more free month of Collective+.',
      button: 'Open Pilot HQ',
      small: 'Thank you for getting us here.',
    } } }),
]);
