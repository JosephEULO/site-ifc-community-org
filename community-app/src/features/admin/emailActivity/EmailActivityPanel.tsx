import clsx from 'clsx';
import { useId, useRef, useState } from 'react';
import { STATUS_LOOK, TONE_TEXT, WENT_OUT, trackingSummary, type EmailStatus, type SeriesEmail, type SeriesEmailEvents } from '@/core/onboardingSignups';
import { linkLabel, shortDate, timeWithZone, zoneName } from '@/core/onboardingSignups/format';
import { useT } from '@/core/i18n';
import { Button, Icon, TextArrow } from '@/design-system';
import { EmailStatusIndicator } from './EmailStatusIndicator';

/** One email as the panel draws it: plain data, so other screens (membership, support, chapters) can reuse the panel. */
export interface ActivityEmail {
  id: SeriesEmail; name: string; when: string; status: EmailStatus; events?: SeriesEmailEvents;
  /** For 'untracked': the date the invite went out (the card's own invited date). */
  untrackedAt?: string | null;
}
export interface ActivityGroup { id: string; title: string; note?: string; summary?: string; emails: ActivityEmail[] }

/**
 * Optional controls for each email (email_send_controls): what it can do now, and how. Without them the panel is exactly
 * as before. `number` is what the email shows (1 to 8 for the onboarding series); the id stays the email's own.
 */
/**
 * Optional tracking details (email_insights): a Delivered · Opened · Clicked strip on each tile, those times in the
 * details with the note about Apple Mail, and a "View sent copy" link. Without them the panel is exactly as before.
 */
export interface ActivityInsights {
  /** The sent-copy page for this email, or null when no copy is kept here ('website' for the site's own email). */
  copyHref: (e: ActivityEmail) => string | null | 'website';
}

export interface ActivityControls {
  number: (e: ActivityEmail) => string;
  state: (e: ActivityEmail) => { action: 'send' | 'resend' } | { action: null; reason: string };
  onSend: (e: ActivityEmail) => void;
  previewHref: (e: ActivityEmail) => string | null;
  busy?: boolean;
}

/**
 * Email activity (admin_card_v2): each sequence as a labelled group of toggle buttons, then the chosen email's details
 * inside the card, pushing the content below down (never floating over another card). An email opens only by click, tap,
 * Enter or Space, never on hover. Choosing it again, or Escape while focus is in this panel, closes it and puts focus
 * back on its button.
 */
export function EmailActivityPanel({ groups, label, controls, insights }: { groups: ActivityGroup[]; label: string; controls?: ActivityControls; insights?: ActivityInsights }) {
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
                const num = controls ? controls.number(e) : e.id;
                const st = controls?.state(e);
                const tr = insights ? trackingSummary(e.events) : null;
                const red = Boolean(tr?.bounced || tr?.complained);
                const strip = tr ? t('InvitationCard.insights.strip', {
                  delivered: t(tr.delivered ? 'InvitationCard.insights.yes.delivered' : 'InvitationCard.insights.no.delivered'),
                  opened: t(tr.opened ? 'InvitationCard.insights.yes.opened' : 'InvitationCard.insights.no.opened'),
                  clicked: t(tr.clicked ? 'InvitationCard.insights.yes.clicked' : 'InvitationCard.insights.no.clicked'),
                }) : '';
                return (
                  <li key={e.id} className={controls ? 'group relative' : undefined}>
                    <button
                      type="button"
                      ref={(el) => { if (el) buttons.current.set(e.id, el); else buttons.current.delete(e.id); }}
                      data-email={e.id}
                      aria-pressed={isOpen}
                      aria-controls={isOpen ? `${base}-details` : undefined}
                      aria-label={t('InvitationCard.emailButton', { id: num, name: e.name, status: words }) + (tr && WENT_OUT.has(e.status) && e.status !== 'untracked' ? `. ${strip}` : '')}
                      onClick={() => setOpen(isOpen ? null : e.id)}
                      className={clsx('flex min-h-[64px] w-full flex-col items-center justify-center gap-0.5 rounded-lg border bg-surface-2 px-1 py-2 text-center outline-none transition focus-visible:ring-2 focus-visible:ring-tungsten motion-reduce:transition-none',
                        isOpen ? 'border-tungsten ring-1 ring-tungsten' : red ? 'border-danger' : 'border-line hover:border-text/40')}
                    >
                      <Icon name={look.icon} className={clsx('size-4', TONE_TEXT[look.tone])} />
                      <span className="text-sm font-semibold">{num}</span>
                      <span aria-hidden className={clsx('text-[11px] leading-tight', TONE_TEXT[look.tone])}>{t(`InvitationCard.statusShort.${e.status}`)}</span>
                      {/* email_insights: Delivered · Opened · Clicked, each dot filled once it happened. */}
                      {tr && WENT_OUT.has(e.status) && e.status !== 'untracked' && (
                        <span aria-hidden data-tracking={`${tr.delivered ? 'D' : '-'}${tr.opened ? 'O' : '-'}${tr.clicked ? 'C' : '-'}`} className="mt-0.5 flex gap-1" title={strip}>
                          {[tr.delivered, tr.opened, tr.clicked].map((at, i) => (
                            <span key={i} className={clsx('size-1.5 rounded-full', red ? 'bg-danger' : at ? 'bg-success' : 'border border-muted')} />
                          ))}
                        </span>
                      )}
                    </button>
                    {/* email_send_controls: a small Send or Resend on the tile, shown on hover or keyboard focus; it asks first. */}
                    {controls && st?.action && (
                      <button
                        type="button"
                        data-tile-action={st.action}
                        disabled={controls.busy}
                        aria-label={t(st.action === 'send' ? 'InvitationCard.send.tileSend' : 'InvitationCard.send.tileResend', { number: num, email: e.name, name: label })}
                        onClick={() => controls.onSend(e)}
                        className="absolute -end-1 -top-1 flex size-7 items-center justify-center rounded-full border border-tungsten bg-surface text-tungsten opacity-0 shadow outline-none transition focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-tungsten group-hover:opacity-100 group-focus-within:opacity-100 disabled:cursor-not-allowed motion-reduce:transition-none"
                      >
                        <Icon name="send" className="size-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {has && chosen && <EmailActivityDetails id={`${base}-details`} email={chosen} controls={controls} insights={insights} />}
          </section>
        );
      })}
    </div>
  );
}

/** The chosen email: its name and timing, its status, then a timeline of what the email service recorded. */
function EmailActivityDetails({ id, email: e, controls, insights }: { id: string; email: ActivityEmail; controls?: ActivityControls; insights?: ActivityInsights }) {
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
          <h6 id={`${id}-h`} className="font-display text-lg text-tungsten">{controls ? controls.number(e) : e.id} · {e.name}</h6>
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
      {insights && <InsightsDetails email={e} insights={insights} />}
      {controls && <SendControls id={id} email={e} controls={controls} />}
      <p className="border-t border-line pt-2 text-xs italic text-muted">{t('InvitationCard.timesNote', { zone: zoneName() })}</p>
    </div>
  );
}

/** email_send_controls: Send now, Resend, or why not, and a Preview that opens the exact email in a new tab. */
function SendControls({ id, email: e, controls }: { id: string; email: ActivityEmail; controls: ActivityControls }) {
  const { t } = useT('admin');
  const st = controls.state(e);
  const href = controls.previewHref(e);
  const why = `${id}-why`;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3">
      {st.action ? (
        <Button type="button" size="sm" className="px-4 py-2" disabled={controls.busy} data-send-action={st.action} onClick={() => controls.onSend(e)}>
          {t(st.action === 'send' ? 'InvitationCard.send.sendNow' : 'InvitationCard.send.resend')}
        </Button>
      ) : (
        <>
          <Button type="button" size="sm" variant="secondary" className="px-4 py-2" disabled aria-describedby={why}>{t('InvitationCard.send.sendNow')}</Button>
          <span id={why} className="text-sm text-muted">{t(`InvitationCard.send.reason.${st.reason}`)}</span>
        </>
      )}
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm text-tungsten underline underline-offset-2 hover:no-underline"
          aria-label={t('InvitationCard.send.previewLabel', { email: e.name })}>
          {t('InvitationCard.send.preview')} <span aria-hidden><TextArrow to="out" /></span>
        </a>
      )}
    </div>
  );
}

/** email_insights: Delivered · Opened · Clicked with times, a bounce or spam report in red, the Apple Mail note, the sent copy. */
function InsightsDetails({ email: e, insights }: { email: ActivityEmail; insights: ActivityInsights }) {
  const { t } = useT('admin');
  const tr = trackingSummary(e.events);
  const went = WENT_OUT.has(e.status);
  const copy = went ? insights.copyHref(e) : null;
  const notYet = t('InvitationCard.insights.notYet');
  const rows = [
    { key: 'delivered', label: t('InvitationCard.timeline.delivered'), value: tr.delivered ? timeWithZone(tr.delivered) : notYet, on: Boolean(tr.delivered) },
    { key: 'opened', label: t('InvitationCard.timeline.opened'), value: tr.opened ? t('InvitationCard.insights.lastOf', { count: tr.opens, when: timeWithZone(tr.opened) }) : notYet, on: Boolean(tr.opened) },
    { key: 'clicked', label: t('InvitationCard.timeline.clicked'), value: tr.clicked ? t('InvitationCard.insights.lastOf', { count: tr.clicks, when: timeWithZone(tr.clicked) }) : notYet, on: Boolean(tr.clicked) },
  ];
  return (
    <section aria-label={t('InvitationCard.insights.title')} data-testid="email-insights" className="flex flex-col gap-2 border-t border-line pt-3 text-sm">
      {went && e.status !== 'untracked' && (
        <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-1">
          {rows.map((r) => (
            <div key={r.key} className="contents">
              <dt className="font-medium">{r.label}</dt>
              <dd className={r.on ? 'text-success' : 'text-muted'}>{r.value}</dd>
            </div>
          ))}
          {tr.bounced && (<div className="contents"><dt className="font-medium text-danger">{t('InvitationCard.timeline.bounced')}</dt><dd className="text-danger">{timeWithZone(tr.bounced.at)}</dd></div>)}
          {tr.complained && (<div className="contents"><dt className="font-medium text-danger">{t('InvitationCard.timeline.complained')}</dt><dd className="text-danger">{timeWithZone(tr.complained)}</dd></div>)}
        </dl>
      )}
      <p className="text-xs text-muted">{t('InvitationCard.insights.appleNote')}</p>
      {copy === 'website' ? <p className="text-xs text-muted">{t('InvitationCard.insights.websiteCopy')}</p>
        : copy ? (
          <a href={copy} target="_blank" rel="noopener noreferrer" className="self-start text-tungsten underline underline-offset-2 hover:no-underline"
            aria-label={t('InvitationCard.insights.viewCopyLabel', { email: e.name })}>
            {t('InvitationCard.insights.viewCopy')} <span aria-hidden><TextArrow to="out" /></span>
          </a>
        ) : null}
    </section>
  );
}
