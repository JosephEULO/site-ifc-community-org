// GENERATED from community-app/src/core/modules/catalog.ts by `pnpm gen:modules`. Do not edit by hand:
// src/core/modules/catalog.sync.test.ts fails when this file and the app's module definitions differ.
export const MODULE_CATALOG = Object.freeze({
  "levels": [
    "core",
    "module",
    "feature",
    "connector",
    "app",
    "lab"
  ],
  "groups": [
    {
      "id": "everyday",
      "label": "Everyday"
    },
    {
      "id": "people",
      "label": "People"
    },
    {
      "id": "rooms_events",
      "label": "Meetups"
    },
    {
      "id": "work",
      "label": "Gigs"
    },
    {
      "id": "showcase",
      "label": "Showcase"
    },
    {
      "id": "learn",
      "label": "Level-Up"
    },
    {
      "id": "you",
      "label": "You"
    },
    {
      "id": "staff",
      "label": "Staff & site"
    },
    {
      "id": "signin",
      "label": "Sign-in & safety"
    },
    {
      "id": "outreach",
      "label": "Outreach & analytics"
    }
  ],
  "core": [
    {
      "id": "core_signin",
      "label": "Sign-in",
      "description": "Emailed codes, Google and Facebook, sessions and sign-out.",
      "level": "core",
      "code": "K-SIGNIN"
    },
    {
      "id": "core_profiles",
      "label": "Profiles and accounts",
      "description": "Member profiles, handles, settings and your data.",
      "level": "core",
      "code": "K-PROFILES"
    },
    {
      "id": "core_feed",
      "label": "Home feed",
      "description": "Posts, comments, reactions and moderation.",
      "level": "core",
      "code": "K-FEED"
    },
    {
      "id": "core_spaces",
      "label": "Spaces",
      "description": "The Lounge, Rooms and the Lab, with their members.",
      "level": "core",
      "code": "K-SPACES"
    },
    {
      "id": "core_guides",
      "label": "Guides",
      "description": "The community’s AI guides and their chats.",
      "level": "core",
      "code": "K-GUIDES"
    },
    {
      "id": "core_admin",
      "label": "Admin",
      "description": "The Super Admin and moderator tools.",
      "level": "core",
      "code": "K-ADMIN"
    }
  ],
  "modules": [
    {
      "id": "lab_applications",
      "label": "Lab applications",
      "description": "New applications to Indie Film Lab. Turning this off pauses new applications; pending ones stay in your queue.",
      "group": "learn",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-LAB-APPLICATIONS",
      "parent": null
    },
    {
      "id": "members",
      "label": "Member directory",
      "description": "The searchable Members page. Profiles stay reachable from posts and links.",
      "group": "people",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-MEMBERS",
      "parent": null
    },
    {
      "id": "member_location",
      "label": "Member location",
      "description": "Asks every member where they’re based: they pick their city from a worldwide list (country, state or region, and city), or type it if their town isn’t listed. New members answer while setting up; members who haven’t are asked each time they come back. Profiles show only city and state or region, and only if the member shows their location; Admin’s Overview counts members by country, region and city. Turn this off to stop asking.",
      "group": "people",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-MEMBER-LOCATION",
      "parent": "members"
    },
    {
      "id": "events",
      "label": "Events",
      "description": "Workshops, screenings and meetups across the community.",
      "group": "rooms_events",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-EVENTS",
      "parent": null
    },
    {
      "id": "projects",
      "label": "Projects",
      "description": "Project previews and teams. (Challenges have their own switch.)",
      "group": "work",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-PROJECTS",
      "parent": null
    },
    {
      "id": "member_projects",
      "label": "Member projects",
      "description": "Every member can start a project, up to 3 a day each; moderators and the Super Admin have no limit. Turn this off to keep creating projects to the Filmmaker membership and up, for when paid memberships begin. Either way, a reported project is hidden from everyone but its owner and moderators until a moderator looks at it.",
      "group": "work",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-MEMBER-PROJECTS",
      "parent": "projects"
    },
    {
      "id": "talent",
      "label": "Actors & Crew",
      "description": "Listings for actors and crew, with Actors and Crew tabs. Talent tier and up can be listed; Filmmaker and up can search and get in touch.",
      "group": "people",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-TALENT",
      "parent": null
    },
    {
      "id": "discovery",
      "label": "Discover",
      "description": "The Discover page: upcoming events, members near you, open calls and top posts.",
      "group": "everyday",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-DISCOVERY",
      "parent": null
    },
    {
      "id": "polls",
      "label": "Polls and questions",
      "description": "Members can add a poll to a post, or ask a question and pick the best answer.",
      "group": "everyday",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-POLLS",
      "parent": null
    },
    {
      "id": "resources",
      "label": "Resource library",
      "description": "Shared agreements, releases, call sheets and templates.",
      "group": "learn",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-RESOURCES",
      "parent": null
    },
    {
      "id": "messages",
      "label": "Messages",
      "description": "Direct messages between members, kept by each member’s “Who can message me” setting.",
      "group": "everyday",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-MESSAGES",
      "parent": null
    },
    {
      "id": "lounge_chat",
      "label": "Lounge chat",
      "description": "The live Lounge room in the chat dock. Moderators hide messages there like posts.",
      "group": "everyday",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-LOUNGE-CHAT",
      "parent": null
    },
    {
      "id": "casting",
      "label": "Casting calls",
      "description": "Casting calls on their own page and on projects. Filmmaker tier and up post them; Talent tier and up apply.",
      "group": "work",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-CASTING",
      "parent": null
    },
    {
      "id": "jobs",
      "label": "Job board",
      "description": "Paid gigs and crew calls. Every job states its rate; Filmmaker tier and up post them.",
      "group": "work",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-JOBS",
      "parent": null
    },
    {
      "id": "rough_cuts",
      "label": "Rough Cuts",
      "description": "Works in progress shared for feedback by embedded link. Filmmaker tier and up share them.",
      "group": "showcase",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-ROUGH-CUTS",
      "parent": null
    },
    {
      "id": "screening_film_details",
      "label": "Film details in the Screening Room",
      "description": "On the Screening Room’s Submit a film form, and when editing a Screening Room film, members can add optional details: a poster image, a synopsis (up to 4,000 characters), genre and format from dropdowns, year, credits for director, writer and DoP (linked to a member’s profile when they’re in the community, a typed name otherwise), festivals and awards, a trailer link, language and subtitles, and a content advisory. The film page shows them, with the festivals as laurels and the poster beside the title, and the Screening Room can be filtered by genre, format, runtime and year. Off: the form and pages look as before; details already added are kept for when it’s back on. Starts off.",
      "group": "showcase",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-SCREENING-FILM-DETAILS",
      "parent": "screening"
    },
    {
      "id": "rough_cut_events",
      "label": "Rough Cuts events",
      "description": "The Super Admin makes screening events on the Rough Cuts page. Members send one of their Rough Cuts shared with feedback; the Super Admin approves or declines each one, and approved films make the event’s lineup in the order set. Members can withdraw their own film. Nothing is deleted: past events are archived. Off: no events show and none can be sent. Starts off.",
      "group": "showcase",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-ROUGH-CUT-EVENTS",
      "parent": "rough_cuts"
    },
    {
      "id": "screening",
      "label": "Screening room",
      "description": "Finished films by embedded link, listed by a moderator, with feedback, votes and awards.",
      "group": "showcase",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-SCREENING",
      "parent": null
    },
    {
      "id": "live",
      "label": "Live",
      "description": "Live sessions in Rooms: a pasted stream link or a join link, with a chat and questions. The Super Admin, community moderators and a Room’s moderators go live.",
      "group": "rooms_events",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-LIVE",
      "parent": null
    },
    {
      "id": "demo_content",
      "label": "Demo content",
      "description": "Sample people, projects, Rooms, events and casting calls from your mockups, with their pictures, so the site looks lived-in while it grows. Members can message demo people, and an AI replies as them. Turning it off hides every demo item at once; real members and their content are never touched.",
      "group": "staff",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-DEMO-CONTENT",
      "parent": "core_admin"
    },
    {
      "id": "fiscal_sponsorship",
      "label": "Fiscal Sponsorship",
      "description": "Members apply to have the Collective fiscally sponsor a film project; the team reviews each one, and approved projects get a page with a donate button. Starts off: switch it on once the nonprofit status is approved. Donations stay closed until you open them.",
      "group": "work",
      "defaultOn": false,
      "optIn": true,
      "level": "module",
      "code": "M-FISCAL-SPONSORSHIP",
      "parent": null
    },
    {
      "id": "distributor_report_card",
      "label": "Distributor report card",
      "description": "In the Resource Library: members rate the distributors, festivals, sales agents and aggregators they have worked with, next to a distribution guide the team edits. Members only; moderators can hide reviews.",
      "group": "learn",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-DISTRIBUTOR-REPORT-CARD",
      "parent": null
    },
    {
      "id": "challenges",
      "label": "Challenges",
      "description": "Film challenges (weekly, monthly, festival) and the yearly Script to Screen. Each has a kickoff, a production period, a deadline and a screening, which show in Events. Members enter with a film link (or a script PDF); entries show in a gallery after the deadline, and the team picks the winners.",
      "group": "showcase",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-CHALLENGES",
      "parent": null
    },
    {
      "id": "connections",
      "label": "Connections",
      "description": "Members ask to connect with each other; the other person accepts or declines. Connect buttons on member cards and profiles, a Connections page with requests, and a notice for each request and each yes. Only the two people involved see a request.",
      "group": "people",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-CONNECTIONS",
      "parent": null
    },
    {
      "id": "newsletter",
      "label": "Newsletter",
      "description": "A community newsletter by email, through Brevo, to every member unless they turn it off in Settings (never AI accounts or demo people). You write and send it in Admin, Newsletter & push. Starts off: save the Brevo keys in Admin, API keys first. Brevo’s free plan sends 300 a day, so a big send takes a few days.",
      "group": "outreach",
      "defaultOn": false,
      "optIn": true,
      "level": "connector",
      "code": "C-NEWSLETTER",
      "parent": null
    },
    {
      "id": "newsletter_signup",
      "label": "Newsletter sign-up for visitors",
      "description": "An email box in the site footer and on a newsletter page, so people who aren’t members can get the newsletter too. They confirm by email first, and every email has a one-click unsubscribe link. Opens only while the Newsletter is on, its Brevo keys are saved, and Cloudflare Turnstile (the “I’m human” check) is on, so bots can’t sign up strangers. Turning this off hides the box; people who already signed up keep getting it.",
      "group": "outreach",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-NEWSLETTER-SIGNUP",
      "parent": "newsletter"
    },
    {
      "id": "push_notifications",
      "label": "Push notifications",
      "description": "Phone and browser notifications through OneSignal, for members who turn them on in Settings: replies, mentions, messages and requests, following each member’s notification choices. Starts off: save the OneSignal keys in Admin, API keys first.",
      "group": "you",
      "defaultOn": false,
      "optIn": true,
      "level": "connector",
      "code": "C-PUSH-NOTIFICATIONS",
      "parent": null
    },
    {
      "id": "languages",
      "label": "Languages",
      "description": "The site in English, Spanish, French and Portuguese: members pick their language in Settings, the footer or when they join, and the site’s own words, emails and notifications follow it. Also translates what members write into each reader’s language, with “See original” on every translation (free Cloudflare Workers AI allowance; the original shows with a Translate button when it runs out). Choose the languages and the translation switch just below this switch. Off: English only.",
      "group": "you",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-LANGUAGES",
      "parent": null
    },
    {
      "id": "member_perks",
      "label": "Member perks",
      "description": "Discounts from local businesses and gear houses, members-only screenings and other perks the team lists, each with a code or link. Members only.",
      "group": "you",
      "defaultOn": true,
      "optIn": false,
      "level": "module",
      "code": "M-MEMBER-PERKS",
      "parent": null
    },
    {
      "id": "member_score",
      "label": "SparkScore activity score",
      "description": "A private activity score for each member, on their own profile and home page, with a breakdown and tips to raise it. Only the member sees their own: no one else, no rankings. Demo people and AI accounts never count. Starts off.",
      "group": "people",
      "defaultOn": false,
      "optIn": true,
      "level": "module",
      "code": "M-MEMBER-SCORE",
      "parent": null
    },
    {
      "id": "badges",
      "label": "Badges",
      "description": "Badges members earn for things they do: a first post, ten comments on others’ work, a first project, joining a crew, a first Challenge entry, a first event and more. Each badge is private to its member until they pin it to their profile. Demo people and AI accounts never earn them. Starts off.",
      "group": "people",
      "defaultOn": false,
      "optIn": true,
      "level": "module",
      "code": "M-BADGES",
      "parent": null
    },
    {
      "id": "luminary_badge",
      "label": "Luminary badge",
      "description": "The top badge, Luminary: a gold festival laurel around a star, earned the first time a member’s SparkScore reaches 100 and kept even if the score dips later. It shows in Your badges (in grey, with how to earn it, until then) and on a member’s profile once they pin it; tapping it opens a pop-up saying what it means and when it was earned. Needs Badges and the SparkScore on too. Starts off: while it’s off, nobody earns it.",
      "group": "people",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-LUMINARY-BADGE",
      "parent": "badges"
    },
    {
      "id": "role_colors",
      "label": "Role colors",
      "description": "A solid color and short code for each group of filmmaking roles (Directors blue, Producers green, Actors yellow and so on), edited in Admin, Role colors. While it’s on, every member’s avatar gets an outline in their primary role’s color, gray for members with no role. Starts off.",
      "group": "people",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-ROLE-COLORS",
      "parent": "members"
    },
    {
      "id": "event_networking",
      "label": "Event Networking",
      "description": "Backstage passes for in-person events: Admin, Event Networking prints them in batches (4 × 3, 3 × 4 or 4 × 6 inches) from member profiles or a spreadsheet, with each person’s solid role color, code and necklace color, and a QR code to their profile. Also prints a glow-necklace test card. Starts off.",
      "group": "rooms_events",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-EVENT-NETWORKING",
      "parent": "events"
    },
    {
      "id": "engagement_tracker",
      "label": "Engagement Tracker",
      "description": "Check-in at in-person events. Each in-person event gets a QR code its hosts show or print (Check-in code, on the event page) and can swap for a new one. Members scan it with the IFC member card app, or with their phone camera into the site, and are checked in once, with the time and, if they allow it, roughly where they were. The card app also tells the site when a member shares their contact card, and with whom. Members see their own check-ins, shares and who they met in Settings, and can stop their location being kept. Hosts see who checked in to their events; Admin, Engagement shows everything by event, member and month (Super Admin only). Needs the Cloudflare data service. Starts off.",
      "group": "rooms_events",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-ENGAGEMENT-TRACKER",
      "parent": "events"
    },
    {
      "id": "front_site",
      "label": "Front site panel",
      "description": "Admin, Front site: a switch for each section of the public front site (www.theindiefilmcollective.org), from Our purpose to Join. Turning this off only hides the panel; the front site keeps the last saved choices. Starts on.",
      "group": "staff",
      "defaultOn": true,
      "optIn": false,
      "level": "app",
      "code": "A-FRONT-SITE",
      "parent": null
    },
    {
      "id": "legal_policies",
      "label": "Legal policies",
      "description": "The Terms of Service, Privacy Policy and Account Deactivation & Deletion pages, open to everyone without signing in, with links in the footer. New members tick a box to accept the Terms (and see the Privacy Policy) when they join or apply to Indie Film Lab, and each acceptance is kept with its date and policy version. Starts off: while it’s off only you see the pages, so you can read them over, and nobody is asked to accept anything.",
      "group": "signin",
      "defaultOn": false,
      "optIn": true,
      "level": "module",
      "code": "M-LEGAL-POLICIES",
      "parent": null
    },
    {
      "id": "member_accent",
      "label": "Member accent colors",
      "description": "Members pick their own accent color in Settings, Appearance, from eight colors that are each checked for readability in dark and light: Marquee Gold, Golden Hour, Neon Pink, Violet, Blue Hour, Day for Night, Emerald and Silver Screen. It changes only their own view (buttons, links, highlights and the selected menu item). Your logo, badges, passes and role colors stay gold. Off: everyone sees gold and the picker is hidden; saved picks come back when it is switched on. Starts off.",
      "group": "you",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-MEMBER-ACCENT",
      "parent": "core_profiles"
    },
    {
      "id": "comment_reactions",
      "label": "Reactions on comments",
      "description": "Applause, Insightful and Love under each comment, the same three reactions posts have, with the heart in red. Members react as themselves and a second press takes it back. Needs the Cloudflare data service (not on the old Supabase backend). Starts off.",
      "group": "everyday",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-COMMENT-REACTIONS",
      "parent": "core_feed"
    },
    {
      "id": "lab_page_look",
      "label": "Indie Film Lab page: new look",
      "description": "The cinematic Indie Film Lab page from your mockup: a big photo banner, picture cards for the previews, photo-backed member quotes and a locked discussions band, always dark. Same apply flow, invite links and members-only discussions. Off: the current layout. Starts off; you can try it first at /lab?look=new.",
      "group": "learn",
      "defaultOn": false,
      "optIn": true,
      "level": "lab",
      "code": "L-LAB-PAGE-LOOK",
      "parent": null
    },
    {
      "id": "admin_in_profile_menu",
      "label": "Super Admin panel in the profile menu",
      "description": "Moves the link to this Admin panel out of the main menu and into the menu under your photo at the top right, where only Super Admins see it. Nobody else’s menu changes, and who can open Admin stays the same. Off: Admin stays in the main menu. Starts off.",
      "group": "staff",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-ADMIN-IN-PROFILE-MENU",
      "parent": "core_admin"
    },
    {
      "id": "short_referral_links",
      "label": "Short referral links",
      "description": "Each member’s referral link becomes short and readable: theindiefilmcollective.org/r/ and their handle (or 6 letters and digits when that handle is already a link). Settings › Membership shows the whole link with a Copy button, and members get an Invite friends button on their own profile. Older long links keep working, and a short link keeps working if this is turned off later. Who gets a link is set in Admin › Billing (Ambassadors only, or everyone). Before turning this on, the main site must forward /r/ links here. Starts off.",
      "group": "outreach",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-SHORT-REFERRAL-LINKS",
      "parent": "onboarding"
    },
    {
      "id": "view_as",
      "label": "View as a member level",
      "description": "Adds “View as” to the menu under your photo, for Super Admins only: pick Community Member, Emerging Storyteller, Talent, Filmmaker or Studio and the site shows itself exactly as a member of that level sees it, with no admin links or buttons. A gold bar at the top of every page says which level you’re viewing as, with an Exit button. It’s look-only: every change is refused until you exit. It lasts across pages and reloads until you exit or sign out. Starts off.",
      "group": "staff",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-VIEW-AS",
      "parent": "core_admin"
    },
    {
      "id": "film_icons",
      "label": "Film-style icons",
      "description": "Illustrated film icons in logo gold: a slate, stopwatch, film reel and signed contract on the Indie Film Lab cards, a velvet rope on the members-only discussions band, and pictures on the Discover page’s Browse by Category tiles (masks, director’s chair, camera, Rooms stage door, film strip, ticket, megaphone, call sheet). Rooms also gets the stage-door icon in the menu. Off: the current line icons.",
      "group": "learn",
      "defaultOn": false,
      "optIn": true,
      "level": "lab",
      "code": "L-FILM-ICONS",
      "parent": null
    },
    {
      "id": "cinematic_event_page",
      "label": "Cinematic event page",
      "description": "An event’s own page gets a tall banner with the title, date and place over the picture, fading into the page; the About shows as text, with a small Edit button in its corner for the host; a big gold “I’m going” button with a countdown (“in 10 days”, “Tomorrow”); a row of the people going with their roles (DoP, AD); a card for where it is, with directions; and a card for the host. Off: the event page looks as before. Starts off.",
      "group": "rooms_events",
      "defaultOn": false,
      "optIn": true,
      "level": "lab",
      "code": "L-CINEMATIC-EVENT-PAGE",
      "parent": "events"
    },
    {
      "id": "event_cards",
      "label": "Event cards and date box with year",
      "description": "Every event in Discover shows as a picture card (a stand-in picture when it has none), and the red date box shows the year in a slim strip along the bottom wherever an event appears: Discover, Events, Home, Rooms, search and the Lounge. Off: Discover keeps its event lines and the date box shows the month and day only. Starts off.",
      "group": "rooms_events",
      "defaultOn": false,
      "optIn": true,
      "level": "lab",
      "code": "L-EVENT-CARDS",
      "parent": "events"
    },
    {
      "id": "logo_hover",
      "label": "Logo hover animation",
      "description": "When a mouse moves over the logo at the top of the menu, the clapper’s top arm opens and snaps shut with a quick gold glow, the same clap as on the front site. A soft gold glow sits behind the logo. Phones, tablets and anyone who has asked their device for less motion see the logo still. The logo itself is not changed. Off: the current still logo. Starts off.",
      "group": "learn",
      "defaultOn": false,
      "optIn": true,
      "level": "lab",
      "code": "L-LOGO-HOVER",
      "parent": null
    },
    {
      "id": "events_one_line_filters",
      "label": "Events filters on one line",
      "description": "The Events page’s type filters (All, Workshops, The Lab and the rest) sit in one row across the page above the calendar, and swipe sideways on phones. Off: the current wrapping row beside the calendar.",
      "group": "rooms_events",
      "defaultOn": false,
      "optIn": true,
      "level": "lab",
      "code": "L-EVENTS-ONE-LINE-FILTERS",
      "parent": "events"
    },
    {
      "id": "signin_passkeys",
      "label": "Passkeys",
      "description": "Members add a passkey in Settings, Sign-in (Face ID, a fingerprint or the device lock), then sign in with one tap, no code needed. Several devices each, named and removable. The emailed code always stays as the way back in. Starts off.",
      "group": "signin",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-SIGNIN-PASSKEYS",
      "parent": "core_signin"
    },
    {
      "id": "signin_apple",
      "label": "Sign in with Apple",
      "description": "A “Continue with Apple” button beside Google and Facebook on Sign in and Join, and in Settings. Apple may hide the member’s email behind a relay address; those accounts are never joined to another account by email. Starts off: switch it on once the Apple settings are saved in Cloudflare.",
      "group": "signin",
      "defaultOn": false,
      "optIn": true,
      "level": "connector",
      "code": "C-SIGNIN-APPLE",
      "parent": "core_signin"
    },
    {
      "id": "signin_linking",
      "label": "Connect sign-in methods",
      "description": "Members connect Google, Facebook or Apple to their own account from Settings, Sign-in methods, even when that account uses a different email, and disconnect one (never the last way in). A provider account that already belongs to another member is never moved. On by default. Off: the Connect buttons are hidden and the data service refuses new connections; methods already connected keep working and can still be disconnected.",
      "group": "signin",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-SIGNIN-LINKING",
      "parent": "core_signin"
    },
    {
      "id": "facebook_email_fallback",
      "label": "Facebook email fallback",
      "description": "Facebook sometimes signs a person in but keeps their email back. With this on, the site asks them to type their email and confirm it with the usual 6-digit code; only then is their Facebook login linked (to the account with that email, or a new one). Nobody is stuck, and an email is never guessed. Off: they are told Facebook didn’t share an email and can use an emailed code instead. Starts off.",
      "group": "signin",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-FACEBOOK-EMAIL-FALLBACK",
      "parent": "core_signin"
    },
    {
      "id": "online_dots",
      "label": "Online dot on every photo",
      "description": "A small green dot on a member’s photo while they’re online, everywhere their photo shows: search, posts, comments, member lists, messages and the top bar, not only their profile. Members who turn off “Show when I’m online” in Settings never get the dot. Starts off.",
      "group": "people",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-ONLINE-DOTS",
      "parent": "members"
    },
    {
      "id": "member_card_links",
      "label": "Role and city links on member cards",
      "description": "On the Members page and member cards in search, a member’s primary role and their city become links: the role shows everyone with that role, the city everyone from there. A short title like DoP still links to the full role. Off: plain text. Starts off.",
      "group": "people",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-MEMBER-CARD-LINKS",
      "parent": "members"
    },
    {
      "id": "saved_everything",
      "label": "Everything saved on Saved",
      "description": "Saved (in the menu) also lists the projects, casting calls and jobs a member saved, each in its own group with a count, beside saved members and posts. Each group shows only while its page is switched on. Off: Saved shows members and posts only. Starts off.",
      "group": "you",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-SAVED-EVERYTHING",
      "parent": "core_profiles"
    },
    {
      "id": "listing_archive",
      "label": "Archive closed listings",
      "description": "Every day, casting calls and jobs that closed or were filled 90 days ago or more, or whose apply-by date passed 90 days ago or more, are archived: they leave browsing, but their poster, the team and anyone who saved them still see them, marked Archived. Nothing is deleted on its own. The poster or the Super Admin can delete a casting call or job, after a confirm step; that also takes it out of everyone’s Saved and removes its applications. Off: nothing is archived and there is no Delete button. Starts off.",
      "group": "work",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-LISTING-ARCHIVE",
      "parent": "jobs"
    },
    {
      "id": "project_details",
      "label": "Project details and media",
      "description": "Create a Project and Edit project also take an image (on project cards), a banner (across the top of the project’s page), a YouTube or Vimeo link (played on the page), a logline and synopsis, a timeline (shoot month and dates), pay type (paid, deferred or sweat equity, which links the Sweat Equity Agreement), a lookbook or pitch deck PDF, a budget range (micro, low or mid), the production company, a crowdfunding or website link and target festivals. All optional. Projects gets Pay type and Shoot month filters. On the live site the project list is read from the database while this is on. Off: the form and pages stay as before; details already added are kept for when it’s back on. Starts off.",
      "group": "work",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-PROJECT-DETAILS",
      "parent": "projects"
    },
    {
      "id": "job_images",
      "label": "Images on jobs",
      "description": "Job posts can have up to 5 images (PNG, JPG or WebP, 5 MB each). The poster adds, reorders and removes them in the job form. The first image shows on the job’s card on the Job board, and the job’s page shows them all. Off: no image controls and no images shown; images already added are kept for when it’s back on. Starts on.",
      "group": "work",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-JOB-IMAGES",
      "parent": "jobs"
    },
    {
      "id": "search_member_cards",
      "label": "Member cards in search",
      "description": "Search shows the members it finds as the same cards as the Members page: a big photo, the Online sign, their name, role and city, their skills and a Connect button. Off: one short line per member. Starts off.",
      "group": "people",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-SEARCH-MEMBER-CARDS",
      "parent": "members"
    },
    {
      "id": "message_member_search",
      "label": "New message: find members",
      "description": "A New message button in the chat window’s Messages tab, shown even before a member has any conversations. Its To box finds every member as you type a name or @handle. People who don’t take messages from you, under the same rules as the Message button on a profile, still show, marked, with no way to write to them. Starts off.",
      "group": "everyday",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-MESSAGE-MEMBER-SEARCH",
      "parent": "messages"
    },
    {
      "id": "delete_notifications_messages",
      "label": "Delete notifications and messages",
      "description": "Members can delete a notification, or clear them all, and delete one message or a whole conversation. Deleting messages is for themselves only: the other person keeps their copy, and a new message brings a deleted conversation back. A confirm step comes first. Starts off.",
      "group": "everyday",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-DELETE-NOTIFICATIONS-MESSAGES",
      "parent": "messages"
    },
    {
      "id": "docked_desktop_chat",
      "label": "Docked chat on desktop",
      "description": "On computers, recent conversations sit as a column of photo bubbles on the right edge, with unread counts, a +N for the rest, the chat window button and New message. A click opens a small chat window docked along the bottom; up to three stay open side by side, each can be minimised back to its bubble or closed, and they stay put as members move around the site. Each window shows date dividers, link previews, emoji and a heart button beside the Aa box. Phones keep the tabbed chat window. Starts off.",
      "group": "everyday",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-DOCKED-DESKTOP-CHAT",
      "parent": "messages"
    },
    {
      "id": "chat_photos",
      "label": "Send photos in messages",
      "description": "A photo button in docked desktop chat windows. Members send pictures (images only, up to 10 MB), stored privately so only the two people in the conversation can see them. Needs Docked chat on desktop and the chat photos database update. Starts off.",
      "group": "everyday",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-CHAT-PHOTOS",
      "parent": "messages"
    },
    {
      "id": "message_reactions",
      "label": "Reactions on messages",
      "description": "Members react to a message in docked desktop chat with one of six emoji (heart, thumbs up, laugh, wow, sad, fire). Counts show under the message; tap your own reaction again to take it back. Needs Docked chat on desktop and the chat photos database update. Starts off.",
      "group": "everyday",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-MESSAGE-REACTIONS",
      "parent": "messages"
    },
    {
      "id": "read_receipts",
      "label": "Read receipts",
      "description": "In docked desktop chat, the other member's small photo appears under your last message once they've read it, like Facebook's seen dot. Uses the read time conversations already keep; not shown for the AI guide. Needs Docked chat on desktop. Starts off.",
      "group": "everyday",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-READ-RECEIPTS",
      "parent": "messages"
    },
    {
      "id": "staff_message_anyone",
      "label": "Staff can message anyone",
      "description": "Super Admins and Moderators can message any member, even when that member’s “Who can message me” setting would stop other members. Blocks still stop them. Starts off.",
      "group": "staff",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-STAFF-MESSAGE-ANYONE",
      "parent": "messages"
    },
    {
      "id": "messenger_notifications_help",
      "label": "Notifications and Help in the chat window",
      "description": "Two more tabs in the chat window, beside Lounge, Messages and Support: Notifications (the same list and unread count as the bell, with Mark all as read; a tap opens the item) and Help (the questions and answers from the Help & Support page, a button into the Support chat, and a link to the full page for Report a bug). The tabs show icons. On phones the window keeps four tabs and Help sits at the top of Support, above Contact the team. Starts off.",
      "group": "everyday",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-MESSENGER-NOTIFICATIONS-HELP",
      "parent": "messages"
    },
    {
      "id": "bug_screenshots",
      "label": "Screenshots on Report a Bug",
      "description": "Report a Bug lets members add up to 3 screenshots (PNG, JPG, WebP or GIF, up to 5 MB each), with a preview and a remove button before sending. Only the member who sent the report and the support team (moderators and the Super Admin) can see them; the team sees them with the report in Support, under Bug reports. Off: no screenshots. Starts off.",
      "group": "you",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-BUG-SCREENSHOTS",
      "parent": "report_bug"
    },
    {
      "id": "member_card",
      "label": "Member card",
      "description": "Adds “Member card” to the menu under each member’s photo at the top right, on computers and phones. It opens their own card in the IFC member card app, in a new tab, at the card app’s address followed by their handle. Until that address is set on the site (once you pick the card app’s domain), the item shows as Soon and does nothing. Nothing else changes and nothing is shared. Starts off.",
      "group": "you",
      "defaultOn": false,
      "optIn": true,
      "level": "module",
      "code": "M-MEMBER-CARD",
      "parent": null
    },
    {
      "id": "report_bug",
      "label": "Report a Bug",
      "description": "A “Report a Bug” item in the menu, below Help & Support, on computers and phones. Signed-in members say what went wrong and, if they like, what they expected; the page they were on, their browser and device and the site version are added for them. Reports land in the Support inbox and Admin, Support, under Bug reports, and the team gets the usual email. Starts off; you see it while it’s off, to try it.",
      "group": "you",
      "defaultOn": false,
      "optIn": true,
      "level": "module",
      "code": "M-REPORT-BUG",
      "parent": null
    },
    {
      "id": "grouped_menu",
      "label": "Grouped menu",
      "description": "Sorts these switches into groups, each with a switch for the whole group, and gives the side menu matching headings that open and close: seven on computers (People, Meetups, Gigs, Showcase, Level-Up, You, Staff) and five on phones (Community, Make & Gigs, Level-Up, You, Staff). Turning a group off hides its pages and features in the app and keeps every switch inside as it was. Off: one list here and the menu as it is. Starts off.",
      "group": "menu",
      "defaultOn": false,
      "optIn": true,
      "level": "lab",
      "code": "L-GROUPED-MENU",
      "parent": null
    },
    {
      "id": "group_everyday",
      "label": "Group: Everyday",
      "description": "The whole Everyday group: Discover, Messages, the chat window extras, Lounge chat and polls. Off hides them in the app; each keeps its own setting.",
      "group": "group_switches",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-GROUP-EVERYDAY",
      "parent": "grouped_menu"
    },
    {
      "id": "group_people",
      "label": "Group: People",
      "description": "The whole People group: the member directory and its extras, Actors & Crew, indie crews, Connections, role colors, badges and the score. Off hides them in the app; each keeps its own setting.",
      "group": "group_switches",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-GROUP-PEOPLE",
      "parent": "grouped_menu"
    },
    {
      "id": "group_rooms_events",
      "label": "Group: Meetups",
      "description": "The whole Meetups group: Events, Event Networking, Live and Realtime video. Off hides them in the app; each keeps its own setting.",
      "group": "group_switches",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-GROUP-ROOMS-EVENTS",
      "parent": "grouped_menu"
    },
    {
      "id": "group_work",
      "label": "Group: Gigs",
      "description": "The whole Gigs group: Projects, member projects, casting calls, the Job board and Fiscal Sponsorship. Off hides them in the app; each keeps its own setting.",
      "group": "group_switches",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-GROUP-WORK",
      "parent": "grouped_menu"
    },
    {
      "id": "group_showcase",
      "label": "Group: Showcase",
      "description": "The whole Showcase group: the Screening room, Rough Cuts and Challenges. Off hides them in the app; each keeps its own setting.",
      "group": "group_switches",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-GROUP-SHOWCASE",
      "parent": "grouped_menu"
    },
    {
      "id": "group_learn",
      "label": "Group: Level-Up",
      "description": "The whole Level-Up group: Lab applications, the Lab page look, the Resource library and the Distributor report card. Off hides them in the app; each keeps its own setting.",
      "group": "group_switches",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-GROUP-LEARN",
      "parent": "grouped_menu"
    },
    {
      "id": "group_you",
      "label": "Group: You",
      "description": "The whole You group: everything on Saved, Member perks, Report a Bug, push notifications and Languages. Off hides them in the app; each keeps its own setting.",
      "group": "group_switches",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-GROUP-YOU",
      "parent": "grouped_menu"
    },
    {
      "id": "group_staff",
      "label": "Group: Staff & site",
      "description": "The whole Staff & site group: the Admin link in the profile menu, View as, the Front site panel and Demo content. Off hides them in the app; each keeps its own setting.",
      "group": "group_switches",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-GROUP-STAFF",
      "parent": "grouped_menu"
    },
    {
      "id": "group_signin",
      "label": "Group: Sign-in & safety",
      "description": "The whole Sign-in & safety group: Passkeys, Sign in with Apple, the Facebook email fallback, Turnstile and Legal policies. Off hides them in the app; each keeps its own setting.",
      "group": "group_switches",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-GROUP-SIGNIN",
      "parent": "grouped_menu"
    },
    {
      "id": "group_outreach",
      "label": "Group: Outreach & analytics",
      "description": "The whole Outreach & analytics group: the Newsletter and its sign-up, Onboarding sign-ups, PostHog and Web Analytics. Off hides them in the app; each keeps its own setting.",
      "group": "group_switches",
      "defaultOn": true,
      "optIn": false,
      "level": "feature",
      "code": "F-GROUP-OUTREACH",
      "parent": "grouped_menu"
    },
    {
      "id": "admin_overview_look",
      "label": "Admin Overview: new look",
      "description": "The Overview tab of this page with graphs and gauges: what needs you at the top, member counts with trend lines, members over the last 12 months, sign-ups from invite to joined, finished profiles, where members are, what they do, Lab applications by status and recent activity. Follows the light or dark look. Off: the current Overview. Starts off; you can try it first at /admin?look=new.",
      "group": "staff",
      "defaultOn": false,
      "optIn": true,
      "level": "lab",
      "code": "L-ADMIN-OVERVIEW-LOOK",
      "parent": null
    },
    {
      "id": "chapters",
      "label": "Chapters",
      "description": "Local chapters of the Collective, each with its own site (nyc.theindiefilmcollective.org and the rest): New York City, New Jersey, Chicago, Philadelphia, Orlando, Las Vegas, London, Paris, Bangkok and Brazil. Each chapter starts closed; you open it, pick its pages and its Coordinators in Admin, Chapters. Starts off: only you see chapters until you switch this on.",
      "group": "rooms_events",
      "defaultOn": false,
      "optIn": true,
      "level": "module",
      "code": "M-CHAPTERS",
      "parent": null
    },
    {
      "id": "independent_crews",
      "label": "Indie crews",
      "description": "Standing teams of members who make projects and film challenges together. Members are listed by the role they take on in the crew; the Producer leads, a Co-lead has the same powers and a Guest joins for one project or challenge. Any member can ask to start a crew; it shows only once you approve it in Admin, Crews, which makes its private group. Each crew lists its members’ gear, its locations, resources and props, and a shared calendar. A crew types where it’s based, or works remotely; it has no chapter. Discover shows crews near a member (by the city on their profile, never device location) and crews looking for people like them. Off: only you see crews; nothing is deleted. Starts off.",
      "group": "people",
      "defaultOn": false,
      "optIn": true,
      "level": "module",
      "code": "M-INDEPENDENT-CREWS",
      "parent": null
    },
    {
      "id": "ai_failover",
      "label": "Free AI switcher",
      "description": "The AI guides and the support helper ask the free AIs in the order set in Admin, AI guide (Google Gemini, Groq, Cloudflare Workers AI, OpenRouter’s free models), and move to the next when one is used up for the day. A used-up AI comes back when its free use resets. A paid AI answers only if you allow it there. Off: only the AI provider card’s provider answers, as before. Needs the Cloudflare data service. Starts off.",
      "group": "staff",
      "defaultOn": false,
      "optIn": true,
      "level": "connector",
      "code": "C-AI-FAILOVER",
      "parent": "core_guides"
    },
    {
      "id": "guide_skills",
      "label": "Guide skills",
      "description": "Each AI guide can have up to 12 skills, set in Admin, AI guide (like “Finding crew” or “Festival tips”). They go with every answer the guide writes, whichever AI answers, so it leans on them. Off: the skills stay saved but aren’t sent. Needs the Cloudflare data service. Starts off.",
      "group": "staff",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-GUIDE-SKILLS",
      "parent": "core_guides"
    },
    {
      "id": "guide_memory",
      "label": "Guide memory",
      "description": "An AI guide keeps up to 8 short notes about each member from that member’s own chats with it (their project, what they’re looking for), and reads them at the start of the next chat, whichever AI answers. Never health, money, family or anything private. Members see the notes on their chat with the guide and can clear them any time; they go with the chats and with the account. Off: no notes are kept or sent, and members can still see and clear old ones. Needs the Cloudflare data service. Starts off.",
      "group": "staff",
      "defaultOn": false,
      "optIn": true,
      "level": "feature",
      "code": "F-GUIDE-MEMORY",
      "parent": "core_guides"
    },
    {
      "id": "guest_preview",
      "label": "Guest preview",
      "description": "Lets visitors who aren't signed in look around a chapter's site, for each chapter you allow in Admin, Chapters. They can't post, comment, react, message or join a Space, and every join button takes them to the public site's sign-up. Starts off.",
      "group": "rooms_events",
      "defaultOn": false,
      "optIn": true,
      "level": "lab",
      "code": "L-GUEST-PREVIEW",
      "parent": null
    },
    {
      "id": "onboarding",
      "label": "Onboarding sign-ups",
      "description": "The sign-up card on the public front site saves each answer here, in Admin, Members, Onboarding, with an invite link and an Invite button for each person. While it’s off the card is refused and nothing is stored. Starts off.",
      "group": "outreach",
      "defaultOn": false,
      "optIn": true,
      "level": "module",
      "code": "M-ONBOARDING",
      "parent": null
    },
    {
      "id": "turnstile",
      "label": "Cloudflare Turnstile",
      "description": "A quiet “I’m human” check on sign-up, sign-in, password reset, new posts and comments, against spam accounts and spam posts. Most people never see a puzzle. Messages, Lounge chat, applications and event submissions don’t ask. After one check a member can post for 30 minutes; the team doesn’t need it. Needs its keys in Admin, API keys; for sign-in, also switch on CAPTCHA protection in Supabase after this.",
      "group": "signin",
      "defaultOn": false,
      "optIn": true,
      "level": "connector",
      "code": "C-TURNSTILE",
      "parent": "core_signin"
    },
    {
      "id": "posthog",
      "label": "PostHog analytics",
      "description": "Which pages members use and where they drop off, and errors as they happen, in PostHog. No session recordings; typing and page text are never sent; members are counted by an id only, and browsers asking not to be tracked aren’t. Needs its project token in Admin, API keys.",
      "group": "outreach",
      "defaultOn": false,
      "optIn": true,
      "level": "connector",
      "code": "C-POSTHOG",
      "parent": null
    },
    {
      "id": "web_analytics",
      "label": "Cloudflare Web Analytics",
      "description": "Simple visitor counts and top pages in Cloudflare, with no cookies and no banner. Lighter than PostHog: you can run either or both. Needs its site token in Admin, API keys.",
      "group": "outreach",
      "defaultOn": false,
      "optIn": true,
      "level": "connector",
      "code": "C-WEB-ANALYTICS",
      "parent": null
    },
    {
      "id": "realtime_video",
      "label": "Cloudflare Realtime video",
      "description": "Video for workshops and Lounge calls (Meetings) on Cloudflare Realtime instead of Zoom: pick it as the Meetings provider in Admin, Live. Free for the first 1,000 GB a month, then $0.05 per GB; the monthly cap in Admin, Live stops calls first. Needs its keys in Admin, API keys.",
      "group": "rooms_events",
      "defaultOn": false,
      "optIn": true,
      "level": "connector",
      "code": "C-REALTIME-VIDEO",
      "parent": "live"
    }
  ]
});
