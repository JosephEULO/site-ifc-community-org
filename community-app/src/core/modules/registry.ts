/**
 * Feature registry. Each module declares its navigation entry and who can see it.
 * Modules with a `switchId` can be turned off community-wide by the super-admin (Admin, Modules);
 * that hides them without deleting their data. Home, Spaces, the Lab and Admin are always on.
 */
import type { Viewer } from '../types';
import { canAccessAdmin, canModerate, isSuperAdmin } from '../permissions';
import { adminStore, type CommunityModuleId } from '../api/adminStore';
import { canReviewReports } from '../api/mockApi';
import { chapterModuleOn, type Chapter } from '../chapters/types';

export type IconName = 'home' | 'spaces' | 'lounge' | 'lab' | 'members' | 'projects' | 'events' | 'talent' | 'messages' | 'moderation' | 'admin' | 'help' | 'support' | 'search' | 'saved' | 'discover' | 'resources' | 'casting' | 'jobs' | 'screening' | 'challenges' | 'roughcuts' | 'heart' | 'masks' | 'chair' | 'gear' | 'spark' | 'link' | 'bug' | 'pin';

export interface FeatureModule {
  id: string;
  label: string;
  path: string;
  icon: IconName;
  enabled: boolean;
  /** Shown in the mobile tab bar (max five). */
  mobileTab?: boolean;
  /** A shorter name for the mobile tab bar, so every tab fits on one line (Joey, 2026-11-12). */
  shortLabel?: string;
  status: 'live-demo' | 'coming-soon';
  visibleTo?: (viewer: Viewer) => boolean;
  /** The super-admin switch that controls this module, if any. */
  switchId?: CommunityModuleId;
  /** Who still sees it while switched off, to set it up (the Super Admin for modules that start off). */
  previewWhenOff?: (viewer: Viewer) => boolean;
}

export const featureModules: FeatureModule[] = [
  { id: 'feed', label: 'Home', path: '/', icon: 'home', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'discover', switchId: 'discovery', label: 'Discover', path: '/discover', icon: 'discover', enabled: true, mobileTab: true, status: 'live-demo' },
  // Near Me (owner, Dec 23, 2026): people, projects, events, gigs and opportunities near you. Starts off; members only.
  { id: 'near-me', switchId: 'near_me', label: 'Near Me', path: '/near-me', icon: 'pin', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member), previewWhenOff: isSuperAdmin },
  { id: 'spaces', label: 'Rooms', path: '/spaces', icon: 'spaces', enabled: true, status: 'live-demo' },
  // The community's open Space, pinned to the menu above Indie Film Lab (Joey, 2026-11-11).
  { id: 'lounge', label: 'Lounge', path: '/spaces/lounge', icon: 'lounge', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'lab', label: 'Indie Film Lab', shortLabel: 'Lab', path: '/lab', icon: 'lab', enabled: true, status: 'live-demo' },
  { id: 'members', switchId: 'members', label: 'Members', path: '/members', icon: 'members', enabled: true, status: 'live-demo' },
  { id: 'projects', switchId: 'projects', label: 'Projects', path: '/projects', icon: 'projects', enabled: true, status: 'live-demo' },
  // Its own module since Builder 3's Challenges (2026-11-16); the Super Admin also sees it while it's off, to set it up.
  { id: 'challenges', switchId: 'challenges', label: 'Challenges', path: '/challenges', icon: 'challenges', enabled: true, status: 'live-demo', previewWhenOff: isSuperAdmin },
  { id: 'casting', switchId: 'casting', label: 'Casting calls', path: '/casting', icon: 'casting', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member) },
  { id: 'jobs', switchId: 'jobs', label: 'Job board', path: '/jobs', icon: 'jobs', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member) },
  { id: 'screening', switchId: 'screening', label: 'Screening room', path: '/screening', icon: 'screening', enabled: true, status: 'live-demo' },
  { id: 'rough-cuts', switchId: 'rough_cuts', label: 'Rough Cuts', path: '/rough-cuts', icon: 'roughcuts', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member) },
  { id: 'events', switchId: 'events', label: 'Events', path: '/events', icon: 'events', enabled: true, status: 'live-demo' },
  // Chapters (Joey, Nov 18): local chapters of the one Collective. Starts off; the Super Admin sees it to set it up.
  { id: 'chapters', switchId: 'chapters', label: 'Chapters', path: '/chapters', icon: 'spaces', enabled: true, status: 'live-demo', previewWhenOff: isSuperAdmin },
  // Independent Crews (Joey, Dec 2, 2026): members only; starts off, and the Super Admin sees it while it's off, to set it up.
  { id: 'crews', switchId: 'independent_crews', label: 'Crews', path: '/crews', icon: 'talent', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member), previewWhenOff: isSuperAdmin },
  // One page with Actors and Crew tabs (Joey, 2026-11-13: "cast" means people already picked for roles).
  { id: 'talent', switchId: 'talent', label: 'Actors & Crew', path: '/talent', icon: 'talent', enabled: true, status: 'live-demo' },
  { id: 'resources', switchId: 'resources', label: 'Resources', path: '/resources', icon: 'resources', enabled: true, status: 'live-demo' },
  // Starts switched off until the nonprofit status is approved; the Super Admin sees it to set it up (Joey, 2026-11-16).
  { id: 'fiscal', switchId: 'fiscal_sponsorship', label: 'Fiscal Sponsorship', path: '/fiscal-sponsorship', icon: 'heart', enabled: true, status: 'live-demo', previewWhenOff: isSuperAdmin },
  // Member perks (Builder 3, 2026-11-16): members only; the Super Admin also sees it while it's off, to set it up.
  { id: 'perks', switchId: 'member_perks', label: 'Member perks', path: '/perks', icon: 'spark', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member), previewWhenOff: isSuperAdmin },
  // Connections (Builder 2, 2026-11-16): members only; a badge in the Studio menu counts requests waiting for you.
  { id: 'connections', switchId: 'connections', label: 'Connections', path: '/connections', icon: 'link', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member) },
  { id: 'messages', switchId: 'messages', label: 'Messages', path: '/messages', icon: 'messages', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member) },
  // Community moderators, Space moderators and Super Admins (milestone 3).
  { id: 'moderation', label: 'Moderation', path: '/moderation', icon: 'moderation', enabled: true, status: 'live-demo', visibleTo: canReviewReports },
  { id: 'support', label: 'Support inbox', path: '/support', icon: 'support', enabled: true, status: 'live-demo', visibleTo: canModerate },
  { id: 'search', label: 'Search', path: '/search', icon: 'search', enabled: true, status: 'live-demo' },
  { id: 'saved', label: 'Saved', path: '/saved', icon: 'saved', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member) },
  { id: 'help', label: 'Help', path: '/help', icon: 'help', enabled: true, status: 'live-demo' },
  // Report a Bug (Joey, 2026-11-28): signed-in members only; starts off, and the Super Admin sees it while it's off, to try it.
  { id: 'report-bug', switchId: 'report_bug', label: 'Report a Bug', path: '/report-bug', icon: 'bug', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member), previewWhenOff: isSuperAdmin },
  // Suggest a Feature (owner, Dec 2026): the ideas board; starts off, and the Super Admin sees it while it's off, to try it.
  { id: 'ideas', switchId: 'feature_suggestions', label: 'Suggest a Feature', path: '/ideas', icon: 'spark', enabled: true, status: 'live-demo', visibleTo: (v) => Boolean(v.member), previewWhenOff: isSuperAdmin },
  // Feedback triage (owner, Dec 2026): the team's list of bug reports and ideas, while either new form is on.
  { id: 'feedback', label: 'Feedback', path: '/feedback', icon: 'bug', enabled: true, status: 'live-demo',
    visibleTo: (v) => canModerate(v) && ((adminStore.isModuleOn('report_bug') && adminStore.isModuleOn('bug_report_v2')) || adminStore.isModuleOn('feature_suggestions') || adminStore.isModuleOn('feedback_card')) },
  { id: 'admin', label: 'Admin', path: '/admin', icon: 'admin', enabled: true, status: 'live-demo', visibleTo: canAccessAdmin },
];

/** The menu item for a page: the one whose address matches it most closely, so the Lounge isn't also marked as Spaces. */
export function activeModuleId(pathname: string, modules: FeatureModule[]): string | undefined {
  const matches = modules.filter((m) => (m.path === '/' ? pathname === '/' : pathname === m.path || pathname.startsWith(`${m.path}/`)));
  return matches.sort((a, b) => b.path.length - a.path.length)[0]?.id;
}

/**
 * The menu for this viewer. On a chapter's site (Chapters, Nov 20), a page also needs the chapter's own switch: the
 * community switch and the chapter's both on. Rough Cuts and Challenges link to the festival site instead.
 */
export function visibleModules(viewer: Viewer, chapter?: Pick<Chapter, 'modules'> | null): FeatureModule[] {
  return featureModules.filter((m) => m.enabled && (!m.switchId || adminStore.isModuleOn(m.switchId) || Boolean(m.previewWhenOff?.(viewer))) && (m.visibleTo ? m.visibleTo(viewer) : true)
    && (!chapter || (chapterModuleOn(chapter, m.id) && !FESTIVAL_MODULES.has(m.id))));
}

/**
 * Joey (2026-11-27): "What about moving the Super Admin Panel to my profile menu". While the admin_in_profile_menu switch
 * is on, a Super Admin finds Admin in the menu under their photo instead of the main menu. Who can open Admin is unchanged
 * (canAccessAdmin); this only moves the link, and only for people who can open it.
 */
export function adminInProfileMenu(viewer: Viewer): boolean {
  return canAccessAdmin(viewer) && adminStore.isModuleOn('admin_in_profile_menu');
}

/**
 * The main menu's entries (sidebar and the phone tab bar's More sheet): visibleModules, minus Admin while it sits in the
 * profile menu. `profileMenuShowsAdmin` is false where the header has no menu with the Admin link (the preview's
 * account switcher outside the Studio layout), so Admin is never left without a way in.
 */
export function menuModules(viewer: Viewer, profileMenuShowsAdmin = true, chapter?: Pick<Chapter, 'modules'> | null): FeatureModule[] {
  const modules = visibleModules(viewer, chapter);
  return profileMenuShowsAdmin && adminInProfileMenu(viewer) ? modules.filter((m) => m.id !== 'admin') : modules;
}
const FESTIVAL_MODULES = new Set(['rough-cuts', 'challenges']);

/**
 * The phone tab bar, in this order, then Me (SIDEMENU-001, Tony Dec 29, 2026): Home, Lounge, Discover, Me. Lounge is
 * "the heart of the indie film collective", Discover is for finding people and things. Rooms, Projects, Events and
 * everything else are in the side menu (More). A tab whose page is switched off or not for this person drops out and the
 * next page in the menu takes its place.
 */
export const MOBILE_TAB_ORDER: readonly string[] = ['feed', 'lounge', 'discover'];

/** The tab bar's pages for this menu: the tab modules in MOBILE_TAB_ORDER, topped up from the rest of the menu. */
export function mobileTabs(modules: FeatureModule[]): { tabs: FeatureModule[]; overflow: FeatureModule[] } {
  const rank = (m: FeatureModule) => { const i = MOBILE_TAB_ORDER.indexOf(m.id); return i < 0 ? MOBILE_TAB_ORDER.length : i; };
  const ordered = [...modules.filter((m) => m.mobileTab).sort((a, b) => rank(a) - rank(b)), ...modules.filter((m) => !m.mobileTab)];
  const n = MOBILE_TAB_ORDER.length;
  return { tabs: ordered.slice(0, n), overflow: ordered.slice(n) };
}
