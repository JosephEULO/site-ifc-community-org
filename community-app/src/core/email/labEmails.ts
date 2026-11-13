/**
 * Lab emails in the app (plan item 5). The templates and adapters live in supabase/functions/_shared/email.ts,
 * shared with the send-emails Edge Function, so the preview shows exactly the words the server will send.
 *
 *   - Preview (mock backend): each step's email goes to a local outbox in this browser and the preview
 *     adapter "delivers" it there. Nothing is sent.
 *   - Supabase backend: the database writes the outbox; the emails wait there. Not connected yet: Resend.
 */
import {
  createPreviewEmailAdapter, PREVIEW_EMAIL_LABEL, renderEmail, RESEND_NOT_CONNECTED, TEMPLATE_NAMES,
  type EmailData, type LabEmailTemplate as EmailTemplate, type RenderedEmail,
} from '../../../supabase/functions/_shared/email';
import { labApplications as seedApplications, members as seedMembers } from '../api/seed';
import type { LabEmail } from '../types';

export { PREVIEW_EMAIL_LABEL, RESEND_NOT_CONNECTED, TEMPLATE_NAMES };
export type { EmailData, EmailTemplate, RenderedEmail };

/** Where links in the emails point. */
export function siteUrl(): string {
  return typeof window !== 'undefined' && /^https?:/.test(window.location.origin) ? window.location.origin : 'https://community.theindiefilmcollective.org';
}

/** The words of one outbox email, as it will be sent. */
export function renderLabEmail(email: Pick<LabEmail, 'template' | 'data'>): RenderedEmail {
  return renderEmail(email.template, email.data, { siteUrl: siteUrl() });
}

// The local outbox (mock backend only) ------------------------------------------------------------------------

export interface StoredEmail {
  id: string;
  template: EmailTemplate;
  memberId: string;
  applicationId: string | null;
  data: EmailData;
  status: LabEmail['status'];
  createdAt: string;
  sentAt?: string;
}

const KEY = 'ifc-demo-email-outbox-v1';

/** The emails the seeded applications' history would have written, so the preview shows some from the start. */
function seedEmails(): StoredEmail[] {
  const out: StoredEmail[] = [];
  for (const app of seedApplications) {
    const firstName = seedMembers.find((m) => m.id === app.memberId)?.displayName.split(' ')[0] ?? 'there';
    app.history.forEach((ev, i) => {
      const base = { id: `mail-seed-${app.id}-${i}`, memberId: app.memberId, applicationId: app.id, status: 'sent' as const, createdAt: ev.at, sentAt: ev.at };
      if (ev.action === 'submitted' || ev.action === 'resubmitted') out.push({ ...base, template: 'lab_received', data: { firstName, again: ev.action === 'resubmitted' } });
      else if (ev.action === 'info_requested') out.push({ ...base, template: 'lab_info_requested', data: { firstName, message: ev.note ?? '' } });
      else if (ev.action === 'approved') out.push({ ...base, template: 'lab_approved', data: { firstName, message: ev.note ?? null } });
      else if (ev.action === 'declined') out.push({ ...base, template: 'lab_declined', data: { firstName, message: ev.note ?? null, wasApproved: false } });
    });
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function load(): StoredEmail[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as StoredEmail[]) : seedEmails();
    return Array.isArray(parsed) ? parsed : seedEmails();
  } catch {
    return seedEmails();
  }
}

let emails: StoredEmail[] = load();
let seq = 0;
const previewAdapter = createPreviewEmailAdapter();

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(emails)); } catch { /* ignore */ }
}

/** DEMO OUTBOX: the mock backend's stand-in for public.email_outbox, in this browser only. */
export const emailOutbox = {
  all(): StoredEmail[] {
    return emails;
  },
  /**
   * Queue one email, then hand it to the preview adapter, which keeps it and sends nothing. Lab emails are
   * always on: no setting is checked.
   */
  queue(entry: { template: EmailTemplate; memberId: string; memberName: string; email: string; applicationId: string | null; data: EmailData }): StoredEmail {
    const now = new Date().toISOString();
    const stored: StoredEmail = {
      id: `mail-${Date.now().toString(36)}-${++seq}`, template: entry.template, memberId: entry.memberId, applicationId: entry.applicationId,
      data: { firstName: entry.memberName.trim().split(/\s+/)[0] || 'there', ...entry.data }, status: 'queued', createdAt: now,
    };
    emails = [...emails, stored];
    void previewAdapter.send({ to: entry.email, template: entry.template, ...renderLabEmail(stored) }).then((r) => {
      if (!r.ok) return;
      emails = emails.map((e) => (e.id === stored.id ? { ...e, status: 'sent', sentAt: new Date().toISOString() } : e));
      save();
    });
    save();
    return stored;
  },
  reset() {
    emails = seedEmails();
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};
