/**
 * Admin and operations (milestone 7): the trash, member invites, site health and data retention, and support chats
 * with bug reports. The same shapes come from the preview's demo (./mockOperations.ts) and from Supabase
 * (./supabaseOperations.ts).
 */
import type { TrashKind } from '../api/trashedStore';

export type { TrashKind };

export interface TrashEntry {
  id: string;
  kind: TrashKind;
  itemId: string;
  label: string;
  note: string | null;
  trashedAt: string;
  trashedByName: string | null;
  /** Removed for good after this (30 days after it went in). */
  purgeAfter: string;
}

export type InviteStatus = 'waiting' | 'sent' | 'accepted' | 'cancelled' | 'expired';

export interface MemberInviteRow {
  memberId: string;
  name: string;
  handle: string;
  status: InviteStatus;
  sentCount: number;
  createdAt: string;
  expiresAt: string | null;
}

export interface RetentionSettings {
  notificationsReadDays: number;
  notificationsUnreadDays: number;
  emailsDays: number;
  supportDays: number;
  bugReportsDays: number;
  clientErrorsDays: number;
  stripeEventsDays: number;
  /** null keeps the audit log for good. */
  auditDays: number | null;
}

export const DEFAULT_RETENTION: RetentionSettings = {
  notificationsReadDays: 90, notificationsUnreadDays: 365, emailsDays: 90, supportDays: 365, bugReportsDays: 365,
  clientErrorsDays: 30, stripeEventsDays: 400, auditDays: null,
};

/** The limits the database allows for each setting. */
export const RETENTION_LIMITS: Record<keyof RetentionSettings, [number, number]> = {
  notificationsReadDays: [7, 3650], notificationsUnreadDays: [30, 3650], emailsDays: [7, 3650], supportDays: [30, 3650],
  bugReportsDays: [30, 3650], clientErrorsDays: [7, 365], stripeEventsDays: [90, 3650], auditDays: [365, 3650],
};

export interface ClientErrorRow { id: string; message: string; page: string | null; times: number; firstAt: string; lastAt: string; appVersion: string | null }

export interface UpkeepRun { at: string; byHand: boolean; removed: Record<string, number> }

export interface SiteHealth {
  errors24h: number;
  emailsWaiting: number;
  emailsFailed7d: number;
  lastBackupAt: string | null;
  lastUpkeepAt: string | null;
  labWaiting: number;
  reportsOpen: number;
  bugsOpen: number;
  supportWaiting: number;
  trashItems: number;
  stripeConnected: boolean;
  helperOn: boolean;
  alerts: string[];
  retention: RetentionSettings;
  recentErrors: ClientErrorRow[];
  upkeepRuns: UpkeepRun[];
  aiUsage: { day: string; calls: number; inputTokens: number; outputTokens: number }[];
}

export interface ClientErrorInput { message: string; stack?: string; page?: string; browser?: string; appVersion?: string }

// Support ---------------------------------------------------------------------------------------------------------

export interface HelpPage { helpText: string; helperName: string; helperOn: boolean }

export type SupportAuthor = 'member' | 'helper' | 'staff';

export interface SupportMessage { id: string; kind: SupportAuthor; authorName: string | null; body: string; createdAt: string }

export interface SupportChat {
  id: string;
  memberId: string;
  memberName: string;
  subject: string;
  status: 'open' | 'closed';
  helperPaused: boolean;
  wantsPerson: boolean;
  createdAt: string;
  lastMessageAt: string;
}

export interface SupportChatWithMessages extends SupportChat { messages: SupportMessage[] }

export type BugStatus = 'new' | 'looking' | 'fixed' | 'closed';

export interface BugReport {
  id: string;
  reporterId: string | null;
  reporterName: string | null;
  chatId: string | null;
  whatHappened: string;
  whereSeen: string;
  device: string;
  steps: string;
  filedByHelper: boolean;
  status: BugStatus;
  staffNote: string;
  createdAt: string;
  /** Screenshots (switch bug_screenshots): post-images paths, read through signed links by the reporter and the team. */
  screenshots?: string[];
}

export interface BugInput { whatHappened: string; whereSeen: string; device: string; steps: string; chatId?: string | null; screenshots?: string[] }

export interface SupportSettings {
  helpText: string;
  helperName: string;
  helperOn: boolean;
  /** Joey's choice (plan 2l, decision 8): Haiku (lowest cost) or Sonnet. */
  model: string;
  dailyReplyCap: number;
  monthlyReplyCap: number;
  memberDailyCap: number;
}

export const HELPER_MODELS = [
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (lowest cost)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (more polished writing)' },
] as const;
