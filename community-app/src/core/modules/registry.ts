/**
 * Feature registry. Each module declares its navigation entry and who can see it.
 * Modules with a `switchId` can be turned off community-wide by the super-admin (Admin, Modules);
 * that hides them without deleting their data. Home, Spaces, the Lab and Admin are always on.
 */
import type { Viewer } from '../types';
import { canAccessAdmin } from '../permissions';
import { adminStore, type CommunityModuleId } from '../api/adminStore';

export type IconName = 'home' | 'spaces' | 'lab' | 'members' | 'projects' | 'events' | 'talent' | 'messages' | 'admin';

export interface FeatureModule {
  id: string;
  label: string;
  path: string;
  icon: IconName;
  enabled: boolean;
  /** Shown in the mobile tab bar (max five). */
  mobileTab?: boolean;
  status: 'live-demo' | 'coming-soon';
  visibleTo?: (viewer: Viewer) => boolean;
  /** The super-admin switch that controls this module, if any. */
  switchId?: CommunityModuleId;
}

export const featureModules: FeatureModule[] = [
  { id: 'feed', label: 'Home', path: '/', icon: 'home', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'spaces', label: 'Spaces', path: '/spaces', icon: 'spaces', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'lab', label: 'The Lab', path: '/lab', icon: 'lab', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'members', switchId: 'members', label: 'Members', path: '/members', icon: 'members', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'projects', switchId: 'projects', label: 'Projects', path: '/projects', icon: 'projects', enabled: true, status: 'live-demo' },
  { id: 'events', switchId: 'events', label: 'Events', path: '/events', icon: 'events', enabled: true, status: 'live-demo' },
  { id: 'talent', switchId: 'talent', label: 'Talent Pool', path: '/talent', icon: 'talent', enabled: true, status: 'coming-soon' },
  { id: 'messages', switchId: 'messages', label: 'Messages', path: '/messages', icon: 'messages', enabled: true, status: 'coming-soon' },
  { id: 'admin', label: 'Admin', path: '/admin', icon: 'admin', enabled: true, status: 'live-demo', visibleTo: canAccessAdmin },
];

export function visibleModules(viewer: Viewer): FeatureModule[] {
  return featureModules.filter((m) => m.enabled && (!m.switchId || adminStore.isModuleOn(m.switchId)) && (m.visibleTo ? m.visibleTo(viewer) : true));
}
