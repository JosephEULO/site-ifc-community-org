import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { fmtDate, useT } from '@/core/i18n';
import { SERIES_EMAILS, type OnboardingSignup, type SeriesEmail, type SeriesEmailEvents } from '@/core/onboardingSignups';

/**
 * Email tracking (email_tracking; owner, Dec 18, 2026: "I want the email banners on the sign up cards too"): one small
 * envelope per email of the sign-up series on a request card, 0 to 7, a divider, then A to C. The border says what Brevo
 * reported (blue delivered, gold opened, green clicked, red bounced), dashed grey is still to come and dimmed is not sent.
 * Each envelope is a disclosure button: a click, a tap, Enter or Space opens its panel and closes it again (never a
 * hover). Escape, while focus is in the row or its panel, closes it and focus goes back to the envelope; a click outside
 * closes it too. Escape pressed anywhere else on the page is left alone. The panel says when the email is sent, the sent, delivered and opened times, and the links clicked.
 * Matches the owner's mock-up (scratchpad trackmock/card2.html).
 */
export type MailStatus = 'bounced' | 'clicked' | 'opened' | 'delivered' | 'sent' | 'scheduled' | 'none';
export const MAIL_COLORS: Record<MailStatus, string> = {
  bounced: '#e5484d', clicked: '#3ecf6e', opened: '#fcc01a', delivered: '#8ab4f8', sent: '#8ab4f8', scheduled: '#3a3a40', none: '#2a2a30',
};
/** 1 to 7 follow the invite on a schedule; 0 (the website's confirmation) and A to C only go when something happens. */
const SCHEDULED: ReadonlySet<SeriesEmail> = new Set(['1', '2', '3', '4', '5', '6', '7']);

/** The strongest thing that happened to an email: bounced, then clicked, opened, delivered, sent; else to come or not sent. */
export function mailStatus(id: SeriesEmail, e: SeriesEmailEvents | undefined): MailStatus {
  if (e?.bounce) return 'bounced';
  if (e?.clicks.length) return 'clicked';
  if (e?.opened.length) return 'opened';
  if (e?.delivered.length) return 'delivered';
  if (e?.sent.length) return 'sent';
  return SCHEDULED.has(id) ? 'scheduled' : 'none';
}

/** In the viewer's own time zone, with its abbreviation ("Dec 18, 3:24 PM EST"), as the Agreement row shows it. */
const timeText = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
/** A clicked link as a short label: its path, or the host when there is none. */
const linkText = (link: string) => {
  try { const u = new URL(link); return u.pathname.length > 1 ? `${u.host}${u.pathname}` : u.host; } catch { return link; }
};

export function EmailTrack({ card: c }: { card: OnboardingSignup }) {
  const { t } = useT('admin');
  const [open, setOpen] = useState<SeriesEmail | null>(null);
  const buttons = useRef(new Map<SeriesEmail, HTMLButtonElement>());
  const box = useRef<HTMLDivElement>(null);
  const base = useId();
  const emails = c.emails ?? {};

  // Escape from inside the row or its panel closes and puts focus back on the envelope; a click elsewhere closes. An
  // Escape meant for something else on the page (a dialog, a menu, a field) is not taken, and focus is not moved.
  useEffect(() => {
    if (!open) return;
    const away = (ev: PointerEvent) => { if (!box.current?.contains(ev.target as Node)) setOpen(null); };
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      const inside = box.current?.contains(ev.target as Node) || box.current?.contains(document.activeElement);
      if (!inside) return;
      buttons.current.get(open)?.focus();
      setOpen(null);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const icon = (id: SeriesEmail) => {
    const e = emails[id];
    const status = mailStatus(id, e);
    const color = MAIL_COLORS[status];
    const quiet = status === 'scheduled' || status === 'none';
    const name = t(`Onboarding.mail.name.${id}`);
    const panelId = `${base}-${id}`;
    const isOpen = open === id;
    return (
      <li key={id}>
        <button
          type="button"
          data-mail={id}
          data-status={status}
          aria-label={t('Onboarding.mail.button', { id, name, status: t(`Onboarding.mail.status.${status}`) })}
          aria-expanded={isOpen}
          aria-controls={isOpen ? panelId : undefined}
          ref={(el) => { if (el) buttons.current.set(id, el); else buttons.current.delete(id); }}
          // Safari for Mac doesn't focus a button on a mouse click; focusing it here keeps Escape (which acts only from
          // the row or its panel) working for a panel opened by mouse.
          onClick={(ev) => { if (!isOpen) ev.currentTarget.focus(); setOpen(isOpen ? null : id); }}
          className="relative flex h-[28px] w-[30px] items-center justify-center rounded-md border bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-tungsten"
          style={{ borderColor: color, borderStyle: status === 'scheduled' ? 'dashed' : 'solid', opacity: status === 'none' ? 0.35 : 1, outline: isOpen ? `2px solid ${MAIL_COLORS.opened}` : undefined, outlineOffset: isOpen ? 1 : undefined }}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke={quiet ? '#8e8e94' : color} strokeWidth="2"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
          <span aria-hidden="true" className="absolute -end-1.5 -top-1.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full px-[3px] text-[9.5px] font-bold"
            style={{ background: quiet ? '#3a3a40' : color, color: quiet ? '#d0d0d4' : '#0b0b0d' }}>{id}</span>
        </button>
      </li>
    );
  };

  const label = t('Onboarding.mail.emailsLabel', { name: `${c.firstName} ${c.lastName}` });
  return (
    // The panel opens under the whole row (or over it, near the bottom of the screen), so it never covers other envelopes.
    // Computer: 0 to 7, a divider, A to C on one line. Phone: A to C on a line of their own, without the divider.
    <div ref={box} className="relative">
      <div role="group" aria-label={label} className="flex flex-col gap-2 overflow-x-auto pe-1 pt-2 min-[480px]:flex-row min-[480px]:items-center min-[480px]:gap-0">
        <ul className="flex shrink-0 items-center gap-1.5">{SERIES_EMAILS.slice(0, 8).map(icon)}</ul>
        <span aria-hidden="true" className="mx-2.5 hidden h-[22px] w-px shrink-0 bg-line min-[480px]:block" />
        <ul aria-label={t('Onboarding.mail.divider')} className="flex shrink-0 items-center gap-1.5">{SERIES_EMAILS.slice(8).map(icon)}</ul>
      </div>
      {open && <MailPanel id={open} panelId={`${base}-${open}`} events={emails[open]} status={mailStatus(open, emails[open])} />}
    </div>
  );
}

function MailPanel({ id, panelId, events: e, status }: { id: SeriesEmail; panelId: string; events: SeriesEmailEvents | undefined; status: MailStatus }) {
  const { t } = useT('admin');
  // Under the row; over it when there isn't room below on the screen and there is above.
  const panel = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  useLayoutEffect(() => {
    const r = panel.current?.getBoundingClientRect();
    const row = panel.current?.parentElement?.getBoundingClientRect();
    if (!r || !row || !r.height) return;
    setAbove(row.bottom + r.height + 8 > window.innerHeight && row.top - r.height - 8 > 0);
  }, [id]);
  const rows: [string, string, boolean?][] = [];
  // Times come newest first, so the first is the last time it happened.
  const times = (label: string, key: 'times' | 'opens', xs: string[] = []) => {
    const last = xs[0];
    if (last) rows.push([label, t(`Onboarding.mail.${key}`, { count: xs.length, when: timeText(last) })]);
  };
  times(t('Onboarding.mail.sent'), 'times', e?.sent);
  times(t('Onboarding.mail.delivered'), 'times', e?.delivered);
  times(t('Onboarding.mail.opened'), 'opens', e?.opened);
  for (const k of e?.clicks ?? []) rows.push([t('Onboarding.mail.clicked'), `${k.link ? linkText(k.link) : t('Onboarding.mail.link')} · ${timeText(k.at)}`]);
  if (e?.bounce) rows.push([t('Onboarding.mail.bounced'), timeText(e.bounce.at), true]);
  if (e?.complained) rows.push([t('Onboarding.mail.complained'), timeText(e.complained), true]);
  if (e?.unsubscribed) rows.push([t('Onboarding.mail.unsubscribed'), timeText(e.unsubscribed)]);
  return (
    <div ref={panel} id={panelId} role="region" aria-labelledby={`${panelId}-h`} className={`absolute start-0 z-20 w-[min(340px,100%)] ${above ? 'bottom-full mb-2' : 'top-full mt-2'}`} data-place={above ? 'above' : 'below'}>
      <div className="rounded-lg border border-line bg-surface-2 px-3.5 py-3 text-[12.5px] shadow-xl">
      <p id={`${panelId}-h`} className="font-semibold text-tungsten">{id} · {t(`Onboarding.mail.name.${id}`)}</p>
      <p className="mb-2 text-[11.5px] text-muted">{t(`Onboarding.mail.when.${id}`)}</p>
      {rows.length ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1">
          {rows.map(([k, v, bad], i) => (
            <div key={i} className="contents">
              <dt className="whitespace-nowrap font-semibold"><span aria-hidden="true" className="me-1.5" style={{ color: bad ? MAIL_COLORS.bounced : MAIL_COLORS.clicked }}>{bad ? '✕' : '✓'}</span>{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>{t(status === 'scheduled' ? 'Onboarding.mail.status.scheduled' : 'Onboarding.mail.nothing')}</p>
      )}
      <p className="mt-2 text-[11px] italic text-muted">{t('Onboarding.mail.note')}</p>
      </div>
    </div>
  );
}
