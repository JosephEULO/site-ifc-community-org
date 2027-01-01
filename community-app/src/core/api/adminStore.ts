/**
 * DEMO ADMIN STORE: the super-admin's settings and the audit log of every change, saved to
 * localStorage only. Switching a module off hides it; it never deletes the module's data.
 * In Phase 2 these become the feature_flags, space settings and audit_logs tables.
 */
import { applyRoleCategoriesV2, applyRoleOverrides, type ProfessionalRole, type RoleOverrides } from '../taxonomy';
import { MEMBER_SCORE_NAME } from '../memberScore/types';
import { trashedStore } from './trashedStore';
import { BACKEND } from './backend';
import { spaces as seedSpaces } from './seed';
import { DEMO_SPACES } from '../demo/content';
import type { HeroSlider, MockStill, Space, SpaceVisibility } from '../types';
import { defaultAccess, type AccessModuleId, type AccessRule } from '../membership/moduleAccess';
import { levelEditsFrom, type LevelEdit, type LevelEdits, type LevelWordId } from '../membership/levelWords';
import { wordsChanged } from '../i18n';
import { GROUP_OF_MODULE, groupSwitchId } from '../modules/groups';
import { gateOf } from '../modules/hierarchy';
import { KIT_IN_BUILD, type KitModuleId } from '../modules/kit';

/** Community-wide switches. Home, Spaces, the Lab preview and Admin itself are always on. */
const SITE_MODULES = [
  { id: 'lab_applications', label: 'Lab applications', description: 'New applications to Indie Film Lab. Turning this off pauses new applications; pending ones stay in your queue.' },
  { id: 'members', label: 'Member directory', description: 'The searchable Members page. Profiles stay reachable from posts and links.' },
  { id: 'member_location', label: 'Member location', description: 'Asks every member where they’re based: they pick their city from a worldwide list (country, state or region, and city), or type it if their town isn’t listed. New members answer while setting up; members who haven’t are asked each time they come back. Profiles show only city and state or region, and only if the member shows their location; Admin’s Overview counts members by country, region and city. Turn this off to stop asking.' },
  { id: 'events', label: 'Events', description: 'Workshops, screenings and meetups across the community.' },
  { id: 'projects', label: 'Projects', description: 'Project previews and teams. (Challenges have their own switch.)' },
  { id: 'member_projects', label: 'Member projects', description: 'Every member can start a project, up to 3 a day each; moderators and the Super Admin have no limit. Turn this off to keep creating projects to Collective+ Creator and up, for when paid memberships begin. Either way, a reported project is hidden from everyone but its owner and moderators until a moderator looks at it.' },
  { id: 'talent', label: 'Actors & Crew', description: 'Listings for actors and crew, with Actors and Crew tabs. Collective+ Talent and up can be listed; Collective+ Creator and up can search and get in touch.' },
  { id: 'near_me', label: 'Near Me', description: 'A Near Me option in the menu and on Discover. It opens one page of the people, projects, events, gigs (Job Board) and opportunities (casting calls) near the member: their city first, then the rest of their US state. Places come from what members put on their profile and chose to show, and from what was typed on each listing; a project counts as near when the person leading it is. It also shows their local chapter, indie crews, screenings, new members and people open to work, and what the Collective does online. Never uses a device’s location. Each part follows its own switch. Starts off.' },
  { id: 'discovery', label: 'Discover', description: 'The Discover page: upcoming events, members near you, open calls and top posts.' },
  { id: 'polls', label: 'Polls and questions', description: 'Members can add a poll to a post, or ask a question and pick the best answer.' },
  { id: 'resources', label: 'Resource library', description: 'Shared agreements, releases, call sheets and templates.' },
  { id: 'messages', label: 'Messages', description: 'Direct messages between members, kept by each member’s “Who can message me” setting.' },
  { id: 'lounge_chat', label: 'Lounge chat', description: 'The live Lounge room in the chat dock. Moderators hide messages there like posts.' },
  { id: 'casting', label: 'Casting calls', description: 'Casting calls on their own page and on projects. Collective+ Creator and up post them; Collective+ Talent and up apply.' },
  { id: 'jobs', label: 'Job board', description: 'Paid gigs and crew calls. Every job states its rate; Collective+ Creator and up post them.' },
  { id: 'rough_cuts', label: 'Rough Cuts', description: 'Works in progress shared for feedback by embedded link. Collective+ Creator and up share them.' },
  // Film details on Submit a film (Joey, 2026-11-28: "add a optional Synopsis, poster image, and Genre Dropdown", "Add all of them"). Starts off.
  { id: 'screening_film_details', label: 'Film details in the Screening Room', description: 'On the Screening Room’s Submit a film form, and when editing a Screening Room film, members can add optional details: a poster image, a synopsis (up to 4,000 characters), genre and format from dropdowns, year, credits for director, writer and DoP (linked to a member’s profile when they’re in the community, a typed name otherwise), festivals and awards, a trailer link, language and subtitles, and a content advisory. The film page shows them, with the festivals as laurels and the poster beside the title, and the Screening Room can be filtered by genre, format, runtime and year. Off: the form and pages look as before; details already added are kept for when it’s back on. Starts off.' },
  { id: 'rough_cut_events', label: 'Rough Cuts events', description: 'The Super Admin makes screening events on the Rough Cuts page. Members send one of their Rough Cuts shared with feedback; the Super Admin approves or declines each one, and approved films make the event’s lineup in the order set. Members can withdraw their own film. Nothing is deleted: past events are archived. Off: no events show and none can be sent. Starts off.' },
  { id: 'screening', label: 'Screening room', description: 'Finished films by embedded link, listed by a moderator, with feedback, votes and awards.' },
  { id: 'live', label: 'Live', description: 'Live sessions in Rooms: a pasted stream link or a join link, with a chat and questions. The Super Admin, community moderators and a Room’s moderators go live.' },
  { id: 'demo_content', label: 'Demo content', description: 'Sample people, projects, Rooms, events and casting calls from your mockups, with their pictures, so the site looks lived-in while it grows. Members can message demo people, and an AI replies as them. Turning it off hides every demo item at once; real members and their content are never touched.' },
  { id: 'fiscal_sponsorship', label: 'Fiscal Sponsorship', description: 'Members apply to have the Collective fiscally sponsor a film project; the team reviews each one, and approved projects get a page with a donate button. Starts off: switch it on once the nonprofit status is approved. Donations stay closed until you open them.' },
  { id: 'distributor_report_card', label: 'Distributor report card', description: 'In the Resource Library: members rate the distributors, festivals, sales agents and aggregators they have worked with, next to a distribution guide the team edits. Members only; moderators can hide reviews.' },
  { id: 'challenges', label: 'Challenges', description: 'Film challenges (weekly, monthly, festival) and the yearly Script to Screen. Each has a kickoff, a production period, a deadline and a screening, which show in Events. Members enter with a film link (or a script PDF); entries show in a gallery after the deadline, and the team picks the winners.' },
  { id: 'connections', label: 'Connections', description: 'Members ask to connect with each other; the other person accepts or declines. Connect buttons on member cards and profiles, a Connections page with requests, and a notice for each request and each yes. Only the two people involved see a request.' },
  { id: 'newsletter', label: 'Newsletter', description: 'A community newsletter by email, through Brevo, to every member unless they turn it off in Settings (never AI accounts or demo people). You write and send it in Admin, Newsletter & push. Starts off: save the Brevo keys in Admin, API keys first. Brevo’s free plan sends 300 a day, so a big send takes a few days.' },
  { id: 'newsletter_signup', label: 'Newsletter sign-up for visitors', description: 'An email box in the site footer and on a newsletter page, so people who aren’t members can get the newsletter too. They confirm by email first, and every email has a one-click unsubscribe link. Opens only while the Newsletter is on, its Brevo keys are saved, and Cloudflare Turnstile (the “I’m human” check) is on, so bots can’t sign up strangers. Turning this off hides the box; people who already signed up keep getting it.' },
  { id: 'push_notifications', label: 'Push notifications', description: 'Phone and browser notifications through OneSignal, for members who turn them on in Settings: replies, mentions, messages and requests, following each member’s notification choices. Starts off: save the OneSignal keys in Admin, API keys first.' },
  { id: 'languages', label: 'Languages', description: 'The site in English, Spanish, French and Portuguese: members pick their language in Settings, the footer or when they join, and the site’s own words, emails and notifications follow it. Also translates what members write into each reader’s language, with “See original” on every translation (free Cloudflare Workers AI allowance; the original shows with a Translate button when it runs out). Choose the languages and the translation switch just below this switch. Off: English only.' },
  { id: 'member_perks', label: 'Member perks', description: 'Discounts from local businesses and gear houses, members-only screenings and other perks the team lists, each with a code or link. Members only.' },
  { id: 'member_score', label: `${MEMBER_SCORE_NAME} activity score`, description: 'A private activity score for each member, on their Home page, with a breakdown and tips to raise it. Only the member sees their own: no one else, no rankings. Demo people and AI accounts never count. Starts off.' },
  { id: 'badges', label: 'Badges', description: 'Badges members earn for things they do: a first post, ten comments on others’ work, a first project, joining a crew, a first Challenge entry, a first event and more. Each badge is private to its member until they pin it to their profile. Demo people and AI accounts never earn them. Starts off.' },
  // Luminary, the top badge (Joey, Nov 29-30: a badge for a SparkScore of 100, festival laurel style). Starts off.
  { id: 'luminary_badge', label: 'Luminary badge', description: 'The top badge, Luminary: a gold festival laurel around a star, earned the first time a member’s SparkScore reaches 100 and kept even if the score dips later. It shows in Your badges (in grey, with how to earn it, until then) and on a member’s profile once they pin it; tapping it opens a pop-up saying what it means and when it was earned. Needs Badges and the SparkScore on too. Starts off: while it’s off, nobody earns it.' },
  { id: 'collective_fellow', label: 'Collective Fellow badges', description: 'Badges for bringing people in: Usher, an effort badge for 10 people Invited (sign-up cards sent through the member’s link), and Collective Fellow I, II, III and IV for 5, 10, 20 and 50 people who Became members. No cap; levels are kept once earned. Like Luminary, each shows in Your badges in grey with how to earn it until then, and tapping it opens a pop-up explaining it. Needs Badges on too. Starts off: while it’s off, nobody earns or sees them.' },
  // Event Networking plan, phase 1 (Joey, Nov 20). Both start off.
  { id: 'role_colors', label: 'Role colors', description: 'A solid color and short code for each group of filmmaking roles (Directors blue, Producers green, Actors yellow and so on), edited in Admin, Role colors. While it’s on, every member’s avatar gets an outline in their primary role’s color, gray for members with no role. Starts off.' },
  { id: 'event_networking', label: 'Event Networking', description: 'Backstage passes for in-person events: Admin, Event Networking prints them in batches (4 × 3, 3 × 4 or 4 × 6 inches) from member profiles or a spreadsheet, with each person’s solid role color, code and necklace color, and a QR code to their profile. Also prints a glow-necklace test card. Starts off.' },
  // Engagement Tracker (Joey, Nov 30: event QR check-in from the member card app, card shares and who members met). Starts off.
  { id: 'engagement_tracker', label: 'Engagement Tracker', description: 'Check-in at in-person events. Each in-person event gets a QR code its hosts show or print (Check-in code, on the event page) and can swap for a new one. Members scan it with the IFC member card app, or with their phone camera into the site, and are checked in once, with the time and, if they allow it, roughly where they were. The card app also tells the site when a member shares their contact card, and with whom. Members see their own check-ins, shares and who they met in Settings, and can stop their location being kept. Hosts see who checked in to their events; Admin, Engagement shows everything by event, member and month (Super Admin only). Needs the Cloudflare data service. Starts off.' },
  { id: 'app_festivals', label: 'Festivals site', description: "The festivals site (festivals.theindiefilmcollective.org) signs members in and reads from the community. On by default. Off: the data service refuses every call from that site (it can say it’s switched off); nothing is deleted." },
  { id: 'app_member_cards', label: 'Member cards site', description: "The member card site (card.theindiefilmcollective.org) signs members in and shows their cards. On by default. Off: the data service refuses every call from that site; nothing is deleted." },
  { id: 'app_studio', label: 'Studio site', description: "The Studio production workflow (studio.theindiefilmcollective.org) signs members in through the community. On by default. Off: the data service refuses every call from that site; nothing is deleted." },
  { id: 'app_indiemdb', label: 'IndieMDb site', description: "The IndieMDb film database. On by default. It doesn’t call the data service yet, so this switch has no effect until it does; then, off refuses every call from that site." },
  { id: 'app_actors_studio', label: 'Actors Studio app', description: 'The Actors Studio (actorsstudio.theindiefilmcollective.org), an app for actors; Line Learner is its first tool. It’s separate from the Studio site and from the Actors’ Studio Room. On, members can sign in to it with their community account. Off: the data service refuses every call from it; nothing is deleted. Starts off.' },
  { id: 'front_site', label: 'Front site panel', description: 'Admin, Front site: a switch for each section of the public front site (www.theindiefilmcollective.org), from Our purpose to Join. Turning this off only hides the panel; the front site keeps the last saved choices. Starts on.' },
  // Legal policies (Joey, 2026-11-20). Starts off: nothing is published until Joey approves the texts.
  { id: 'legal_policies', label: 'Legal policies', description: 'The Terms of Service, Privacy Policy and Account Deactivation & Deletion pages, open to everyone without signing in, with links in the footer. New members tick a box to accept the Terms (and see the Privacy Policy) when they join or apply to Indie Film Lab, and each acceptance is kept with its date and policy version. Starts off: while it’s off only you see the pages, so you can read them over, and nobody is asked to accept anything.' },
  // Accent colours (Joey, 2026-11-27). Starts off.
  { id: 'member_accent', label: 'Member accent colors', description: 'Members pick their own accent color in Settings, Appearance, from eight colors that are each checked for readability in dark and light: Marquee Gold, Golden Hour, Neon Pink, Violet, Blue Hour, Day for Night, Emerald and Silver Screen. It changes only their own view (buttons, links, highlights and the selected menu item). Your logo, badges, passes and role colors stay gold. Off: everyone sees gold and the picker is hidden; saved picks come back when it is switched on. Starts off.' },
  { id: 'member_themes', label: 'Member colour themes', description: "Members choose a matched colour theme in Settings, Appearance: six dark (Golden Hour, today's look, plus Noir, Technicolor, Blue Hour, Darkroom and Neon Night) and four light (Script Paper, Daylight, Matinee and Location Scout), each checked for readability. The logo's clapperboard and COLLECTIVE take the theme's colour, and light themes show the clapperboard logo too. It changes only their own view; badges, passes and role colours stay as they are. While a theme other than Golden Hour is chosen the accent picker is hidden. Off: everything looks as it does today, with the dark and light choice and the accent picker; saved themes come back when it is switched on. Starts off." },
  // Indie Film Lab page look (Joey, 2026-11-26). Starts off; a Super Admin can try it first at /lab?look=new.
  { id: 'comment_reactions', label: 'Reactions on comments', description: 'Applause, Insightful and Love under each comment, the same three reactions posts have, with the heart in red. Members react as themselves and a second press takes it back. Needs the Cloudflare data service (not on the old Supabase backend). Starts off.' },
  { id: 'lab_page_look', label: 'Indie Film Lab page: new look', description: 'The cinematic Indie Film Lab page from your mockup: a big photo banner, picture cards for the previews, photo-backed member quotes and a locked discussions band, always dark. Same apply flow, invite links and members-only discussions. Off: the current layout. Starts off; you can try it first at /lab?look=new.' },
  // Super Admin panel in the profile menu (Joey, 2026-11-27: "What about moving the Super Admin Panel to my profile menu"). Starts off.
  { id: 'admin_in_profile_menu', label: 'Super Admin panel in the profile menu', description: 'Moves the link to this Admin panel out of the main menu and into the menu under your photo at the top right, where only Super Admins see it. Nobody else’s menu changes, and who can open Admin stays the same. Off: Admin stays in the main menu. Starts off.' },
  // View as a member level (Joey, 2026-11-28: "as a Super Admin, to be able to view the site as a Free Member, Emerging Member,
  // Talent Member, and Studio Member", then "Yes, all five"). Starts off.
  { id: 'short_referral_links', label: 'Short referral links', description: 'Each member’s referral link becomes short and readable: theindiefilmcollective.org/r/ and their handle (or 6 letters and digits when that handle is already a link). Settings › Membership shows the whole link with a Copy button, and members get an Invite friends button on their own profile. Older long links keep working, and a short link keeps working if this is turned off later. Who gets a link is set in Admin › Billing (Ambassadors only, or everyone). Before turning this on, the main site must forward /r/ links here. Starts off.' },
  // The warmer invite page (owner, Dec 14, 2026): the inviter's photo and a personal headline on /r/:token. Starts off.
  { id: 'invite_page_welcome', label: 'Invite page photo', description: 'The invite page people reach from a member’s referral link (/r/…) greets them with the inviter’s profile photo, the large rounded-square avatar with their role-colour outline as on their profile, and “<name> invited you to join them at the Indie Film Collective”. The photo shows whenever the inviter has one, as on their member card for visitors, never for a deleted, trashed or hidden demo profile; otherwise the page shows the same words with no photo. Nothing else about the inviter is shown. Off: the page says “<name> invited you to the Indie Film Collective” with no photo, as before. Starts off.' },
  // The "Copy my invite link" page (owner, Dec 14, 2026): the welcome email's gold button lands here. Starts off.
  { id: 'copy_invite_link', label: 'Copy my invite link page', description: 'The “Copy my invite link” page for the member welcome email’s gold button (email clients can’t copy): community.theindiefilmcollective.org/copy-link/<code> shows the member’s invite link, theindiefilmcollective.org/r/<code>, in a large box with a Copy link button and, on phones that have it, a Share button. No sign-in is needed, since the link is already public. A code that isn’t a live invite link shows “This invite link isn’t valid”. Nothing about the member is shown, and no click is counted. Off: the address shows the Not found page. Starts off.' },
  // The Founding Member badge (owner, Dec 2026): the welcome email promises it. Badge only; Studio-level benefits are deferred. Starts off.
  { id: 'founding_member_badge', label: 'Founding Member badge', description: 'A gold “Founding Member” badge beside the name on the profile and on member cards, for everyone whose account was created before midnight in New York on January 1, 2027 (the join date decides; nothing is stored). The Super Admin can make anyone a Founding Member, or take it away, from the Staff menu on their member card; every change is in the Audit log. Only the badge: no Studio-level benefits come with it. Off: nobody shows it anywhere. Starts off.' },
  // The Collective Kindness Code, the community Code of Conduct (owner, Dec 2026): read and agree before using the community. Starts off.
  { id: 'code_of_conduct', label: 'Collective Kindness Code agreement', description: 'Every signed-in member, new or existing, who hasn’t agreed to the current Collective Kindness Code (the IFC Code of Conduct) is sent to read it first: the Dos and the Don’ts, a box to tick (“I’ve read The Collective Kindness Code and agree to follow it”) and an Agree button. Until they agree they can only read the Kindness Code and the policies, open Settings and Help, or sign out. The Kindness Code is also at /code-of-conduct, linked in the footer and on Help. Changing the Kindness Code’s version asks everyone to agree again. Admin, Welcome flow shows how many agreed to each version, and the welcome funnel (counts only). Off: nobody is asked. Starts off.' },
  // Kindness Code Version 2 (KC-002, owner Dec 20, 2026: "V2, members re-accept"). Folds under code_of_conduct.
  { id: 'kindness_code_v2', label: 'Kindness Code version 2', description: 'Switches the Collective Kindness Code from version 1 to version 2, which adds the AI Moderator, the five levels from the Community Standards page, appeals, hibernation and what deletion means. Every member who agreed to version 1 sees the Kindness Code card once more at their next sign-in, with a line saying the Code was updated, and agrees to version 2 to go on; each agreement is recorded with its version and time, and written to the audit log. Needs the Kindness Code agreement switch on. Off: the Code stays at version 1 and nothing changes. Starts off.' },
  // Kindness Code in four short cards (KC-004, owner Dec 20, 2026: "break that into separate cards so people can get a little bit at a time"). Folds under code_of_conduct. Starts off.
  { id: 'kindness_cards_split', label: 'Kindness Code in four cards', description: 'Shows the Collective Kindness Code agree screen as four short cards, one idea per card, instead of one long card: the welcome and title, what we stand for, “We do” and “We don’t”, and “we look out for each other” with the one tick box and the Agree button on the last card. Back and Next buttons, four dots and “Step 1 of 4” show where you are; “Read the full Code” is on every card. The words, the tick box and the version agreed to are exactly the same as the single card. Applies to the sign-in pop-up and the /welcome/code-of-conduct page, including the Version 2 re-accept. Off, the single card shows as today.' },
  // Required profile (owner, Dec 2026): photo, name and place, roles and bio can't be skipped. Starts off.
  { id: 'profile_required', label: 'Required profile', description: 'Profile setup can’t be skipped for the parts that matter: a photo, name and where you’re based, your roles, and a short bio (the cover image stays optional). Members, new and existing, missing any of these are sent to finish them before using the community (after agreeing to the Kindness Code, when that’s on). Filling them in on the profile page counts too. Admin, Welcome flow counts members with a complete profile. Off: every setup step can be skipped, as before. Starts off.' },
  { id: 'handle_choice', label: 'Choose a handle at sign-up', description: 'New members see the handle made from their name while they set up their profile, and can choose another one there. Choosing one counts as their handle change, so the 30 days start. Every member also gets one early change inside the 30 days, once, to fix a handle that isn’t right. After that, once every 30 days, as before. Old profile links keep working for 90 days. Starts off.' },
  // Report a bug upgrade (owner, Dec 2026): category, severity, attachments, team triage. Starts off.
  { id: 'bug_report_v2', label: 'Report a Bug: categories and attachments', description: 'The Report a Bug form asks what kind of problem it is (Something’s broken, Looks wrong, Too slow, Can’t sign in / account, Messages & notifications, Other) and how much it gets in the way (Minor, Annoying, Blocks me), and takes up to five screenshots and files (images, PDFs, text and log files, short video clips; 10 MB each), kept private to the reporter and the team. The team triages each report on the Feedback page: Confirmed, Duplicate (linked to the original), Not a bug or Spam, each in the Audit log. When a report is marked Fixed, its reporter gets a notification. Needs Report a Bug on. Off: the simpler form, as before. Starts off.' },
  // Suggest a feature (owner, Dec 2026): the ideas board with upvotes and statuses. Starts off.
  { id: 'feature_suggestions', label: 'Suggest a Feature', description: 'A Suggest a Feature button in the menu and on Help opens the ideas board: members post an idea (which part of the community, what and why, up to five screenshots and files), see everyone’s ideas and upvote other members’ ideas (not their own). The team sets each idea’s status (New, Under review, Planned, Building, Done, Not planned) or marks it a duplicate or spam on the Feedback page, each in the Audit log; the author hears when it’s planned and when it ships. Off: the board and the button are hidden. Starts off.' },
  { id: 'feedback_card', label: 'Send Feedback card', description: 'One Send Feedback card for a Bug, an Idea or a Question, opened from Help, Report a Bug, Suggest a Feature and the menu, with the type already chosen. Members write what happened or what would help (up to 2,000 characters) and may attach one screenshot (PNG, JPEG or WebP, up to 3 MB). Bugs land in Bug reports, ideas on the ideas board and questions in the Support inbox as a chat that asks for a person, so the team sees each where it does today. Sent with it, for the team only: the page, the member’s sign-in email and a few recent browser errors (tokens and addresses hidden). Off: the forms and buttons stay exactly as they are. Starts off.' },
  // Beta Builder scorecard (owner, Dec 2026): points for reviewed feedback, levels, rewards. Starts off.
  { id: 'beta_builder_scorecard', label: 'Pilot Builder points', description: 'Members earn Pilot Builder points only for feedback the team has reviewed: a confirmed bug report (10; +15 if it blocks them; +5 for the original report, duplicates earn nothing; +3 when the team ticks helpful steps or a screenshot), an idea the team plans (10) and ships (+20), and +1 for each upvote from other members on a reviewed idea (10 at most per idea). At most 50 points a day. Every point is a ledger entry that can be reversed; changing a review takes its points back. Levels: Pilot Tester (25), Pilot Builder (100), Founding Builder (250), each with a badge and perks; Pilot Builder and Founding Builder also earn free membership time, which waits for your approval in Admin, Pilot Builders, and never changes billing by itself. Members see their scorecard in Settings and can leave the public Top Builders list. You see everyone\'s points, adjust them with a reason, and approve or decline free time; all of it is in the Audit log. Starts off.' },
  // Collective+ levels (owner, Dec 18, 2026: separate options; docs/collective-plus/modules/01-collective-plus-levels). Starts off.
  { id: 'collective_plus', label: 'Collective+ levels', description: 'Membership stays free; the paid levels are Collective+ Emerging, Collective+ Talent, Collective+ Creator, Collective+ Talent & Creator and Studio. On, Collective+ Talent and Collective+ Creator become separate options: neither includes the other. Collective+ Emerging is the base both build on; Studio still includes everything. Collective+ Talent & Creator is one account and one profile: a member’s level plus a Collective+ Talent or Collective+ Creator extra, for a set time or with no end, which only a Super Admin gives or takes away (each one is in the Audit log). While it is off, every level check works as before (each level includes the ones below it). Starts off.' },
  // Front door v2 (owner, Dec 18, 2026: the website card's photo, bio and pronouns carried into the community). Needs Onboarding on. Starts off.
  { id: 'front_door_v2', label: 'Front door v2 (card to profile)', description: 'Needs Onboarding on. On, a request from the website’s sign-up card that comes with a photo, a short bio or pronouns shows them in Admin › Members › Onboarding (the photo is private: only Super Admins see it). The card also shows what the website stored with it, read live from the website’s database: the agreement (Terms, Privacy and The Collective Kindness Code) and when, which policies they opened, listened to, read to the end and confirmed, the place as picked from the city list, their other roles and their pronouns. Each card’s picture is the member’s own profile picture once they have joined, else the card’s photo, else their initials. When you invite that person and they join, their profile starts filled from the card: the photo becomes their profile picture (only if they have none yet), and the bio and pronouns are used only where theirs are empty, along with the name, place and role the card already gives. Profile setup then skips the steps already answered. Removing a card also deletes its photo. Off, cards and new members work as before. Starts off.' },
  { id: 'admin_card_v2', label: 'Invitation card redesign', description: 'Needs Onboarding on. On, the request list in Admin › Members › Onboarding becomes a compact list: one row per person with their status and an onboarding counter (x of 8). Click a row to open the full card in a side panel (on a phone it opens in place), with Profile, Email activity and Agreements tabs. The three-dot menu adds Archive, Resend one email and Bulk invite; every action is recorded in the audit log, and Bulk invite and Resend ask you to confirm first. Each card shows who referred the person (or that they came directly) and the channel they came from, when known. Each card has its own link (?card=) that only the Super Admin can open. Off, the card is exactly as before. Starts off.' },
  // Edit sign-up cards (CARDEDIT-001, owner: "Super Admin can edit the signup cards in super admin area"). Needs Onboarding on. Starts off.
  { id: 'signup_card_edit', label: 'Edit sign-up cards', description: 'Needs Onboarding on. On, each request card in Admin › Members › Onboarding has an Edit button (only the Super Admin sees it). You can change the names, pronouns, up to three roles from the community role list, the place, the work link, why they are joining, the bio and the photo (JPEG, at most 300 KB), and correct the email. Editing never changes the card’s status and sends nothing. A card whose invite was already accepted can’t be edited: the member’s profile is theirs to edit. A new email must not belong to another card or a member; if the card was already invited, its old link stops working and Invite again sends a fresh one to the new address. Every edit is recorded in the audit log, without addresses or names. Off, the cards are exactly as before. Starts off.' },
  // The website's newsletter subscribers (NEWS-002, owner, Dec 20, 2026: "Under Newsletter"). Super Admin only. Starts off.
  { id: 'newsletter_subscribers_view', label: 'Newsletter subscribers list', description: 'On, Admin › Newsletter & push shows a Subscribers section (only the Super Admin sees it): everyone who signed up for the newsletter on the website, read live from the website’s list, plus anyone on the community’s own visitors’ list. Each person is labelled Full sign-up (they also filled in the join card, with a link to open it) or Newsletter only, with the date they joined and their status. Totals show everyone, full sign-ups, newsletter only, the last 7 days and unsubscribed; you can search by email. Remove takes an address off the list for good, after you confirm. Every look at the list and every removal is recorded in the audit log, without the full address. Nothing is copied into the community. Off, the Newsletter panel is exactly as before. Starts off.' },
  { id: 'email_send_controls', label: 'Send emails from the sign-up card', description: 'Needs the Invitation card redesign on. On, the onboarding emails on a sign-up card are numbered 1 to 8, and the Super Admin can send them from the card: point at an email (or open it) for Send now or Resend, with a Preview link that opens the exact email in a new tab, and a Batch send button above the list to send one email to the picked cards or to everyone in the current filter who hasn\'t had it. Every send asks you to confirm first, names who gets it and how many are skipped and why, and is recorded in the audit log. Only emails that are set up can be sent (today the invite); anyone who unsubscribed is always skipped, and a batch never sends twice to the same person. Off, the card is exactly as before. Starts off.' },
  { id: 'email_insights', label: 'Email tracking details, sent copies and daily digest', description: 'Needs Email tracking on. On, each onboarding email on a sign-up card shows whether it was delivered, opened and clicked, with the times, and a bounce or a spam report in red; the details say that Apple Mail can count opens the person never made, so clicks are the reliable signal. Each email that went out has View sent copy: what it said when it was sent, drawn again from its wording version and the first name, with every link turned off (no join link or unsubscribe link is ever kept). Every morning, each Super Admin gets a short digest of the last 24 hours (how many were sent, delivered, opened, clicked, bounced or marked as spam), sent to them alone; nothing goes on a day nothing was sent. Off, the cards are exactly as before and no digest goes. Starts off.' },
  { id: 'email_tracking', label: 'Email tracking (sign-up cards)', description: 'Needs Onboarding on. On, each request card in Admin › Members › Onboarding shows a row of small envelopes, one per email of the sign-up series (0 to 7, then A, B and C), coloured by what happened to it: sent, delivered, opened, clicked or bounced. Click or tap an envelope to see when it was sent, delivered and opened, and which links were clicked. Brevo reports this to the data service through a webhook; its secret token goes in the Authorization header, never in the address. Nothing is shown to members. Opens can be counted automatically by Apple Mail, so clicks are the reliable signal. Off, the row is hidden and the webhook answers 404. Starts off.' },
  // Teen (13-17) membership, module 01: policy core (owner, Dec 2026; docs/teen-membership). Locked off by an interlock. Starts off.
  { id: 'teen_jurisdiction_rules', label: 'Teen place rules', description: 'Teen membership, module 04: one rule per country or US state, filled in by a lawyer, saying whether teens may join from there, the minimum age, and until what age a guardian must agree. The code decides no law: a place with no rule, a rule not marked Reviewed, or a blocked place means teens can’t join from there. Editing a reviewed rule puts it back to needs legal review unless the same save marks it reviewed again. Every change is audited with before and after. The Super Admin can set the rules up while this is off. Folds under Teen membership. Starts off.' },
  { id: 'teen_membership', label: 'Teen membership (13-17)', description: 'Teen (13-17) membership, the Filmmaker Incubator. The pilot stays 18+. This is the main switch and the one shared teen rule: no private messages between adults and teens, private teen profiles, no paid work or agreements, safe events only, no marketing. It cannot be turned on until every teen safety module is on, a lawyer has marked at least one place rule Reviewed, and the safeguarding launch checklist is finished; while any teen account exists, it and its safety modules cannot be turned off. Birth dates are never shown. A youth-safety lawyer must review before launch. Starts off.' },
  // Invite-only joining (owner, Dec 18, 2026: new members approved first, "One front door"). Needs Onboarding on. Starts off.
  { id: 'signin_to_front_site', label: 'Sign in sends non-members to the main site', description: 'Needs Onboarding on. On, someone who signs in with Google, Facebook, Apple or an emailed code and has no membership and no invite gets no account and goes straight into the main site’s sign-up. The “New here?” link on Sign in goes there too. A person you invited still goes on to Join, and members sign in as before. The Join page makes no account for them either, even while joining is open to everyone. A passkey no account has, or Apple’s Hide My Email, shows a button to the main site. Off, they go to the Join page, as before. Starts off.' },
  { id: 'finish_signup_first', label: 'Invited people finish the main site’s sign-up first', description: 'Needs Onboarding on. Turn on the main site’s own sign-up page with its photo step first, or people can’t finish. On, a person you invited gets their account only once their sign-up on the main site is complete: name, role and place, a photo, and the Kindness Code. If something is missing they go there to finish, then come back and join. Whoever has done it all never repeats it, and their photo and answers fill their profile as they join. People you add yourself in Admin › Members do the same before their first sign-in. Members who have already signed in are not affected. Off, an invite is enough, as before. Starts off.' },
  { id: 'approve_after_signup', label: 'Approve people after they finish signing up', description: 'Needs “Invited people finish the main site’s sign-up first” on. On, a person you invited joins only after you approve them: they finish the sign-up on the main site, photo and Kindness Code included, you get a notification, and their card in Admin › Members › Onboarding shows the photo and an Approve button. Approving emails them their join link. Until then they see that their sign-up is complete and that you look at each one. Pressing Invite on a card that already shows a finished sign-up and its photo approves it too. People you add yourself in Admin › Members wait for your OK as well. Members who have already signed in are not affected. Off, a finished sign-up is enough, as before. Starts off.' },
  { id: 'invite_only_join', label: 'Invite-only joining', description: 'Needs Onboarding on. On, the website’s sign-up card is the only way in: you approve a request by pressing Invite in Admin › Members › Onboarding, and only a person with a live invite for their email can make an account on the Join page (email code, Google, Facebook or Apple). Anyone else is told to request an invite at theindiefilmcollective.org. Existing members sign in as before, and accounts you make in Admin are not affected. Each new request also puts a line in every Super Admin’s notifications. Off, Open join decides, as before. Starts off.' },
  // Beta points (owner, Dec 2026; docs/beta/BETA-PROGRAM.md): the approved 2027 testing rules for the Beta Builder ledger. Starts off.
  { id: 'beta_points', label: 'Pilot points (2027 rules)', description: 'Needs Pilot Builder points on. Switches the scorecard to the approved 2027 Pilot points: testing earns them, community activity never does. A confirmed bug earns 5, 10 or 20 by the level the team sets (minor, major, critical or security), +3 for clear steps, a screenshot or a video; a duplicate earns 1; an idea the team accepts earns 5 and +5 when it ships. Multipliers raise testing points, never months, and only the biggest one counts: ×2 on this phase\'s device, ×2 during a bug bash you announce, ×2 in the release candidate, ×1.5 for testing every week of the phase. Posts, comments, events and upvotes become community points (recognition only). Phase dates and bug bashes are set through the data service by the Super Admin, all in the Audit log; their Admin page comes with the Super Admin tools. While it is on, the earlier levels and free months are not given; the 2027 rewards come next. Starts off.' },
  { id: 'beta_rewards', label: 'Collective+ rewards for testing', description: 'Needs Pilot Builder points and Pilot points (2027 rules) on. The rewards engine: Pilot points reach steps (25, 60, 100, 150, 200, 260, 320, 390, 460, 540, 620 and 700 points), each one free month of the Collective+ option the member chose (Emerging, Talent, Creator, or Talent & Creator). Founding Members have 12 steps, Pilot Testers 6, then up to 4 bonus steps every 100 points and one more month for testing in every phase; never more than 18 months in all for Founding Members or 12 for Pilot Testers. You approve or decline each month in Admin, Pilot Builders. Once you approve one it starts right away: Talent or Creator as a Collective+ extra, Emerging on the member’s level grant. It never shortens a longer grant the member already has (a Founding grant or any other); it adds on after it. You can reverse an approved month with a reason. Every decision is in the Audit log. Starts off.' },
  // Guided tour (owner, Dec 2026): a stop-by-stop walk through the community after onboarding. Starts off.
  { id: 'guided_tour', label: 'Guided tour', description: 'After the welcome steps, a short on-screen tour walks each new member through the community stop by stop: the feed, members, Spaces and events, messages, the Report a bug and Suggest a feature buttons, Pilot Builder points (when that is on), and Help and Settings. Each stop highlights the part of the page it is about, with Next, Back and Skip and progress dots. It starts by itself once, can be skipped, picks up where the member left off, and can be replayed from Help. Members can turn it off in Settings (Show the guided tour). Admin, Welcome flow counts members who finished it. Starts off.' },
  // Link descriptions (owner, Dec 2026): what each main menu link is for, on hover, focus or press-and-hold. Starts off.
  { id: 'link_hints', label: 'Link descriptions', description: 'A short description of where each main menu link goes: on computers when you point at a link or move to it with the keyboard; on phones and tablets when you press and hold it. Screen readers read it with the link. Members can turn it off in Settings (Show link descriptions). Starts off.' },
  // Account hibernation (owner, Dec 2026): inactive accounts hidden from the community, data kept.
  { id: 'account_hibernation', label: 'Hibernate inactive accounts', description: 'Members with no activity for 60 days are hibernated: hidden from the directory, people search, profile pages and Top Builders for everyone but staff. Nothing is deleted. Each member is told by a notification and an email 7 days before, and nobody is hibernated without that warning. Signing in again wakes the account at once. Moderators and the Super Admin are never hibernated. Admin, Hibernation shows counts and lets the Super Admin exempt or wake a member (audited). Starts off.' },
  { id: 'member_actions', label: 'Member actions (hibernate, suspend, delete)', description: 'Super Admin actions on a member, from Admin, Members: Hibernate, Suspend (a reminder, a formal warning, a timed suspension of 7 days, 30 on a repeat, or an immediate hold pending review) and Delete. Hibernated and suspended members are hidden from the whole community site and suspended members can\'t sign in; Wake or Lift brings everything back. Delete removes the member and everything they made, keeping only their name on credits on other people\'s projects. The always-on AI Moderator can give reminders, warnings and a 7-day hold, and proposes anything heavier for a person to confirm. Every sanction notifies staff in the app and is logged on the member\'s record. Starts off.' },
  { id: 'member_activity_page', label: 'Member activity page', description: 'A page for each member in Admin, Members (the Activity link on their card) with everything on their record, newest first: moderation, account, profile, posts and comments, projects, invites and onboarding, and staff actions, each a filter button that shows only when it has entries. The Super Admin sees all of it; moderators see the Moderation filter only. Uses what is already logged; it never shows secret ballot choices, direct-message text or blocks. Opening a member\'s page is written to the audit log. Starts off.' },
  // Member levels editor (MOD-001; owner, Dec 23, 2026). Starts off; migration 0087 seeds it.
  { id: 'member_levels_editor', label: 'Member levels editor', description: 'Makes the Member levels card at the top of Admin, Modules fold open and shut, and lets a Super Admin edit each level: which modules it opens, its shown name, its Unlocks list and its monthly price. A price change is for new sign ups only; members who already pay keep their price. Every edit is in the Audit log. Off to start; while off, the card, the names and the prices are the built in ones, and module settings stay as saved.' },
  { id: 'view_as', label: 'View as a member level', description: 'Adds “View as” to the menu under your photo, for Super Admins only: pick Community, Collective+ Emerging, Collective+ Talent, Collective+ Creator or Studio (and Collective+ Talent & Creator while Collective+ levels is on) and the site shows itself exactly as a member of that level sees it, with no admin links or buttons. A gold bar at the top of every page says which level you’re viewing as, with an Exit button. It’s look-only: every change is refused until you exit. It lasts across pages and reloads until you exit or sign out. Starts off.' },
  // Film-style icons and the one-line Events filters (Joey, 2026-11-26 to 28). Both start off.
  { id: 'film_icons', label: 'Film-style icons', description: 'Illustrated film icons in logo gold: a slate, stopwatch, film reel and signed contract on the Indie Film Lab cards, a velvet rope on the members-only discussions band, and pictures on the Discover page’s Browse by Category tiles (masks, director’s chair, camera, Rooms stage door, film strip, ticket, megaphone, call sheet). Rooms also gets the stage-door icon in the menu. Off: the current line icons.' },
  // Event cards and the date box with the year (Joey, 2026-11-28: "All Events in Discover show up as cards with images", "Add the Year to the red Date Box", picked C). Starts off.
  // Cinematic event page (Joey, 2026-11-28: "What can we do to make events more visually appealing?", then "Can you do all of this" and "Build it"). Starts off.
  { id: 'cinematic_event_page', label: 'Cinematic event page', description: 'An event’s own page gets a tall banner with the title, date and place over the picture, fading into the page; the About shows as text, with a small Edit button in its corner for the host; a big gold “I’m going” button with a countdown (“in 10 days”, “Tomorrow”); a row of the people going with their roles (DoP, AD); a card for where it is, with directions; and a card for the host. Off: the event page looks as before. Starts off.' },
  { id: 'event_cards', label: 'Event cards and date box with year', description: 'Every event in Discover shows as a picture card (a stand-in picture when it has none), and the red date box shows the year in a slim strip along the bottom wherever an event appears: Discover, Events, Home, Rooms, search and the Lounge. Off: Discover keeps its event lines and the date box shows the month and day only. Starts off.' },
  // Logo hover animation (Joey, 2026-11-28: "Can we make the logo animate on hover like the front site?"). Starts off.
  { id: 'logo_hover', label: 'Logo hover animation', description: 'When a mouse moves over the logo at the top of the menu, the clapper’s top arm opens and snaps shut with a quick gold glow, the same clap as on the front site. A soft gold glow sits behind the logo. Phones, tablets and anyone who has asked their device for less motion see the logo still. The logo itself is not changed. Off: the current still logo. Starts off.' },
  { id: 'events_one_line_filters', label: 'Events filters on one line', description: 'The Events page’s type filters (All, Workshops, The Lab and the rest) sit in one row across the page above the calendar, and swipe sideways on phones. Off: the current wrapping row beside the calendar.' },
  // More ways to sign in (Joey, 2026-11-27). Both start off; each needs its settings on the data service first.
  { id: 'signin_passkeys', label: 'Passkeys', description: 'Members add a passkey in Settings, Sign-in (Face ID, a fingerprint or the device lock), then sign in with one tap, no code needed. Several devices each, named and removable. The emailed code always stays as the way back in. Starts off.' },
  { id: 'signin_apple', label: 'Sign in with Apple', description: 'A “Continue with Apple” button beside Google and Facebook on Sign in and Join, and in Settings. Apple may hide the member’s email behind a relay address; those accounts are never joined to another account by email. Starts off: switch it on once the Apple settings are saved in Cloudflare.' },
  // Facebook email fallback (Joey, 2026-11-27). Starts off.
  { id: 'signin_linking', label: 'Connect sign-in methods', description: 'Members connect Google, Facebook or Apple to their own account from Settings, Sign-in methods, even when that account uses a different email, and disconnect one (never the last way in). A provider account that already belongs to another member is never moved. On by default. Off: the Connect buttons are hidden and the data service refuses new connections; methods already connected keep working and can still be disconnected.' },
  { id: 'facebook_email_fallback', label: 'Facebook email fallback', description: 'Facebook sometimes signs a person in but keeps their email back. With this on, the site asks them to type their email and confirm it with the usual 6-digit code; only then is their Facebook login linked (to the account with that email, or a new one). Nobody is stuck, and an email is never guessed. Off: they are told Facebook didn’t share an email and can use an emailed code instead. Starts off.' },
  // Online dots and search cards (Joey, 2026-11-27). Both start off.
  { id: 'online_dots', label: 'Online dot on every photo', description: 'A small green dot on a member’s photo while they’re online, everywhere their photo shows: search, posts, comments, member lists, messages and the top bar, not only their profile. Members who turn off “Show when I’m online” in Settings never get the dot. Starts off.' },
  { id: 'quiet_online_dot', label: 'Online dot off for new members', description: 'New members start with “Show when I’m online” off, so nobody sees a green dot on their photo until they turn it on in Settings. Members who are already here keep what they have now. Starts off.' },
  // Member card links (Joey, 2026-11-28: "make all primary roles, and Locations links to show everyone with that role or from
  // that location"). Starts off.
  { id: 'member_card_links', label: 'Role and city links on member cards', description: 'On the Members page and member cards in search, a member’s primary role and their city become links: the role shows everyone with that role, the city everyone from there. A short title like DoP still links to the full role. Off: plain text. Starts off.' },
  // Everything saved on Saved (Joey, 2026-11-28: "Any object that can be saved should appear in the Saved Section in the Menu"). Starts off.
  { id: 'saved_everything', label: 'Everything saved on Saved', description: 'Saved (in the menu) also lists the projects, casting calls and jobs a member saved, each in its own group with a count, beside saved members and posts. Each group shows only while its page is switched on. Off: Saved shows members and posts only. Starts off.' },
  // Listing archive (Joey, 2026-11-28: "Build it"). Starts off.
  { id: 'listing_archive', label: 'Archive closed listings', description: 'Every day, casting calls and jobs that closed or were filled 90 days ago or more, or whose apply-by date passed 90 days ago or more, are archived: they leave browsing, but their poster, the team and anyone who saved them still see them, marked Archived. Nothing is deleted on its own. The poster or the Super Admin can delete a casting call or job, after a confirm step; that also takes it out of everyone’s Saved and removes its applications. Off: nothing is archived and there is no Delete button. Starts off.' },
  { id: 'casting_self_tapes', label: 'Self-tapes', description: "A casting call that takes self-tapes asks for a private link to the tape (YouTube unlisted, Vimeo, Google Drive or Dropbox; shown as a link, never played on the page), a slate and a yes that the actor is 18 or over. Each role gets a tape length (15 seconds to 2 minutes). Off: applications work as before. Starts off." },
  { id: 'casting_open_window', label: 'Open-call dates', description: "A casting call can open on a later day. Before that day it shows \"Opens on\" and takes no tapes or applications. Off: calls open when posted, as before. Starts off." },
  { id: 'casting_rules_sides', label: 'Call rules and sides', description: "The poster adds rules to a call and sides (script pages) to each role. Actors agree to the rules before they send a tape. Off: no rules or sides show, and nothing is deleted. Starts off." },
  { id: 'casting_fair_play', label: 'Fair-play card', description: "Each casting call can show a fair-play card from the Actor's Bill of Rights: how the role pays, when the actor gets a copy of their work, and how they are credited. Off: the card is hidden and kept. Starts off." },
  { id: 'casting_review_room', label: 'Review room', description: "The poster gives each tape private stars and notes and can set a callback time, which the actor sees on their applications. Off: ratings, notes and callbacks are hidden and kept. Starts off." },
  { id: 'audition_tracker', label: 'My auditions', description: "Actors get a My auditions page under Casting calls: every role they applied to, the tape link they sent, where it stands (sent, shortlisted, callback, booked or not this time) and the dates. It never shows the poster’s stars or notes. Off: the page and its link are hidden; nothing is deleted. Starts off." },
  // Project details (Joey, 2026-11-28: image, banner and video link on Create a Project, then "Add all of them"). Starts off.
  { id: 'project_details', label: 'Project details and media', description: 'Create a Project and Edit project also take an image (on project cards), a banner (across the top of the project’s page), a YouTube or Vimeo link (played on the page), a logline and synopsis, a timeline (shoot month and dates), pay type (paid, deferred or sweat equity, which links the Sweat Equity Agreement), a lookbook or pitch deck PDF, a budget range (micro, low or mid), the production company, a crowdfunding or website link and target festivals. All optional. Projects gets Pay type and Shoot month filters. On the live site the project list is read from the database while this is on. Off: the form and pages stay as before; details already added are kept for when it’s back on. Starts off.' },
  // Images on jobs (Joey, 2026-11-28: "Allow Jobs to have images attached", then "have it on"). Starts on.
  { id: 'job_images', label: 'Images on jobs', description: 'Job posts can have up to 5 images (PNG, JPG or WebP, 5 MB each). The poster adds, reorders and removes them in the job form. The first image shows on the job’s card on the Job board, and the job’s page shows them all. Off: no image controls and no images shown; images already added are kept for when it’s back on. Starts on.' },
  { id: 'search_member_cards', label: 'Member cards in search', description: 'Search shows the members it finds as the same cards as the Members page: a big photo, the Online sign, their name, role and city, their skills and a Connect button. Off: one short line per member. Starts off.' },
  // Find members in New message (Joey, 2026-11-27: "Alow everyon to send a message from here", "Allow members to find other
  // members by typing in thier name or handle"). Starts off.
  { id: 'message_member_search', label: 'New message: find members', description: 'A New message button in the chat window’s Messages tab, shown even before a member has any conversations. Its To box finds every member as you type a name or @handle. People who don’t take messages from you, under the same rules as the Message button on a profile, still show, marked, with no way to write to them. Starts off.' },
  // Delete notifications and messages (Joey, 2026-11-28: "Allow members to delete notifications and messages"). Starts off.
  { id: 'delete_notifications_messages', label: 'Delete notifications and messages', description: 'Members can delete a notification, or clear them all, and delete one message or a whole conversation. Deleting messages is for themselves only: the other person keeps their copy, and a new message brings a deleted conversation back. A confirm step comes first. Starts off.' },
  { id: 'docked_desktop_chat', label: 'Docked chat on desktop', description: 'On computers, recent conversations sit as a column of photo bubbles on the right edge, with unread counts, a +N for the rest, the chat window button and New message. A click opens a small chat window docked along the bottom; up to three stay open side by side, each can be minimised back to its bubble or closed, and they stay put as members move around the site. Each window shows date dividers, link previews, emoji and a heart button beside the Aa box. Phones keep the tabbed chat window. Starts off.' },
  // Messenger chat heads and one-to-one calls (MSG-001; owner, Dec 17, 2026). Starts off; migration 0097 seeds it.
  { id: 'messenger_chat_heads', label: "Messenger chat heads and calls", description: "Turns the docked chat windows into Messenger-style chat heads. The top of each window shows the person's photo, name and when they were last active, with Call, Video call, Minimise and Close. Minimise folds the chat into a round photo bubble on the right edge; a click reopens it where it was left. Close removes the window and its bubble; the conversation stays in Messages. Calls ring the other member (Accept or Decline) and use the same Cloudflare video service as Meetings; they are never recorded, and a blocked member can't call. Phones get the same, one chat at a time. Needs Docked chat on desktop, Cloudflare video and the chat heads database update. Starts off." },
  { id: 'messenger_group_calls', label: "Group calls", description: "Lets people in a voice or video call add more members to it: an Add people button in the call window, member search, and ringing one or several at once. Everyone hears and sees everyone, up to the number of people set for Meetings (Admin, Live), and pictures count toward the same monthly video limit. Only people in the call or being rung can see it, and nothing is recorded. Needs Messenger chat heads and calls on. Off to start; while off, calls stay one to one." },
  { id: 'messenger_call_push', label: "Call notifications", description: "Sends a phone or browser notification (\"X is calling you\") when a member is called and doesn't have the app open, and \"Missed call from X\" if nobody answers. Only to members who turned on phone and browser notifications, who can turn call notifications off in Settings. It shows the caller's name and nothing else. Needs Messenger chat heads and calls, and phone and browser notifications with the OneSignal keys. Off to start." },
  { id: 'chat_icon_setting', label: 'Chat button setting', description: 'A setting for members: show the round chat button only in Messages instead of on every page. It starts as it is now, on every page, and each member decides. A chat window that is already open stays until it’s closed. Needs Messages. Starts off.' },
  // NOTICE-001 (Joey, 2026-12-28: "add those emails ... we want to engage them"). Starts off.
  { id: 'member_notice_emails', label: 'Emails when someone reaches out', description: 'Emails a member who is away when someone messages them, asks to connect, comments on or answers a post, mentions them, leaves feedback on a film, or likes something of theirs. One email gathers everything, at most every four hours and three a day; likes alone go once a day. It never goes while they have the site open, never crosses a block, and is never about an AI guide. It says who and what, and never the words of a message. Members choose all, everything but likes, or none in Settings, and every email has an unsubscribe link. Starts off.' },
  { id: 'chat_photos', label: 'Send photos in messages', description: "A photo button in docked desktop chat windows. Members send pictures (images only, up to 10 MB), stored privately so only the two people in the conversation can see them. Needs Docked chat on desktop and the chat photos database update. Starts off." },
  { id: 'message_reactions', label: 'Reactions on messages', description: "Members react to a message in docked desktop chat with one of six emoji (heart, thumbs up, laugh, wow, sad, fire). Counts show under the message; tap your own reaction again to take it back. Needs Docked chat on desktop and the chat photos database update. Starts off." },
  { id: 'read_receipts', label: 'Read receipts', description: "In docked desktop chat, the other member's small photo appears under your last message once they've read it, like Facebook's seen dot. Uses the read time conversations already keep; not shown for the AI guide. Needs Docked chat on desktop. Starts off." },
  // Staff can message anyone (Joey, 2026-11-28: "Everyone thats in the community need to show up in the new message boxes"). Starts off.
  { id: 'staff_message_anyone', label: 'Staff can message anyone', description: 'Super Admins and Moderators can message any member, even when that member’s “Who can message me” setting would stop other members. Blocks still stop them. Starts off.' },
  // Notifications and Help in the chat window (Joey, 2026-11-28: "Notifications, Help and Support should show up in the Messenger"). Starts off.
  { id: 'messenger_notifications_help', label: 'Notifications and Help in the chat window', description: 'Two more tabs in the chat window, beside Lounge, Messages and Support: Notifications (the same list and unread count as the bell, with Mark all as read; a tap opens the item) and Help (the questions and answers from the Help & Support page, a button into the Support chat, and a link to the full page for Report a bug). The tabs show icons. On phones the window keeps four tabs and Help sits at the top of Support, above Contact the team. Starts off.' },
  // Report a Bug (Joey, 2026-11-28). Starts off.
  // Screenshots on Report a Bug (Joey, 2026-11-28: "For report a bug form allow people to upload a screen shot"). Starts off.
  { id: 'bug_screenshots', label: 'Screenshots on Report a Bug', description: 'Report a Bug lets members add up to 3 screenshots (PNG, JPG, WebP or GIF, up to 5 MB each), with a preview and a remove button before sending. Only the member who sent the report and the support team (moderators and the Super Admin) can see them; the team sees them with the report in Support, under Bug reports. Off: no screenshots. Starts off.' },
  // Member card (Joey, 2026-12-02: "put a menu option in the members drop-down menu in the right corner for their card ... let's just call it member card"). Starts off.
  { id: 'profile_banner_v2', label: 'New profile banner', description: 'A new banner at the top of every member profile: the banner picture with a dark overlay, the picture as a rounded square with a gold border (and the green dot while they’re online, if they show it), their name, the year they joined, their roles and their city and state as links (to that place’s chapter when a live chapter covers it, else to the members from there), one featured badge with “+N badges” for the rest, and their links as small brand icons, starting with their IFC member card. Everything else sits in a ⋯ menu: members change, crop and darken their own banner and picture and choose their featured badge there; visitors only get Share and Copy link. Off: the old banner, unchanged. Starts off.' },
  // ROLES-002 (owner, Dec 20, 2026: role categories for fans of film, sponsors and such). Starts off (R-001).
  { id: 'role_categories_v2', label: 'More role categories', description: 'Adds five role categories next to Actor, Artist and Filmmaker: Film Lover (Film Fan, Festival-goer, Critic or Reviewer, Podcaster, Film Club Host), Sponsor (Sponsor, Brand Partner, Investor), Supporter (Donor or Patron, Venue or Location Owner, Volunteer), Industry (Agent or Manager, Casting Director, Distributor, Festival Programmer, Publicist, Sales Agent) and Learning (Student, Film Teacher or Educator, Mentor, Aspiring Filmmaker). Members can pick them as any of their three roles, the Members directory can filter by them, and the website sign-up card’s roles carry over. Casting Director is the same role as under Filmmaker, not a second one. Off: the role lists are exactly as before and the new roles can’t be newly chosen; members who already chose one keep it. Starts off.' },
  { id: 'member_card', label: 'Member card', description: 'Adds “Member card” to the menu under each member’s photo at the top right, on computers and phones. It opens their own card in the IFC member card app, in a new tab, at the card app’s address followed by their handle. Until that address is set on the site (once you pick the card app’s domain), the item shows as Soon and does nothing. Nothing else changes and nothing is shared. Starts off.' },
  { id: 'report_bug', label: 'Report a Bug', description: 'A “Report a Bug” item in the menu, below Help & Support, on computers and phones. Signed-in members say what went wrong and, if they like, what they expected; the page they were on, their browser and device and the site version are added for them. Reports land in the Support inbox and Admin, Support, under Bug reports, and the team gets the usual email. Starts off; you see it while it’s off, to try it.' },
  // Grouped menu (Joey, 2026-11-28: option B for Admin and computers, option A for phones; core/modules/groups.ts). Starts off.
  { id: 'grouped_menu', label: 'Grouped menu', description: 'Sorts these switches into groups, each with a switch for the whole group, and gives the side menu matching headings that open and close: seven on computers (People, Meetups, Gigs, Showcase, Level-Up, You, Staff) and five on phones (Community, Make & Gigs, Level-Up, You, Staff). Turning a group off hides its pages and features in the app and keeps every switch inside as it was. Off: one list here and the menu as it is. Starts off.' },
  // A switch for each group (only used while Grouped menu is on). A missing row means on, as for every module.
  { id: 'group_everyday', label: 'Group: Everyday', description: 'The whole Everyday group: Discover, Messages, the chat window extras, Lounge chat and polls. Off hides them in the app; each keeps its own setting.' },
  { id: 'group_people', label: 'Group: People', description: 'The whole People group: the member directory and its extras, Actors & Crew, indie crews, Connections, role colors, badges and the score. Off hides them in the app; each keeps its own setting.' },
  { id: 'group_rooms_events', label: 'Group: Meetups', description: 'The whole Meetups group: Events, Event Networking, Live and Realtime video. Off hides them in the app; each keeps its own setting.' },
  { id: 'group_work', label: 'Group: Gigs', description: 'The whole Gigs group: Projects, member projects, casting calls, the Job board and Fiscal Sponsorship. Off hides them in the app; each keeps its own setting.' },
  { id: 'group_showcase', label: 'Group: Showcase', description: 'The whole Showcase group: the Screening room, Rough Cuts and Challenges. Off hides them in the app; each keeps its own setting.' },
  { id: 'group_learn', label: 'Group: Level-Up', description: 'The whole Level-Up group: Lab applications, the Lab page look, the Resource library and the Distributor report card. Off hides them in the app; each keeps its own setting.' },
  { id: 'group_you', label: 'Group: You', description: 'The whole You group: everything on Saved, Member perks, Report a Bug, push notifications and Languages. Off hides them in the app; each keeps its own setting.' },
  { id: 'group_staff', label: 'Group: Staff & site', description: 'The whole Staff & site group: the Admin link in the profile menu, View as, the Front site panel and Demo content. Off hides them in the app; each keeps its own setting.' },
  { id: 'group_signin', label: 'Group: Sign-in & safety', description: 'The whole Sign-in & safety group: Passkeys, Sign in with Apple, the Facebook email fallback, Turnstile and Legal policies. Off hides them in the app; each keeps its own setting.' },
  { id: 'group_outreach', label: 'Group: Outreach & analytics', description: 'The whole Outreach & analytics group: the Newsletter and its sign-up, Onboarding sign-ups, PostHog and Web Analytics. Off hides them in the app; each keeps its own setting.' },
  // The menu groups for the new modules (KIT-001, Dec 18, 2026): empty until their modules arrive. Like every group switch they start
  // on (groups.test.ts) and only matter while Grouped menu (off) is on; nothing appears, since the groups are empty and every kit module starts off.
  { id: 'group_production', label: 'Group: Production', description: 'The whole Production group: the production tools built as kit modules (locations, gear, availability, booking, table reads and the like). Empty until they arrive. Off hides them in the app; each keeps its own setting. It starts off, like every new switch, and only matters while Grouped menu is on; its modules start off too.' },
  { id: 'group_learning', label: 'Group: Learning', description: 'The whole Learning group: the learning features built as kit modules (masterclasses, learning paths, mentorship). Empty until they arrive. Off hides them in the app; each keeps its own setting. It starts off, like every new switch, and only matters while Grouped menu is on; its modules start off too.' },
  // Admin Overview, new look (Joey, Nov 27: "can we make this look better?"). Starts off; a Super Admin can try it first at /admin?look=new.
  { id: 'email_template_v2', label: 'Branded email layout', description: 'Every email the site sends (the weekly summary, the community guide’s notes, Lab and membership emails, team alerts, invites, the sign-in code and the newsletter) uses one layout: the Indie Film Collective logo on a dark band, the site’s colours and type, a clear heading, event and post cards with the date, the place and a button, and a footer with the unsubscribe and email settings links. It is 600px wide so it fits a phone, has a plain-text version, and keeps its colours in dark mode. The words stay the same. Off: the current emails. Starts off.' },
  { id: 'mobile_layout_v2', label: 'Consistent phone and tablet layout', description: 'On phones and the iPad mini every page follows the same rules: one page title size (32px on a phone, 40px on an iPad, 48px on a computer); photo headers no taller than 220px on a phone and 300px on an iPad, and no empty picture blocks; filter and tab rows on one line that slides sideways; three button heights (36, 44 and 52px); everything you tap at least 44 points; the chat button kept clear of the page and hidden in Messages and while you type; two columns and a centred reading column on an upright iPad mini; and the Live now card as a slim strip on every page but Home. Light and dark, and your colours, stay as they are. Off: the current layout. Starts off.' },
  { id: 'admin_overview_look', label: 'Admin Overview: new look', description: 'The Overview tab of this page with graphs and gauges: what needs you at the top, member counts with trend lines, members over the last 12 months, sign-ups from invite to joined, finished profiles, where members are, what they do, Lab applications by status and recent activity. Follows the light or dark look. Off: the current Overview. Starts off; you can try it first at /admin?look=new.' },
  { id: 'chapters', label: 'Chapters', description: 'Local chapters of the Collective, each with its own site (nyc.theindiefilmcollective.org and the rest): New York City, New Jersey, Chicago, Philadelphia, Orlando, Las Vegas, London, Paris, Bangkok and Brazil. Each chapter starts closed; you open it, pick its pages and its Coordinators in Admin, Chapters. Starts off: only you see chapters until you switch this on.' },
  // Independent Crews (Joey, Dec 2, 2026): standing teams of members; "With my approval". Starts off.
  { id: 'chapter_directory', label: 'Chapter directory by place', description: 'The Chapters page as a directory by place: country, then state or region, then the chapters there, worked out from each chapter’s areas in Admin, Chapters. A chapter that covers a whole country or a whole state is listed as its countrywide or statewide chapter, and its page lists the local chapters inside it; a city chapter shows where it sits (United States › New Jersey). Nothing to link by hand. Off: the plain list of chapters, as before. Starts on.' },
  { id: 'chapter_gap_hints', label: 'No chapter yet hints', description: 'For you and chapter coordinators only, never shown to members: the places with the most members and no chapter yet (top 10), as counts, never names. Members who hide their location aren’t counted. Starts off.' },
  { id: 'chapter_rooms', label: 'Chapter Rooms', description: 'Every chapter gets its own Room, named after it: Activity, Events, Members and Discussions on, the other Room features off. Its coordinators moderate it, and joining or leaving the chapter joins or leaves the Room. Chapter Rooms are private: they show in the Rooms list only to the chapter’s members, and the Room is reached from the chapter. Archiving a chapter keeps its Room and posts. Off: new chapters get no Room, and joining a chapter doesn’t change Rooms. Starts on.' },
  { id: 'chapter_auto_join', label: 'Chapter auto-join', description: 'When a member sets their place (or finishes sign-up with one), they join the most local chapter whose areas cover it: their city’s, else their state’s, else their country’s. A chapter that isn’t open yet is kept as a suggestion until it opens. They get a notice and can switch or leave in one click; leaving is never undone by a later move. Members who hide their location are never placed, and archived chapters never take anyone. Existing members aren’t moved: Admin has a read-only count of who would join. Starts off.' },
  { id: 'chapter_roles', label: 'Chapter leadership', description: 'Chapter leadership: four roles in each chapter, Chapter Producer (the chapter coordinator role), Events Producer, Outreach Producer and Challenge Producer, with titles you can rename in Admin, Chapters. Chapter members apply with a short note, their availability and the Chapter Leadership Agreement; only you approve or decline. Terms are 6 months with a reminder before they end, up to 2 people per role, and anyone can step down in one click. Off: the Chapter leadership panel and applications are hidden; coordinators stay as they are. Starts off.' },
  { id: 'chapter_leadership_calls', label: 'Chapter leadership calls', description: 'When a chapter reaches 15 active members (active in the last 90 days), its page says it is looking for a Chapter Producer, and its members get one notice. At 30, the Events, Outreach and Challenge Producer roles open the same way. One notice per threshold, ever. You can change both numbers in Admin, Chapters. Needs Chapter leadership on. Starts off.' },
  { id: 'chapter_elections', label: 'Chapter elections', description: 'Chapter leadership by election. Applications for a role stay open 7 days and you mark who is eligible. One eligible candidate gets the role; two are offered to co-produce, and if either declines, the chapter votes; three or more go to a vote. Voting lasts 7 days, is secret and is open to active chapter members whose accounts are at least 30 days old, candidates included. You confirm the result; a tie or fewer than 3 votes comes back to you. You can change these numbers in Admin, Chapters. Off: you pick among applicants. Needs Chapter leadership on. Starts off.' },
  { id: 'chapter_production_guide', label: 'Chapter production guide', description: 'A local production guide on each chapter\'s page: film office and permits, gear rental, labs, and locations and venues. Members of the chapter suggest entries; the chapter\'s Producers (or you) approve or decline them, and only approved entries show. The area of an entry shows only to signed-in members of the chapter. Off: the guide is hidden; nothing is deleted. Starts off.' },
  { id: 'chapter_venues', label: 'Chapter partner venues', description: 'Partner venue cards on each chapter\'s page: name, address, kind, notes and a contact link. The chapter\'s Events Producer and you keep them, and pick one to fill an event\'s location when making an event in the chapter\'s Room. Off: the cards are hidden; events keep their locations. Starts off.' },
  { id: 'chapter_challenges_vs', label: 'Chapter vs chapter challenges', description: 'You can mark a challenge inter-chapter. Each entry counts toward the entrant\'s most local chapter, fixed when they enter, and the challenge page shows a leaderboard by chapter: chapter names and counts only, never members\' names unless an entrant chose to show theirs. The chapter\'s Challenge Producer can take an entry out of the chapter\'s count or count it again. Off: no leaderboard; entries stay as they are. Starts off.' },
  { id: 'chapter_archive_ui', label: 'Chapter Archive and Restore', description: 'Archive and Restore in Admin › Chapters, in place of Remove. Archiving hides a chapter from members and keeps everything: its members, coordinators, Room, posts and events. An archived chapter shows as Archived with a Restore button, and restoring brings it back as it was. Only the Super Admin archives and restores, and each is in the Audit log. Off: Admin › Chapters shows Remove as before (which also only archives now). Starts off.' },
  { id: 'chapter_wall', label: 'Chapter wall', description: 'A chapter’s page gets its Room’s wall: posts, replies, reactions, photos and videos, and pinned posts, with the same reporting and moderation as any Room. Only the chapter’s members (and you) can post, reply or react there. Its coordinators moderate it and can pin posts. Visitors and members who haven’t joined see a short read-only preview when the chapter allows guest preview (Guest preview on, and the chapter ticked in Admin, Chapters), and otherwise a note to join. Every post, reply, reaction and edit on a chapter wall is in the Audit log. Off: the chapter page links to its Room as before, and anyone who can post in the Room can still post there. Starts off.' },
  { id: 'chapter_meetup_rhythm', label: 'Chapter monthly meetup', description: 'A repeating monthly meetup per chapter, for example the first Thursday at 7pm at a partner venue. The chapter\'s Events Producer (or you) sets it; each date becomes an ordinary event in the chapter\'s Room about 30 days ahead, with the usual RSVPs and who\'s coming, and members who said they\'re going get a reminder a day before. Off: no new dates are made; events already made stay. Starts off.' },
  { id: 'independent_crews', label: 'Indie crews', description: 'Standing teams of members who make projects and film challenges together. Members are listed by the role they take on in the crew; the Producer leads, a Co-lead has the same powers and a Guest joins for one project or challenge. Any member can ask to start a crew; it shows only once you approve it in Admin, Crews, which makes its private group. Each crew lists its members’ gear, its locations, resources and props, and a shared calendar. A crew types where it’s based, or works remotely; it has no chapter. Discover shows crews near a member (by the city on their profile, never device location) and crews looking for people like them. Off: only you see crews; nothing is deleted. Starts off.' },
  { id: 'ai_failover', label: 'Free AI switcher', description: 'The AI guides and the support helper ask the free AIs in the order set in Admin, AI guide (Google Gemini, Groq, Cloudflare Workers AI, OpenRouter’s free models), and move to the next when one is used up for the day. A used-up AI comes back when its free use resets. A paid AI answers only if you allow it there. Off: only the AI provider card’s provider answers, as before. Needs the Cloudflare data service. Starts off.' },
  // Guide Skills and Memory (Joey, Dec 3, 2026: keep the guide's skills and memory on our site, so switching AIs doesn't start from scratch). Each starts off.
  { id: 'guide_skills', label: 'Guide skills', description: 'Each AI guide can have up to 12 skills, set in Admin, AI guide (like “Finding crew” or “Festival tips”). They go with every answer the guide writes, whichever AI answers, so it leans on them. Off: the skills stay saved but aren’t sent. Needs the Cloudflare data service. Starts off.' },
  { id: 'guide_memory', label: 'Guide memory', description: 'An AI guide keeps up to 8 short notes about each member from that member’s own chats with it (their project, what they’re looking for), and reads them at the start of the next chat, whichever AI answers. Never health, money, family or anything private. Members see the notes on their chat with the guide and can clear them any time; they go with the chats and with the account. Off: no notes are kept or sent, and members can still see and clear old ones. Needs the Cloudflare data service. Starts off.' },
  { id: 'guest_preview', label: 'Guest preview', description: 'Lets visitors who aren\'t signed in look around a chapter\'s site, for each chapter you allow in Admin, Chapters. They can\'t post, comment, react, message or join a Space, and every join button takes them to the public site\'s sign-up. Starts off.' },
  { id: 'onboarding', label: 'Onboarding sign-ups', description: 'The sign-up card on the public front site saves each answer here, in Admin, Members, Onboarding, with an invite link and an Invite button for each person. While it’s off the card is refused and nothing is stored. Starts off.' },
  { id: 'invite_to_front_signup', label: 'Invite links open the main site’s sign-up', description: 'Invite links open the main site’s sign-up instead of the community’s invite page: theindiefilmcollective.org/r/ and a member’s code shows the main site with its sign-up card open and a short line saying who invited them (with their photo only when it’s on their public profile). The click is still counted, and when that person’s card is invited and they join, the member who shared the link gets the referral, as on Join. An unknown code opens the plain sign-up card. Needs Onboarding on, and the main site’s Invite welcome switch on (in its site.config.json). Off: invite links go to the community’s invite page as before. Starts off.' },
  { id: 'invite_request_credit', label: 'Invites count before launch', description: 'Each member’s invite tracking shows two numbers: Invited, the people who sent the sign-up card through their invite link, and Became members, the people who then created their account (the referral counted on joining, as before). A card counts once, as soon as it reaches the community, when its code is a live invite link and the card isn’t the member’s own. Members see only their own counts, never who; the Super Admin sees each inviter’s two counts in Admin, Billing. Requests are recorded even while this is off, so none are lost. Off: only the joined count shows, as before. Starts off.' },
  { id: 'green_rooms', label: 'Green Rooms', description: 'When someone becomes a member through a member’s invite link, that member gets one Room of their own, “<name>’s Green Room”, and everyone who joins through their link is added to it, with a note saying whose room it is and that they can leave any time. The inviter hosts it like any Room host. It uses the Application only type: other members see it and ask to join; the host approves or declines, and a Super Admin can always manage it (audited). Rooms lists them under Green Rooms. Turning it on gives members invited before their room at once. Starts off: while it’s off, no Green Room is made and they are hidden.' },
  // Free services (Joey, 2026-11-16). Each starts off and can only be switched on once its keys are saved in Admin, API keys.
  { id: 'turnstile', label: 'Cloudflare Turnstile', description: 'A quiet “I’m human” check on sign-up, sign-in, password reset, new posts and comments, against spam accounts and spam posts. Most people never see a puzzle. Messages, Lounge chat, applications and event submissions don’t ask. After one check a member can post for 30 minutes; the team doesn’t need it. Needs its keys in Admin, API keys; for sign-in, also switch on CAPTCHA protection in Supabase after this.' },
  { id: 'posthog', label: 'PostHog analytics', description: 'Which pages members use and where they drop off, and errors as they happen, in PostHog. No session recordings; typing and page text are never sent; members are counted by an id only, and browsers asking not to be tracked aren’t. Needs its project token in Admin, API keys.' },
  { id: 'web_analytics', label: 'Cloudflare Web Analytics', description: 'Simple visitor counts and top pages in Cloudflare, with no cookies and no banner. Lighter than PostHog: you can run either or both. Needs its site token in Admin, API keys.' },
  { id: 'realtime_video', label: 'Cloudflare Realtime video', description: 'Video for workshops and Lounge calls (Meetings) on Cloudflare Realtime instead of Zoom: pick it as the Meetings provider in Admin, Live. Free for the first 1,000 GB a month, then $0.05 per GB; the monthly cap in Admin, Live stops calls first. Needs its keys in Admin, API keys.' },
] as const;

/**
 * Kit modules (community-app/modules/<id>/module.json, KIT-001), merged in beside the switches above by `pnpm gen:modules`
 * (core/modules/manifests.generated.ts), so both Super Admin areas list them. Every one starts off. A test-only sample
 * ("sample": true) is a switch only while the tests run; everywhere else it doesn't exist.
 */
const KIT_SWITCHES = KIT_IN_BUILD;
export type { KitModuleId };
type SiteModuleId = (typeof SITE_MODULES)[number]['id'];
export const COMMUNITY_MODULES: readonly { id: SiteModuleId | KitModuleId; label: string; description: string }[] = [
  ...SITE_MODULES,
  ...KIT_SWITCHES.map(({ id, label, description }) => ({ id, label, description })),
];
/** Modules that start switched off until the Super Admin turns them on. */
// Demo content starts on in the preview only (not in tests, which switch it on themselves); off on the live site.
export const MODULES_OFF_BY_DEFAULT: ReadonlySet<string> = new Set(['signin_to_front_site', 'finish_signup_first', 'approve_after_signup', 'app_actors_studio', 'beta_rewards', 'quiet_online_dot', 'chat_icon_setting', 'handle_choice', 'member_notice_emails', 'member_levels_editor', 'near_me', 'messenger_chat_heads', 'messenger_group_calls', 'messenger_call_push', 'kindness_cards_split', 'feedback_card', 'teen_membership', 'teen_jurisdiction_rules', 'audition_tracker', 'casting_self_tapes', 'casting_open_window', 'casting_rules_sides', 'casting_fair_play', 'casting_review_room', 'front_door_v2', 'email_tracking', 'admin_card_v2', 'email_send_controls', 'email_insights', 'signup_card_edit', 'newsletter_subscribers_view', 'invite_only_join', 'collective_plus', 'beta_points', 'account_hibernation', 'member_actions', 'member_activity_page', 'link_hints', 'guided_tour', 'beta_builder_scorecard', 'feature_suggestions', 'bug_report_v2', 'profile_required', 'code_of_conduct', 'founding_member_badge', 'member_accent', 'member_themes', 'grouped_menu', 'fiscal_sponsorship', 'legal_policies', 'signin_passkeys', 'signin_apple', 'facebook_email_fallback', 'admin_in_profile_menu', 'view_as', 'lab_page_look', 'admin_overview_look', 'mobile_layout_v2', 'email_template_v2', 'chapters', 'chapter_gap_hints', 'chapter_auto_join', 'chapter_roles', 'chapter_leadership_calls', 'chapter_elections', 'chapter_production_guide', 'chapter_venues', 'chapter_challenges_vs', 'chapter_meetup_rhythm', 'chapter_archive_ui', 'chapter_wall', 'independent_crews', 'ai_failover', 'guide_skills', 'guide_memory', 'guest_preview', 'film_icons', 'events_one_line_filters', 'logo_hover', 'comment_reactions', 'online_dots', 'member_card_links', 'saved_everything', 'search_member_cards', 'message_member_search', 'messenger_notifications_help', 'member_score', 'badges', 'luminary_badge', 'role_colors', 'event_networking', 'engagement_tracker', 'onboarding', 'turnstile', 'posthog', 'realtime_video', 'web_analytics', 'newsletter', 'push_notifications', 'report_bug', 'member_card', 'profile_banner_v2', 'bug_screenshots', 'listing_archive', 'delete_notifications_messages', 'event_cards', 'cinematic_event_page', 'rough_cut_events', 'screening_film_details', 'docked_desktop_chat', 'chat_photos', 'message_reactions', 'read_receipts', 'project_details', 'staff_message_anyone', 'short_referral_links', 'invite_to_front_signup', 'invite_request_credit', 'green_rooms', 'collective_fellow', 'invite_page_welcome', 'copy_invite_link', 'group_production', 'group_learning', 'role_categories_v2', 'kindness_code_v2', ...KIT_SWITCHES.map((m) => m.id), ...(BACKEND !== 'supabase' && import.meta.env.MODE !== 'test' ? [] : ['demo_content'])]);
export type CommunityModuleId = SiteModuleId | KitModuleId;

/** Switches each Space has. */
export const SPACE_MODULES = [
  { id: 'activity', label: 'Activity', description: 'Posts and sharing in this Room.' },
  { id: 'events', label: 'Events', description: "This Room's events." },
  { id: 'members_list', label: 'Member list', description: 'Who belongs to this Room, for people allowed to see it.' },
  { id: 'discussions', label: 'Discussions', description: 'Titled threads in categories, for longer conversations.' },
  // Room features (Joey, Nov 29, 2026: "Can you do all of this", about the 8 he previewed). Each starts OFF in every Room.
  { id: 'welcome', label: 'Welcome', description: 'A welcome note and house rules pinned at the top of the Room by its moderators.' },
  { id: 'resources', label: 'Resources', description: "The Resource library's files and links that belong to this Room." },
  { id: 'rough_cuts', label: 'Rough Cuts', description: "Rough cuts shared by this Room's members, with the usual feedback." },
  { id: 'challenges', label: 'Challenges', description: 'Challenges the team puts in this Room.' },
  { id: 'casting_jobs', label: 'Casting & Jobs', description: "Open jobs in the departments this Room's moderators pick, and casting calls." },
  { id: 'live', label: 'Live', description: "This Room's live sessions, meetings and replays on a tab of their own." },
  { id: 'room_chat', label: 'Room Chat', description: "One group chat for this Room's members." },
  { id: 'showcase', label: 'Showcase', description: "Reels from this Room's members' profiles." },
] as const;
export type SpaceModuleId = (typeof SPACE_MODULES)[number]['id'];

/** The Room features (Nov 29): off in every Room until a Super Admin switches them on (a missing row means off). */
export const ROOM_FEATURE_IDS = ['welcome', 'resources', 'rough_cuts', 'challenges', 'casting_jobs', 'live', 'room_chat', 'showcase'] as const satisfies readonly SpaceModuleId[];
export type RoomFeatureId = (typeof ROOM_FEATURE_IDS)[number];
export const isRoomFeature = (id: SpaceModuleId): id is RoomFeatureId => (ROOM_FEATURE_IDS as readonly string[]).includes(id);
/** A Room switch with no saved setting: on for the first four, off for the Room features. */
export const spaceModuleDefault = (id: SpaceModuleId) => !isRoomFeature(id);

export interface SpaceSettings {
  name?: string;
  tagline?: string;
  description?: string;
  visibility?: SpaceVisibility;
  moderatorIds?: string[];
  cover?: MockStill;
  icon?: MockStill;
  /** Banner slides (Joey, 2026-11-12). */
  hero?: HeroSlider;
  /** Draw the Space picture over the banner (Joey, 2026-11-12). */
  showAvatar?: boolean;
  /** Room features (Nov 29): the Pinned Welcome, and the job departments for Casting & Jobs. */
  welcomeBody?: string | null;
  jobDepartments?: string[];
}

export type AuditArea = 'module' | 'space' | 'role' | 'event' | 'project' | 'member' | 'content' | 'site' | 'invite' | 'billing' | 'trash' | 'support' | 'operations' | 'access';

export interface AuditEntry {
  id: string;
  at: string;
  actorId: string;
  area: AuditArea;
  /** Plain-language summary, e.g. 'Turned off Events'. */
  summary: string;
  /** What it was changed from and to, when that helps. */
  detail?: string;
  /** The old and new values (milestone 7). */
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

interface AdminState {
  modules: Partial<Record<CommunityModuleId, boolean>>;
  spaceModules: Record<string, Partial<Record<SpaceModuleId, boolean>>>;
  spaceSettings: Record<string, SpaceSettings>;
  roles: RoleOverrides;
  audit: AuditEntry[];
  /** Spaces the super-admin created in this demo. */
  createdSpaces: Space[];
  /** Members added by the super-admin who haven't set up sign-in yet (Phase 2 emails them an invite). */
  invites: { memberId: string; email: string; invitedAt: string }[];
  /** Which tiers can use each module (defaults: DEFAULT_ACCESS). */
  moduleAccess: Partial<Record<AccessModuleId, AccessRule>>;
  /** What the Super Admin edited about each member level: name, Unlocks list, price (MOD-001). */
  levelEdits: LevelEdits;
  /** Pictures on the Home page that the super-admin changed (Joey, 2026-11-12). */
  homeImages: Partial<Record<string, MockStill>>;
  /** Slides on the site's banners (Home, Indie Film Lab page). Super Admins only. */
  siteHeroes: Partial<Record<string, HeroSlider>>;
}

const KEY = 'ifc-demo-admin-v1';
const empty = (): AdminState => ({ modules: {}, spaceModules: {}, spaceSettings: {}, roles: { custom: [], retired: [] }, audit: [], createdSpaces: [], invites: [], moduleAccess: {}, levelEdits: {}, homeImages: {}, siteHeroes: {} });

function load(): AdminState {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return { ...empty(), ...(JSON.parse(raw) as AdminState) };
  } catch { /* fall back to defaults */ }
  return empty();
}

let state = load();
applyRoleOverrides(state.roles);

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
}

let seq = 0;

/**
 * On the live site the switches are unknown until ModuleSync has read them, so every switch-controlled part counts as
 * off until then (code check M3): a switched-off feature never flashes into the menu, from defaults or from what this
 * browser saw last time. The preview's own switches are known at once.
 */
let modulesKnown = BACKEND !== 'supabase' && BACKEND !== 'cloudflare';

const switchOn = (id: CommunityModuleId): boolean => state.modules[id] ?? !MODULES_OFF_BY_DEFAULT.has(id);

export const adminStore = {
  /**
   * Whether a module counts as on in the app. While Grouped menu is on, a module in a group that's switched off counts
   * as off too (core/modules/groups.ts); its own switch keeps its setting (isModuleSwitchOn).
   */
  isModuleOn(id: CommunityModuleId): boolean {
    if (!modulesKnown) return false;
    if (!switchOn(id)) return false;
    // A feature counts as off while its parent is off (hierarchy.ts gateOf); its own setting is kept.
    const gate = gateOf(id);
    if (gate && !adminStore.isModuleOn(gate)) return false;
    return adminStore.groupAllows(id);
  },
  /**
   * Whether the module's group lets it run: false only while Grouped menu is on and the module's group is switched off.
   * True until the live site's switches are known, so it never turns anything off on a guess (services read it too:
   * core/services/config.ts).
   */
  groupAllows(id: CommunityModuleId): boolean {
    if (!modulesKnown) return true;
    const group = GROUP_OF_MODULE.get(id);
    return !group || !switchOn('grouped_menu') || switchOn(groupSwitchId(group));
  },
  /** The module's own switch, as the Super Admin set it, whatever its group (Admin, Modules shows and changes this). */
  isModuleSwitchOn(id: CommunityModuleId): boolean {
    return switchOn(id);
  },
  /** Whether the live site's switches have been read yet. */
  modulesReady(): boolean {
    return modulesKnown;
  },
  /** The live site's switches, as the database has them (src/features/account/ModuleSync.tsx). */
  replaceModules(switches: Partial<Record<CommunityModuleId, boolean>>) {
    state = { ...state, modules: { ...switches } };
    modulesKnown = true;
    save();
    syncRoleCategories();
  },
  /** The switches couldn't be read: go by what this browser last saw, or the defaults. */
  useLastKnownModules() {
    modulesKnown = true;
    syncRoleCategories();
  },
  setModule(id: CommunityModuleId, on: boolean) {
    state = { ...state, modules: { ...state.modules, [id]: on } };
    save();
    syncRoleCategories();
    if (id === 'member_levels_editor') wordsChanged();
  },
  isSpaceModuleOn(spaceId: string, id: SpaceModuleId): boolean {
    return state.spaceModules[spaceId]?.[id] ?? spaceModuleDefault(id);
  },
  setSpaceModule(spaceId: string, id: SpaceModuleId, on: boolean) {
    state = { ...state, spaceModules: { ...state.spaceModules, [spaceId]: { ...state.spaceModules[spaceId], [id]: on } } };
    save();
  },
  spaceSettings(spaceId: string): SpaceSettings {
    return state.spaceSettings[spaceId] ?? {};
  },
  setSpaceSettings(spaceId: string, settings: SpaceSettings) {
    state = { ...state, spaceSettings: { ...state.spaceSettings, [spaceId]: { ...state.spaceSettings[spaceId], ...settings } } };
    save();
  },
  roleOverrides(): RoleOverrides {
    return state.roles;
  },
  setRoleOverrides(roles: RoleOverrides) {
    state = { ...state, roles };
    applyRoleOverrides(roles);
    save();
  },
  addCustomRole(role: ProfessionalRole) {
    this.setRoleOverrides({ ...state.roles, custom: [...state.roles.custom, role] });
  },
  audit(): AuditEntry[] {
    return state.audit;
  },
  createdSpaces(): Space[] {
    return state.createdSpaces;
  },
  addSpace(space: Space) {
    state = { ...state, createdSpaces: [...state.createdSpaces, space] };
    save();
  },
  moduleAccess(id: AccessModuleId): AccessRule {
    return state.moduleAccess[id] ?? defaultAccess(id);
  },
  /** The live site's tier rules, as the data service has them (src/features/account/ModuleSync.tsx). */
  replaceModuleAccess(rules: Partial<Record<AccessModuleId, AccessRule>>) {
    state = { ...state, moduleAccess: { ...rules } };
    save();
  },
  setModuleAccess(id: AccessModuleId, rule: AccessRule) {
    state = { ...state, moduleAccess: { ...state.moduleAccess, [id]: rule } };
    save();
  },
  /** Every level's edits as saved, whatever the switch says (levelWords.ts reads them only while it is on). */
  levelEdits(): LevelEdits {
    return state.levelEdits;
  },
  /** The live site's level names, lists and prices, as the data service has them (ModuleSync). */
  replaceLevelEdits(edits: LevelEdits) {
    state = { ...state, levelEdits: { ...edits } };
    save();
    wordsChanged();
  },
  setLevelEdit(id: LevelWordId, edit: Partial<LevelEdit>) {
    const old = state.levelEdits[id] ?? { name: null, unlocks: null, priceCents: null };
    state = { ...state, levelEdits: { ...state.levelEdits, [id]: { ...old, ...edit } } };
    save();
    wordsChanged();
  },
  invites() {
    return state.invites;
  },
  homeImage(slot: string): MockStill | undefined {
    return state.homeImages[slot];
  },
  setHomeImage(slot: string, image: MockStill) {
    state = { ...state, homeImages: { ...state.homeImages, [slot]: image } };
    save();
  },
  siteHero(slot: string): HeroSlider | undefined {
    return state.siteHeroes[slot];
  },
  setSiteHero(slot: string, hero: HeroSlider) {
    state = { ...state, siteHeroes: { ...state.siteHeroes, [slot]: hero } };
    save();
  },
  addInvite(memberId: string, email: string) {
    state = { ...state, invites: [...state.invites, { memberId, email, invitedAt: new Date().toISOString() }] };
    save();
  },
  log(entry: Omit<AuditEntry, 'id' | 'at'>) {
    const full: AuditEntry = { ...entry, id: `audit-${Date.now().toString(36)}-${++seq}`, at: new Date().toISOString() };
    state = { ...state, audit: [...state.audit, full] };
    save();
    return full;
  },
  reset() {
    state = empty();
    applyRoleOverrides(state.roles);
    syncRoleCategories();
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};

/**
 * ROLES-002: the five role categories behind role_categories_v2 are in the live role lists only while it counts as on
 * (its own switch and its parent); called whenever the switches change. Off (the default, and until the live site's
 * switches are read), the lists are exactly as before.
 */
function syncRoleCategories() {
  applyRoleCategoriesV2(adminStore.isModuleOn('role_categories_v2'));
}
syncRoleCategories();

/** Spaces as the community sees them: seed data plus created Spaces, with the super-admin's settings applied. */
/** Level names, lists and prices count only while the Member levels editor is on; off, everything is the built-in wording. */
levelEditsFrom(() => (adminStore.isModuleOn('member_levels_editor') ? state.levelEdits : {}));

export const spaceStore = {
  /** Every Space on show: Spaces in the trash are left out (milestone 7). */
  all(): Space[] {
    return this.withTrashed().filter((s) => !trashedStore.has('space', s.id));
  },
  /** Including Spaces in the trash, for the Trash list. */
  withTrashed(): Space[] {
    const demo = adminStore.isModuleOn('demo_content') ? DEMO_SPACES : [];
    return [...seedSpaces, ...adminStore.createdSpaces(), ...demo].map((s) => ({ ...s, ...stripUndefined(adminStore.spaceSettings(s.id)) }));
  },
  byId(id: string): Space | undefined {
    return this.all().find((s) => s.id === id);
  },
  bySlug(slug: string): Space | undefined {
    return this.all().find((s) => s.slug === slug);
  },
};

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// Collective+ names follow the collective_plus switch (core/membership/tiers.ts).
