import clsx from 'clsx';
import { useId, useRef, useState } from 'react';
import { STATUS_LOOK, TONE_TEXT, type EmailStatus, type SeriesEmail, type SeriesEmailEvents } from '@/core/onboardingSignups';
import { linkLabel, shortDate, timeWithZone, zoneName } from '@/core/onboardingSignups/format';
import { useT } from '@/core/i18n';
import { Icon } from '@/design-system';
import { EmailStatusIndicator } from './EmailStatusIndicator';

/** One email as the panel draws it: plain data, so other screens (membership, support, chapters) can reuse the panel. */
export interface ActivityEmail {
  id: SeriesEmail; name: string; when: string; status: EmailStatus; events?: SeriesEmailEvents;
  /** For 'untracked': the date the invite went out (the card's own invited date). */
  untrackedAt?: string | null;
}
export interface ActivityGroup { id: string; title: string; note?: string; summary?: string; emails: ActivityEmail[] }

/**
 * Email activity (admin_card_v2): each sequence as a labelled group of toggle buttons, then the chosen email's details
 * inside the card, pushing the content below down (never floating over another card). An email opens only by click, tap,
 * Enter or Space, never on hover. Choosing it again, or Escape while focus is in this panel, closes it and puts focus
 * back on its button.
 */
export function EmailActivityPanel({ groups, label }: { groups: ActivityGroup[]; label: string }) {
  const { t } = useT('admin');
  const [open, setOpen] = useState<SeriesEmail | null>(null);
  const buttons = useRef(new Map<SeriesEmail, HTMLButtonElement>());
  const base = useId();
  const chosen = groups.flatMap((g) => g.emails).find((e) => e.id === open) ?? null;
  const close = () => { if (open) buttons.current.get(open)?.focus(); setOpen(null); };
  return (
    <div className="flex flex-col gap-4" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); close(); } }}>
      {groups.map((g) => {
        const has = g.emails.some((e) => e.id === open);
        return (
          <section key={g.id} aria-labelledby={`${base}-${g.id}`} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h5 id={`${base}-${g.id}`} className="font-medium">{g.title}</h5>
              {(g.summary ?? g.note) && <span className="text-xs text-muted">{g.summary ?? g.note}</span>}
            </div>
            <ul role="group" aria-label={t('InvitationCard.emailsFor', { group: g.title, name: label })} className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
              {g.emails.map((e) => {
                const look = STATUS_LOOK[e.status];
                const isOpen = open === e.id;
                const words = t(`InvitationCard.status.${e.status}`, { date: e.untrackedAt ? shortDate(e.untrackedAt) : '' });
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      ref={(el) => { if (el) buttons.current.set(e.id, el); else buttons.current.delete(e.id); }}
                      data-email={e.id}
                      aria-pressed={isOpen}
                      aria-controls={isOpen ? `${base}-details` : undefined}
                      aria-label={t('InvitationCard.emailButton', { id: e.id, name: e.name, status: words })}
                      onClick={() => setOpen(isOpen ? null : e.id)}
                      className={clsx('flex min-h-[64px] w-full flex-col items-center justify-center gap-0.5 rounded-lg border bg-surface-2 px-1 py-2 text-center outline-none transition focus-visible:ring-2 focus-visible:ring-tungsten motion-reduce:transition-none',
                        isOpen ? 'border-tungsten ring-1 ring-tungsten' : 'border-line hover:border-text/40')}
                    >
                      <Icon name={look.icon} className={clsx('size-4', TONE_TEXT[look.tone])} />
                      <span className="text-sm font-semibold">{e.id}</span>
                      <span aria-hidden className={clsx('text-[11px] leading-tight', TONE_TEXT[look.tone])}>{t(`InvitationCard.statusShort.${e.status}`)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {has && chosen && <EmailActivityDetails id={`${base}-details`} email={chosen} />}
          </section>
        );
      })}
    </div>
  );
}

/** The chosen email: its name and timing, its status, then a timeline of what the email service recorded. */
function EmailActivityDetails({ id, email: e }: { id: string; email: ActivityEmail }) {
  const { t } = useT('admin');
  const ev = e.events;
  const rows: { key: string; label: string; value: string; tone: string }[] = [];
  if (ev?.sent[0]) rows.push({ key: 'sent', label: t('InvitationCard.timeline.sent'), value: timeWithZone(ev.sent[ev.sent.length - 1]!), tone: 'bg-info' });
  if (ev?.delivered[0]) rows.push({ key: 'delivered', label: t('InvitationCard.timeline.delivered'), value: timeWithZone(ev.delivered[ev.delivered.length - 1]!), tone: 'bg-success' });
  if (ev?.opened.length) rows.push({ key: 'opened', label: t('InvitationCard.timeline.opened'), value: t('InvitationCard.timeline.opens', { count: ev.opened.length, when: timeWithZone(ev.opened[0]!) }), tone: 'bg-success' });
  for (const [i, c] of (ev?.clicks ?? []).entries()) rows.push({ key: `click-${i}`, label: t('InvitationCard.timeline.clicked'), value: `${linkLabel(c.link) ?? t('InvitationCard.timeline.aLink')} · ${timeWithZone(c.at)}`, tone: 'bg-success' });
  if (ev?.bounce) rows.push({ key: 'bounce', label: t('InvitationCard.timeline.bounced'), value: timeWithZone(ev.bounce.at), tone: 'bg-danger' });
  if (ev?.complained) rows.push({ key: 'spam', label: t('InvitationCard.timeline.complained'), value: timeWithZone(ev.complained), tone: 'bg-danger' });
  if (ev?.unsubscribed) rows.push({ key: 'unsub', label: t('InvitationCard.timeline.unsubscribed'), value: timeWithZone(ev.unsubscribed), tone: 'bg-muted' });
  return (
    <div id={id} role="region" aria-labelledby={`${id}-h`} className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h6 id={`${id}-h`} className="font-display text-lg text-tungsten">{e.id} · {e.name}</h6>
          <p className="text-xs text-muted">{e.when}</p>
        </div>
        <EmailStatusIndicator status={e.status} date={e.untrackedAt ? shortDate(e.untrackedAt) : undefined} className="text-sm" />
      </div>
      {rows.length > 0 ? (
        <ol className="flex flex-col gap-1.5 text-sm">
          {rows.map((r) => (
            <li key={r.key} className="grid grid-cols-[auto_8rem_minmax(0,1fr)] items-baseline gap-x-3">
              <span aria-hidden className={clsx('size-2 translate-y-[-1px] rounded-full', r.tone)} />
              <span className="font-medium">{r.label}</span>
              <span className="break-words text-muted">{r.value}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">{t(e.status === 'untracked' ? 'InvitationCard.untrackedNote' : e.status === 'not_set_up' ? 'InvitationCard.notSetUpNote' : 'InvitationCard.nothingYet')}</p>
      )}
      <p className="border-t border-line pt-2 text-xs italic text-muted">{t('InvitationCard.timesNote', { zone: zoneName() })}</p>
    </div>
  );
}
