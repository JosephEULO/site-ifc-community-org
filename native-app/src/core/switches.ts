/**
 * The community's own switches (Admin, Modules) decide what the app shows, so one flip changes the website and the app.
 * Read from GET /modules, where every known module has a row.
 */
import type { Switches, Viewer } from './types';

export type TabId = 'home' | 'rooms' | 'messages' | 'members' | 'you';
export const TABS: { id: TabId; label: string; href: string; icon: 'home' | 'spaces' | 'messages' | 'members' | 'card'; sf: 'house' | 'square.grid.2x2' | 'message' | 'person.2' | 'person.crop.square'; module?: string }[] = [
  { id: 'home', label: 'Home', href: '/', icon: 'home', sf: 'house' },
  { id: 'rooms', label: 'Rooms', href: '/rooms', icon: 'spaces', sf: 'square.grid.2x2' },
  { id: 'messages', label: 'Messages', href: '/messages', icon: 'messages', sf: 'message', module: 'messages' },
  { id: 'members', label: 'Members', href: '/members', icon: 'members', sf: 'person.2', module: 'members' },
  { id: 'you', label: 'You', href: '/you', icon: 'card', sf: 'person.crop.square' },
];
/** Like the website: a module with no row is on, so an older data service never empties the app. */
export const isOn = (s: Switches, id: string) => s[id] !== false;
export const tabsFor = (s: Switches) => TABS.filter((t) => !t.module || isOn(s, t.module));

/**
 * The app's own switch. Every new module starts off, so here a missing row means OFF: until the data service has the switch
 * and a Super Admin turns it on, only Super Admins get past sign-in (the same preview the website gives them).
 */
export const APP_SWITCH = 'native_app';
export const appOpenFor = (s: Switches, viewer: Viewer) => s[APP_SWITCH] === true || viewer.isSuperAdmin;
