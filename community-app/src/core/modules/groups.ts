/**
 * Grouped menu (Joey, 2026-11-28: "Devise a way to group related modules and organize the related menu items"; he picked
 * option B, then "Can we use option A for mobile and option b for desktop"). One list of groups drives Admin > Modules
 * and the Studio side menu, so a module never sits in one group in the menu and another in Admin.
 *
 *   MODULE_GROUPS      - option B: the groups in Admin > Modules, each with its own switch (`group_<id>`). Also the
 *                        Studio side menu on computers (lg and up), with the same headings.
 *   PHONE_MENU_GROUPS  - option A: five headings for the phone menu (the tab bar's More sheet, under lg), each one or two
 *                        of the groups above merged. Only the menu changes; the switches are the same.
 *
 * Everything here only applies while the grouped_menu switch is on (it starts off). A group switched off makes every
 * module switch in it count as off in the app (adminStore.isModuleOn), while each switch keeps its own setting, so the
 * group comes back exactly as it was. Pages with no switch (Home, the Lounge, Rooms, the Lab, Saved, Help, Admin) stay.
 * A module or page not listed here still shows, in "More", so switching a new module on never hides it.
 */
import type { CommunityModuleId } from '../api/adminStore';
import { KIT_IN_BUILD } from './kit';

export type ModuleGroupId = 'everyday' | 'people' | 'rooms_events' | 'work' | 'showcase' | 'learn' | 'you' | 'staff' | 'signin' | 'outreach' | 'production' | 'learning';

export interface ModuleGroup {
  id: ModuleGroupId;
  /** English name; screens translate it (admin: ModulesPanel.groups.<id>, studio: Groups.<id>). */
  label: string;
  /** The switches in this group, in Admin's order. */
  moduleIds: CommunityModuleId[];
  /** The Studio menu items in this group, in the menu's order (empty: no menu pages, Admin only). */
  menuIds: string[];
  /** The menu's heading: null for the top of the menu, which has none. */
  menuLabel?: string | null;
}

/** The group's own switch: a row in community_modules like any module, so the live site keeps it (missing row: on). */
export const groupSwitchId = (id: ModuleGroupId) => `group_${id}` as CommunityModuleId;

/**
 * Kit modules (modules/<id>/module.json, KIT-001) go in the group their manifest names, after the group's own switches.
 * A test-only sample is in its group only while the tests run (like its switch, adminStore COMMUNITY_MODULES).
 */
const kitIn = (group: ModuleGroupId): CommunityModuleId[] =>
  KIT_IN_BUILD.filter((m) => m.group === group).map((m) => m.id);

const SITE_GROUPS: readonly ModuleGroup[] = [
  { id: 'everyday', label: 'Everyday', menuLabel: null,
    moduleIds: ['discovery', 'near_me', 'messages', 'message_member_search', 'messenger_notifications_help', 'delete_notifications_messages', 'lounge_chat', 'polls', 'comment_reactions', 'docked_desktop_chat', 'messenger_chat_heads', 'messenger_group_calls', 'messenger_call_push', 'chat_icon_setting', 'member_notice_emails', 'chat_photos', 'message_reactions', 'read_receipts'],
    menuIds: ['feed', 'lounge', 'discover', 'near-me'] },
  { id: 'people', label: 'People',
    moduleIds: ['members', 'member_location', 'member_card_links', 'search_member_cards', 'online_dots', 'quiet_online_dot', 'talent', 'independent_crews', 'connections', 'role_colors', 'badges', 'luminary_badge', 'collective_fellow', 'founding_member_badge', 'member_score'],
    menuIds: ['members', 'actors', 'above-the-line', 'below-the-line', 'talent', 'crews', 'connections'] },
  { id: 'rooms_events', label: 'Meetups',
    moduleIds: ['events', 'events_one_line_filters', 'event_cards', 'cinematic_event_page', 'event_networking', 'engagement_tracker', 'live', 'realtime_video', 'chapters', 'chapter_directory', 'chapter_gap_hints', 'chapter_rooms', 'chapter_auto_join', 'chapter_roles', 'chapter_leadership_calls', 'chapter_elections', 'chapter_production_guide', 'chapter_venues', 'chapter_challenges_vs', 'chapter_meetup_rhythm', 'chapter_archive_ui', 'chapter_wall', 'guest_preview', 'green_rooms'],
    menuIds: ['spaces', 'events', 'chapters'] },
  { id: 'work', label: 'Gigs',
    moduleIds: ['projects', 'member_projects', 'project_details', 'casting', 'casting_self_tapes', 'casting_open_window', 'casting_rules_sides', 'casting_fair_play', 'casting_review_room', 'audition_tracker', 'jobs', 'job_images', 'listing_archive', 'fiscal_sponsorship'],
    menuIds: ['projects', 'casting', 'jobs', 'fiscal'] },
  { id: 'showcase', label: 'Showcase',
    moduleIds: ['screening', 'screening_film_details', 'rough_cuts', 'rough_cut_events', 'challenges'],
    menuIds: ['screening', 'rough-cuts', 'challenges'] },
  { id: 'learn', label: 'Level-Up',
    moduleIds: ['lab_applications', 'lab_page_look', 'film_icons', 'logo_hover', 'resources', 'distributor_report_card'],
    menuIds: ['lab', 'resources'] },
  { id: 'you', label: 'You',
    moduleIds: ['link_hints', 'guided_tour', 'beta_builder_scorecard', 'beta_points', 'beta_rewards', 'collective_plus', 'feature_suggestions', 'feedback_card', 'bug_report_v2', 'profile_required', 'handle_choice', 'saved_everything', 'member_perks', 'member_card', 'profile_banner_v2', 'report_bug', 'bug_screenshots', 'push_notifications', 'languages', 'member_accent', 'role_categories_v2', 'member_themes'],
    menuIds: ['saved', 'perks', 'help', 'report-bug', 'ideas'] },
  { id: 'staff', label: 'Staff & site', menuLabel: 'Staff',
    moduleIds: ['account_hibernation', 'member_actions', 'member_activity_page', 'staff_message_anyone', 'admin_in_profile_menu', 'admin_overview_look', 'mobile_layout_v2', 'view_as', 'member_levels_editor', 'front_site', 'app_festivals', 'app_member_cards', 'app_studio', 'app_indiemdb', 'app_actors_studio', 'ai_failover', 'guide_skills', 'guide_memory', 'demo_content'],
    menuIds: ['moderation', 'support', 'feedback', 'admin'] },
  { id: 'signin', label: 'Sign-in & safety',
    moduleIds: ['code_of_conduct', 'kindness_code_v2', 'kindness_cards_split', 'teen_membership', 'teen_jurisdiction_rules', 'signin_passkeys', 'signin_apple', 'signin_linking', 'facebook_email_fallback', 'turnstile', 'legal_policies'],
    menuIds: [] },
  { id: 'outreach', label: 'Outreach & analytics',
    moduleIds: ['newsletter', 'newsletter_signup', 'newsletter_subscribers_view', 'email_template_v2', 'onboarding', 'invite_only_join', 'signin_to_front_site', 'finish_signup_first', 'approve_after_signup', 'front_door_v2', 'email_tracking', 'admin_card_v2', 'email_send_controls', 'email_insights', 'signup_card_edit', 'short_referral_links', 'invite_page_welcome', 'copy_invite_link', 'invite_to_front_signup', 'invite_request_credit', 'posthog', 'web_analytics'],
    menuIds: [] },
  // The groups for the new modules (KIT-001, Dec 18, 2026). Empty until their modules arrive; no menu pages yet, so the
  // menus are unchanged. A module's pages join a group's menu when it adds them here.
  { id: 'production', label: 'Production', moduleIds: [], menuIds: [] },
  { id: 'learning', label: 'Learning', moduleIds: [], menuIds: [] },
];

export const MODULE_GROUPS: readonly ModuleGroup[] = SITE_GROUPS.map((g) => ({ ...g, moduleIds: [...g.moduleIds, ...kitIn(g.id)] }));

export const GROUP_SWITCH_IDS: readonly CommunityModuleId[] = MODULE_GROUPS.map((g) => groupSwitchId(g.id));

/** Which group each module switch is in. grouped_menu and the group switches themselves are in none. */
export const GROUP_OF_MODULE: ReadonlyMap<string, ModuleGroupId> = new Map(MODULE_GROUPS.flatMap((g) => g.moduleIds.map((m) => [m, g.id] as const)));

export interface MenuGroupDef { id: string; label: string | null; menuIds: string[] }

/** Option B, computers: the same groups as Admin, in the same order, each with a heading (the top one has none). */
export const DESKTOP_MENU_GROUPS: readonly MenuGroupDef[] = MODULE_GROUPS.filter((g) => g.menuIds.length > 0)
  .map((g) => ({ id: g.id, label: g.menuLabel === undefined ? g.label : g.menuLabel, menuIds: g.menuIds }));

const menuOf = (...ids: ModuleGroupId[]) => ids.flatMap((id) => MODULE_GROUPS.find((g) => g.id === id)!.menuIds);

/** Option A, phones: five headings, so the More sheet stays short. */
export const PHONE_MENU_GROUPS: readonly MenuGroupDef[] = [
  { id: 'everyday', label: null, menuIds: menuOf('everyday') },
  { id: 'community', label: 'Community', menuIds: ['members', 'actors', 'above-the-line', 'below-the-line', 'crews', 'connections', 'spaces', 'events', 'chapters'] },
  { id: 'make', label: 'Make & Gigs', menuIds: ['projects', 'casting', 'jobs', 'talent', 'challenges', 'screening', 'rough-cuts', 'fiscal'] },
  { id: 'learn', label: 'Level-Up', menuIds: menuOf('learn') },
  { id: 'you', label: 'You', menuIds: menuOf('you') },
  { id: 'staff', label: 'Staff', menuIds: menuOf('staff') },
];

/** Menu pages with no switch of their own: always in the menu, whatever their group's switch (Admin lists them). */
export const ALWAYS_IN_MENU: readonly string[] = ['feed', 'lounge', 'spaces', 'lab', 'saved', 'help', 'admin'];
