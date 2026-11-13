/**
 * Feature registry. Each module declares its navigation entry and who can see it.
 * Modules with a `switchId` can be turned off community-wide by the super-admin (Admin, Modules);
 * that hides them without deleting their data. Home, Spaces, the Lab and Admin are always on.
 */
import type { Viewer } from '../types';
import { canAccessAdmin, canModerate } from '../permissions';
import { adminStore, type CommunityModuleId } from '../api/adminStore';
import { canReviewReports } from '../api/mockApi';

export type IconName = 'home' | 'spaces' | 'lounge' | 'lab' | 'members' | 'projects' | 'events' | 'talent' | 'messages' | 'moderation' | 'admin' | 'help' | 'support';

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
}

export const featureModules: FeatureModule[] = [
  { id: 'feed', label: 'Home', path: '/', icon: 'home', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'spaces', label: 'Spaces', path: '/spaces', icon: 'spaces', enabled: true, mobileTab: true, status: 'live-demo' },
  // The community's open Space, pinned to the menu above Indie Film Lab (Joey, 2026-11-11).
  { id: 'lounge', label: 'Lounge', path: '/spaces/lounge', icon: 'lounge', enabled: true, status: 'live-demo' },
  { id: 'lab', label: 'Indie Film Lab', shortLabel: 'Lab', path: '/lab', icon: 'lab', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'members', switchId: 'members', label: 'Members', path: '/members', icon: 'members', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'projects', switchId: 'projects', label: 'Projects', path: '/projects', icon: 'projects', enabled: true, status: 'live-demo' },
  { id: 'events', switchId: 'events', label: 'Events', path: '/events', icon: 'events', enabled: true, status: 'live-demo' },
  { id: 'talent', switchId: 'talent', label: 'Talent Pool', path: '/talent', icon: 'talent', enabled: true, status: 'coming-soon' },
  { id: 'messages', switchId: 'messages', label: 'Messages', path: '/messages', icon: 'messages', enabled: true, status: 'coming-soon' },
  // Community moderators, Space moderators and Super Admins (milestone 3).
  { id: 'moderation', label: 'Moderation', path: '/moderation', icon: 'moderation', enabled: true, status: 'live-demo', visibleTo: canReviewReports },
  { id: 'support', label: 'Support inbox', path: '/support', icon: 'support', enabled: true, status: 'live-demo', visibleTo: canModerate },
  { id: 'help', label: 'Help', path: '/help', icon: 'help', enabled: true, status: 'live-demo' },
  { id: 'admin', label: 'Admin', path: '/admin', icon: 'admin', enabled: true, status: 'live-demo', visibleTo: canAccessAdmin },
];

/** The menu item for a page: the one whose address matches it most closely, so the Lounge isn't also marked as Spaces. */
export function activeModuleId(pathname: string, modules: FeatureModule[]): string | undefined {
  const matches = modules.filter((m) => (m.path === '/' ? pathname === '/' : pathname === m.path || pathname.startsWith(`${m.path}/`)));
  return matches.sort((a, b) => b.path.length - a.path.length)[0]?.id;
}

export function visibleModules(viewer: Viewer): FeatureModule[] {
  return featureModules.filter((m) => m.enabled && (!m.switchId || adminStore.isModuleOn(m.switchId)) && (m.visibleTo ? m.visibleTo(viewer) : true));
}
