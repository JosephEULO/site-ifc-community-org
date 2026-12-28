/**
 * DEMO SETTINGS STORE: each member's personal settings, saved in this browser only.
 * Phase 2 moves these to the member's account in the database (one row per member).
 */
import { t } from '@/core/i18n';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { DEFAULT_ACCENT, isAccent, type AccentChoice } from './accentColors';

export type ThemeChoice = 'dark' | 'light' | 'system';
export type Audience = 'everyone' | 'shared' | 'nobody';

export interface MemberSettings {
  theme: ThemeChoice;
  /** Accent colour (member_accent module, Joey 2026-11-27). Gold unless they pick another. */
  accent: AccentChoice;
  notifications: {
    mentions: boolean;
    comments: boolean;
    events: boolean;
    spaceActivity: boolean;
    /** A new direct message (milestone 9). */
    messages: boolean;
    /** Someone goes live in one of my Spaces (milestone 9b). */
    live: boolean;
    /** Email summary of what you missed. */
    digest: 'daily' | 'weekly' | 'off';
    /** Email me when someone reaches out while I'm away (member_notice_emails, NOTICE-001). Used only while that switch is on. */
    reachedOut: 'all' | 'no_likes' | 'off';
  };
  privacy: {
    profileVisibleTo: 'everyone' | 'members';
    whoCanTag: Audience;
    whoCanMessage: Audience;
    showLocation: boolean;
    /** The green dot on your picture while you're here (milestone 8). */
    showOnline: boolean;
  };
  /** The round chat button (chat_icon_setting, FOUNDER-001): on every page, or only in Messages. */
  chat: { iconOnlyInMessages: boolean };
  /**
   * What the AI Community Guide may do with me (milestone 9b). On for everyone (Joey, 2026-11-15: members can't turn
   * it off; only the Super Admin's site-wide switch can). Email stops only through the unsubscribe link in a guide email.
   */
  guide: {
    mention: boolean;
    introduce: boolean;
    message: boolean;
    email: boolean;
  };
}

export const DEFAULT_SETTINGS: MemberSettings = {
  theme: 'dark',
  accent: DEFAULT_ACCENT,
  notifications: { mentions: true, comments: true, events: true, spaceActivity: false, messages: true, live: true, digest: 'weekly', reachedOut: 'all' },
  privacy: { profileVisibleTo: 'members', whoCanTag: 'everyone', whoCanMessage: 'shared', showLocation: true, showOnline: true },
  chat: { iconOnlyInMessages: false },
  guide: { mention: true, introduce: true, message: true, email: true },
};

/** Settings for people who aren't signed in (theme only). */
export const VISITOR_KEY = 'visitor';

const safeStorage: StateStorage = {
  getItem: (name) => { try { return window.localStorage.getItem(name); } catch { return null; } },
  setItem: (name, value) => { try { window.localStorage.setItem(name, value); } catch { /* ignore */ } },
  removeItem: (name) => { try { window.localStorage.removeItem(name); } catch { /* ignore */ } },
};

interface SettingsState {
  byMember: Record<string, MemberSettings>;
  update: (memberKey: string, patch: (current: MemberSettings) => MemberSettings) => void;
  reset: () => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      byMember: {},
      update: (memberKey, patch) => set((st) => ({ byMember: { ...st.byMember, [memberKey]: patch(settingsFor(st.byMember, memberKey)) } })),
      reset: () => set({ byMember: {} }),
    }),
    { name: 'ifc-demo-settings-v1', storage: createJSONStorage(() => safeStorage) },
  ),
);

export function settingsFor(byMember: Record<string, MemberSettings>, memberKey: string): MemberSettings {
  const saved = byMember[memberKey];
  if (!saved) return DEFAULT_SETTINGS;
  return {
    theme: saved.theme ?? DEFAULT_SETTINGS.theme,
    accent: isAccent(saved.accent) ? saved.accent : DEFAULT_ACCENT,
    notifications: { ...DEFAULT_SETTINGS.notifications, ...saved.notifications },
    privacy: { ...DEFAULT_SETTINGS.privacy, ...saved.privacy },
    chat: { ...DEFAULT_SETTINGS.chat, ...saved.chat },
    guide: { ...DEFAULT_SETTINGS.guide, email: saved.guide?.email ?? true },
  };
}

/**
 * The account's choices the app reads from this browser on every page: theme and accent, the online dot, and the chat
 * button. Copied here when the account loads and after each save, so they follow the member from device to device.
 */
export const followAccount = (account: MemberSettings) => (s: MemberSettings): MemberSettings => ({
  ...s, theme: account.theme, accent: account.accent, privacy: { ...s.privacy, showOnline: account.privacy.showOnline }, chat: account.chat,
});

/** The key settings are saved under: the member's id, or "visitor". */
export const settingsKey = (memberId: string | null | undefined) => memberId ?? VISITOR_KEY;

const SETTING_CHOICES = {
  theme: ['dark', 'light', 'system'], digest: ['daily', 'weekly', 'off'], reachedOut: ['all', 'no_likes', 'off'], profileVisibleTo: ['everyone', 'members'], audience: ['everyone', 'shared', 'nobody'],
} as const;

/** Problems with a settings value, matching the database's checks on account_settings (supabase/migrations/20261112100700_accounts.sql). */
export function settingsProblems(s: MemberSettings): string[] {
  const ok = (list: readonly string[], v: unknown) => typeof v === 'string' && list.includes(v);
  const n = s.notifications;
  const p = s.privacy;
  const g = s.guide ?? DEFAULT_SETTINGS.guide;
  const bools = [n.mentions, n.comments, n.events, n.spaceActivity, n.messages, n.live ?? true, p.showLocation, p.showOnline, s.chat?.iconOnlyInMessages ?? false, g.mention, g.introduce, g.message, g.email]
    .every((b) => typeof b === 'boolean');
  return ok(SETTING_CHOICES.theme, s.theme) && isAccent(s.accent ?? DEFAULT_ACCENT) && ok(SETTING_CHOICES.digest, n.digest) && ok(SETTING_CHOICES.reachedOut, n.reachedOut ?? 'all') && ok(SETTING_CHOICES.profileVisibleTo, p.profileVisibleTo)
    && ok(SETTING_CHOICES.audience, p.whoCanTag) && ok(SETTING_CHOICES.audience, p.whoCanMessage) && bools
    ? [] : [t('core:Settings.cantSave')];
}

/** Turns a theme choice into the theme to show, following the device for "system". */
export function resolveTheme(choice: ThemeChoice, deviceDark: boolean): 'dark' | 'light' {
  if (choice === 'system') return deviceDark ? 'dark' : 'light';
  return choice;
}
