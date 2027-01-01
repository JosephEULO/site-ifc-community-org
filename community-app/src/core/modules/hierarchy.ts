/**
 * The module hierarchy (owner-approved, Dec 13, 2026). Labels only: no switch id changes, no data migration.
 *
 *   core      always on, no switch (sign-in, profiles, feed, Spaces, guides, Admin); listed for completeness
 *   module    a big feature area with its own switch
 *   feature   a smaller switch inside a module or a core area (parent); it only matters while its parent is on
 *   connector an outside service that needs keys or settings (Apple, Turnstile, PostHog, Brevo, OneSignal...)
 *   app       a satellite site run from here (the front site, festivals, member cards, Studio, IndieMDb, the Actors Studio);
 *             off refuses its calls
 *   lab       experiments and new looks; off until a Super Admin tries them
 *
 * Each entry gets a short display code: the level's letter and the id, e.g. M-ROUGH-CUTS, F-CHAT-PHOTOS, C-TURNSTILE.
 * The `Record<CommunityModuleId, …>` type makes a new switch without a level a type error; catalog.sync.test.ts checks
 * that every parent exists.
 */
import type { CommunityModuleId, KitModuleId } from '../api/adminStore';
import { KIT_MANIFESTS } from './kit';

export type ModuleLevel = 'core' | 'module' | 'feature' | 'connector' | 'app' | 'lab';
export const LEVELS: readonly ModuleLevel[] = ['core', 'module', 'feature', 'connector', 'app', 'lab'];
const LETTER: Record<ModuleLevel, string> = { core: 'K', module: 'M', feature: 'F', connector: 'C', app: 'A', lab: 'L' };
export const moduleCode = (level: ModuleLevel, id: string) => `${LETTER[level]}-${id.replace(/^core_/, '').toUpperCase().replace(/_/g, '-')}`;

/** Always-on areas (no switch). Features may hang under them. */
export const CORE_AREAS = [
  { id: 'core_signin', label: 'Sign-in', description: 'Emailed codes, Google and Facebook, sessions and sign-out.' },
  { id: 'core_profiles', label: 'Profiles and accounts', description: 'Member profiles, handles, settings and your data.' },
  { id: 'core_feed', label: 'Home feed', description: 'Posts, comments, reactions and moderation.' },
  { id: 'core_spaces', label: 'Spaces', description: 'The Lounge, Rooms and the Lab, with their members.' },
  { id: 'core_guides', label: 'Guides', description: 'The community’s AI guides and their chats.' },
  { id: 'core_admin', label: 'Admin', description: 'The Super Admin and moderator tools.' },
] as const;
export type CoreAreaId = (typeof CORE_AREAS)[number]['id'];

type Entry = { level: Exclude<ModuleLevel, 'core'>; parent?: CommunityModuleId | CoreAreaId };
const m = (): Entry => ({ level: 'module' });
/** A kit module, with its module.json parent when it names one (a module of its own that still turns off with it). */
const km = (parent: CommunityModuleId | CoreAreaId | null): Entry => ({ level: 'module', ...(parent ? { parent } : {}) });
const f = (parent: CommunityModuleId | CoreAreaId): Entry => ({ level: 'feature', parent });
const c = (parent?: CommunityModuleId | CoreAreaId): Entry => ({ level: 'connector', ...(parent ? { parent } : {}) });
const a = (): Entry => ({ level: 'app' });
const l = (parent?: CommunityModuleId | CoreAreaId): Entry => ({ level: 'lab', ...(parent ? { parent } : {}) });

export const HIERARCHY: Record<CommunityModuleId, Entry> = {
  // Modules
  lab_applications: m(), members: m(), events: m(), projects: m(), talent: m(), discovery: m(), polls: m(), resources: m(),
  messages: m(), lounge_chat: m(), casting: m(), jobs: m(), rough_cuts: m(), screening: m(), live: m(), fiscal_sponsorship: m(),
  distributor_report_card: m(), challenges: m(), connections: m(), languages: m(), member_perks: m(), member_score: m(),
  badges: m(), chapters: m(), independent_crews: m(), onboarding: m(), legal_policies: m(), member_card: m(), report_bug: m(),
  // Features
  member_location: f('members'), role_colors: f('members'), role_categories_v2: f('core_profiles'), member_accent: f('core_profiles'), member_themes: f('core_profiles'), profile_banner_v2: f('core_profiles'), online_dots: f('members'),
  member_card_links: f('members'), search_member_cards: f('members'), short_referral_links: f('onboarding'), invite_page_welcome: f('core_profiles'), copy_invite_link: f('core_profiles'), founding_member_badge: f('core_profiles'),
  invite_to_front_signup: f('onboarding'), invite_request_credit: f('onboarding'),
  account_hibernation: m(),
  member_actions: m(),
  email_send_controls: f('onboarding'), // also needs admin_card_v2 (checked by its routes and screens)
  email_insights: f('onboarding'), // also needs email_tracking (checked by its routes, job and screens)
  member_activity_page: m(),
  link_hints: m(),
  guided_tour: m(),
  beta_builder_scorecard: m(),
  beta_points: f('beta_builder_scorecard'),
  beta_rewards: f('beta_builder_scorecard'),
  invite_only_join: f('onboarding'),
  signin_to_front_site: f('onboarding'),
  finish_signup_first: f('onboarding'),
  approve_after_signup: f('onboarding'), // also needs finish_signup_first (checked by the data service)
  front_door_v2: f('onboarding'),
  email_tracking: f('onboarding'),
  admin_card_v2: f('onboarding'),
  signup_card_edit: f('onboarding'),
  collective_plus: m(),
  teen_membership: m(), teen_jurisdiction_rules: f('teen_membership'),
  feature_suggestions: m(),
  feedback_card: m(),
  bug_report_v2: f('report_bug'),
  profile_required: f('core_profiles'),
  handle_choice: f('core_profiles'), quiet_online_dot: f('core_profiles'), chat_icon_setting: f('messages'), member_notice_emails: f('core_profiles'),
  code_of_conduct: m(), kindness_code_v2: f('code_of_conduct'), kindness_cards_split: f('code_of_conduct'),
  member_projects: f('projects'), project_details: f('projects'), listing_archive: f('jobs'), job_images: f('jobs'),
  casting_self_tapes: f('casting'), casting_open_window: f('casting'), casting_rules_sides: f('casting'), casting_fair_play: f('casting'), casting_review_room: f('casting'), audition_tracker: f('casting'),
  screening_film_details: f('screening'), rough_cut_events: f('rough_cuts'), luminary_badge: f('badges'), collective_fellow: f('badges'), green_rooms: f('core_spaces'),
  event_networking: f('events'), engagement_tracker: f('events'), newsletter_signup: f('newsletter'),
  comment_reactions: f('core_feed'), saved_everything: f('core_profiles'),
  message_member_search: f('messages'), delete_notifications_messages: f('messages'), docked_desktop_chat: f('messages'), messenger_chat_heads: f('messages'),
  near_me: m(),
  messenger_call_push: f('messages'), // also needs messenger_chat_heads and push_notifications (checked on the data service)
  messenger_group_calls: f('messages'), // also needs messenger_chat_heads (checked by its routes and screens); a parent must be a module
  chat_photos: f('messages'), message_reactions: f('messages'), read_receipts: f('messages'),
  messenger_notifications_help: f('messages'), staff_message_anyone: f('messages'), bug_screenshots: f('report_bug'),
  signin_passkeys: f('core_signin'), signin_linking: f('core_signin'), facebook_email_fallback: f('core_signin'),
  demo_content: f('core_admin'), newsletter_subscribers_view: f('core_admin'), admin_in_profile_menu: f('core_admin'), view_as: f('core_admin'), member_levels_editor: f('core_admin'),
  guide_skills: f('core_guides'), guide_memory: f('core_guides'), chapter_directory: f('chapters'), chapter_gap_hints: f('chapters'), chapter_rooms: f('chapters'), chapter_auto_join: f('chapters'), chapter_roles: f('chapters'), chapter_leadership_calls: f('chapters'), chapter_elections: f('chapters'), chapter_production_guide: f('chapters'), chapter_venues: f('chapters'), chapter_challenges_vs: f('chapters'), chapter_meetup_rhythm: f('chapters'), chapter_archive_ui: f('chapters'), chapter_wall: f('chapters'),
  // The menu group switches only matter while Grouped menu is on.
  group_everyday: f('grouped_menu'), group_people: f('grouped_menu'), group_rooms_events: f('grouped_menu'),
  group_work: f('grouped_menu'), group_showcase: f('grouped_menu'), group_learn: f('grouped_menu'), group_you: f('grouped_menu'),
  group_staff: f('grouped_menu'), group_signin: f('grouped_menu'), group_outreach: f('grouped_menu'),
  // Connectors: outside services with keys or settings
  signin_apple: c('core_signin'), turnstile: c('core_signin'), posthog: c(), web_analytics: c(), realtime_video: c('live'),
  ai_failover: c('core_guides'), newsletter: c(), push_notifications: c(),
  // Apps: satellite sites
  front_site: a(), app_festivals: a(), app_member_cards: a(), app_studio: a(), app_indiemdb: a(), app_actors_studio: a(),
  // Lab: experiments and new looks
  grouped_menu: l(), lab_page_look: l(), admin_overview_look: l(), mobile_layout_v2: l(), email_template_v2: l(), film_icons: l(), logo_hover: l(),
  cinematic_event_page: l('events'), event_cards: l('events'), events_one_line_filters: l('events'), guest_preview: l(),
  group_production: f('grouped_menu'), group_learning: f('grouped_menu'),
  // Kit modules (modules/<id>/module.json): a module, or a feature under its parent. A kit module that names a parent keeps
  // it (SWITCH-CHAIN-001, Dec 30), so gateOf hides it while that parent is off, like a feature; adminStore.isModuleOn
  // follows gateOf up the whole chain, and the data service's kitModuleOn walks the same chain.
  ...(Object.fromEntries(KIT_MANIFESTS.map((k) => [k.id, k.kind === 'feature' ? f(k.parent as CommunityModuleId | CoreAreaId) : km(k.parent as CommunityModuleId | CoreAreaId | null)])) as Record<KitModuleId, Entry>),
};

/**
 * The switch whose OFF really turns this one off (Dec 13, owner: "parent off really turns the children off"): its parent,
 * when the parent is a switch. Core areas are never off, so features under them follow only their own switch. Not the
 * menu group switches: Grouped menu already decides whether they apply (groups.ts), and gating them on it would switch
 * every module in a group off. The child's own stored setting is never changed; turning the parent back on restores it.
 */
export function gateOf(id: CommunityModuleId): CommunityModuleId | null {
  const parent = HIERARCHY[id]?.parent;
  if (!parent || parent.startsWith('core_') || parent === 'grouped_menu') return null;
  return parent as CommunityModuleId;
}
