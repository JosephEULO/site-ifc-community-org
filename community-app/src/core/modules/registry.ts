/**
 * Feature registry. Each module declares its navigation entry and who can see it.
 * A super-admin toggle (milestone 6) will flip `enabled` per Space without deleting data.
 */
import type { Viewer } from '../types';
import { canAccessAdmin } from '../permissions';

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
}

export const featureModules: FeatureModule[] = [
  { id: 'feed', label: 'Home', path: '/', icon: 'home', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'spaces', label: 'Spaces', path: '/spaces', icon: 'spaces', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'lab', label: 'The Lab', path: '/lab', icon: 'lab', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'members', label: 'Members', path: '/members', icon: 'members', enabled: true, mobileTab: true, status: 'live-demo' },
  { id: 'projects', label: 'Projects', path: '/projects', icon: 'projects', enabled: true, status: 'live-demo' },
  { id: 'events', label: 'Events', path: '/events', icon: 'events', enabled: true, status: 'live-demo' },
  { id: 'talent', label: 'Talent Pool', path: '/talent', icon: 'talent', enabled: true, status: 'coming-soon' },
  { id: 'messages', label: 'Messages', path: '/messages', icon: 'messages', enabled: true, status: 'coming-soon' },
  { id: 'admin', label: 'Admin', path: '/admin', icon: 'admin', enabled: true, status: 'live-demo', visibleTo: canAccessAdmin },
];

export function visibleModules(viewer: Viewer): FeatureModule[] {
  return featureModules.filter((m) => m.enabled && (m.visibleTo ? m.visibleTo(viewer) : true));
}
