import clsx from 'clsx';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { agreementState, cardPlace, COPY_KEPT, displayNumber, insightsOn, sentCopyPath, editedRoles, emailStatuses, engagement, onboardingProgress, previewPath, SENDABLE_EMAILS, sendControlsOn, sendState, type OnboardingSignup } from '@/core/onboardingSignups';
import { dateText } from '@/core/onboardingSignups/format';
import { untrackedDate } from '@/core/onboardingSignups/emailStatus';
import { useT } from '@/core/i18n';
import { Button, Icon, Pill, TabList, panelId, tabId } from '@/design-system';
import { Errors, inputClass } from '../AdminDialog';
import { AgreementPanel } from '../agreements/AgreementPanel';
import { EmailActivityPanel, type ActivityControls, type ActivityInsights, type ActivityEmail, type ActivityGroup } from '../emailActivity/EmailActivityPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { ApprovalNote, doneText, statusOf } from './Approval';
import { CardAvatar } from './CardAvatar';
import { InvitationCardActions } from './InvitationCardActions';
import { useInvitationActions, type InvitationActions } from './useInvitationActions';

type Tab = 'profile' | 'emails' | 'agreements';
const TABS: readonly Tab[] = ['profile', 'emails', 'agreements'];

/** The card's role line: the role (or their own words), then the website's other roles. */
export function useRoles(c: OnboardingSignup) {
  const { t } = useT('admin');
  const role = c.role === 'other' ? t('Onboarding.somethingElse', { role: c.roleOther ?? '' }) : c.role;
  // signup_card_edit: once the Super Admin edited the card, its own second and third roles replace the website's.
  return [role, ...(editedRoles(c) ?? (isModuleOn('front_door_v2') ? c.website?.roles ?? [] : []))];
}

/**
 * The Invitation Management Card (admin_card_v2; the owner's mock-up, Dec 18, 2026): header, three summary tiles, then
 * Profile, Email activity and Agreements tabs, and the card's actions. It only displays the card it is given; opening it
 * asks the server for nothing.
 */
export function InvitationManagementCard({ card: c, headingRef, onClose }: { card: OnboardingSignup; headingRef?: React.Ref<HTMLHeadingElement>; onClose?: () => void }) {
  const { t } = useT('admin');
  const a = useInvitationActions(c);
  const [tab, setTab] = useState<Tab>('emails');
  const prefix = `${useId().replace(/:/g, '')}-`;
  const name = `${c.firstName} ${c.lastName}`;
  const v2 = isModuleOn('front_door_v2');
  const roles = useRoles(c);
  // approve_after_signup: the OK is about the photo, so it shows whatever front_door_v2.
  const showsPhoto = v2 || c.approval !== undefined;
  const place = cardPlace({ ...c, website: v2 ? c.website : undefined });
  return (
    <article aria-label={name} className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-5">
      <header className="flex flex-nowrap items-start gap-3">
        {showsPhoto && <CardAvatar card={c} name={name} />}
        <div className="min-w-0 flex-1 basis-0">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h4 ref={headingRef} tabIndex={-1} className="min-w-0 break-words font-display text-2xl leading-tight outline-none">{name}</h4>
            {showsPhoto && c.pronouns && <span className="text-sm text-muted">{c.pronouns}</span>}
          </div>
          <p className="break-words text-sm text-muted">{roles.join(' · ')}</p>
          <p className="break-words text-sm text-muted">{place}</p>
          {c.edited?.editedAt && <p className="text-xs text-muted">{t('CardEdit.edited', { date: dateText(c.edited.editedAt) })}</p>}
          {/* Below sm the status sits under the name, so only ⋯ and × share the top right with it. */}
          <span className="mt-1.5 block sm:hidden"><Pill tone={statusOf(c).tone}>{t(statusOf(c).key)}</Pill></span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="hidden sm:block"><Pill tone={statusOf(c).tone}>{t(statusOf(c).key)}</Pill></span>
          <InvitationCardActions card={c} name={name} actions={a} />
          {onClose && (
            <button type="button" onClick={onClose} aria-label={t('InvitationCard.close', { name })} className="grid size-11 shrink-0 place-items-center rounded-full text-muted outline-none hover:text-tungsten focus-visible:ring-2 focus-visible:ring-tungsten">
              <Icon name="plus" className="size-5 rotate-45" />
            </button>
          )}
        </div>
      </header>
      {showsPhoto && c.bio && <blockquote className="break-words border-s-2 border-tungsten ps-3 italic">“{c.bio}”</blockquote>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="inline-flex min-w-0 items-center gap-1.5 break-all"><Icon name="envelope" className="size-4 shrink-0 text-muted" />{c.email}</span>
        {c.workLink && <a href={c.workLink} target="_blank" rel="noopener noreferrer nofollow" className="text-tungsten hover:underline focus-visible:underline">{t('InvitationCard.portfolio')} ↗</a>}
        {/* KC-008: the card's social profile. */}
        {c.social && <a href={c.social.url} target="_blank" rel="noopener noreferrer nofollow" className="text-tungsten hover:underline focus-visible:underline">{t(`CardEdit.platforms.${c.social.platform}`)} ↗</a>}
      </div>
      <ReferralLine card={c} />
      {(c.whyJoining.length > 0 || c.whyOther) && (
        <ul aria-label={t('Onboarding.why')} className="flex flex-wrap gap-1.5">{c.whyJoining.map((w) => <li key={w} className="rounded-full border border-line bg-surface-2 px-3 py-1 text-sm">{t(`Onboarding.reasons.${w}`)}</li>)}
          {c.whyOther && <li className="break-words rounded-full border border-line bg-surface-2 px-3 py-1 text-sm">{t('Onboarding.whyOther', { text: c.whyOther })}</li>}</ul>
      )}
      <InvitationStatusSummary card={c} />
      <div>
        <TabList tabs={TABS} current={tab} onChange={setTab} idPrefix={prefix} compact label={t('InvitationCard.tabsLabel', { name })} labelOf={(x) => t(`InvitationCard.tab.${x}`)} />
        <div role="tabpanel" id={panelId(tab, prefix)} aria-labelledby={tabId(tab, prefix)} tabIndex={0} className="pt-4 outline-none focus-visible:ring-2 focus-visible:ring-tungsten">
          {tab === 'profile' && <ApplicantProfilePanel card={c} roles={roles} place={place} />}
          {tab === 'emails' && <EmailActivity card={c} name={name} actions={a} />}
          {tab === 'agreements' && <AgreementPanel site={v2 ? c.website : null} />}
        </div>
      </div>
      <CardFooter card={c} name={name} actions={a} />
    </article>
  );
}

/** Who referred the person and where they came from (admin_card_v2). The referrer's name links to their profile. */
export function ReferralLine({ card: c }: { card: OnboardingSignup }) {
  const { t } = useT('admin');
  if (c.referral === undefined && c.source === undefined) return null;
  const r = c.referral;
  return (
    <p data-testid="referral-line" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <Icon name="link" className="size-4 shrink-0 text-muted" />
      {r?.status === 'referred'
        ? <span>{t('InvitationCard.referredBy')} <Link to={`/members/${r.profile.handle}`} className="font-medium text-tungsten hover:underline focus-visible:underline">{r.profile.displayName}</Link></span>
        : r?.status === 'unrecognised' ? <span className="text-muted">{t('InvitationCard.referralUnknown')}</span>
        : <span className="text-muted">{t('InvitationCard.cameDirectly')}</span>}
      {c.source && (
        <span className="text-muted">· {c.source.campaign
          ? t('InvitationCard.viaCampaign', { source: sourceName(c.source.source), campaign: c.source.campaign })
          : t('InvitationCard.via', { source: sourceName(c.source.source) })}</span>
      )}
    </p>
  );
}
/** "instagram" → "Instagram", "festival-qr" → "Festival qr": a slug, shown as written by the website. */
const sourceName = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/[-_]+/g, ' ');

const ENGAGE_LOOK = { failed: 'text-danger', clicked: 'text-success', opened: 'text-success', delivered: 'text-success', sent: 'text-info', none: 'text-muted' } as const;
const ENGAGE_ICON = { failed: 'warning', clicked: 'cursorClick', opened: 'envelopeOpen', delivered: 'envelopeCheck', sent: 'send', none: 'envelope' } as const;
const AGREE_LOOK = { accepted: 'text-success', update_required: 'text-warning', pending: 'text-warning', unknown: 'text-muted' } as const;

/** The three tiles: Agreement, Onboarding "x of 8", Engagement. Words always, colour and icon as well. */
export function InvitationStatusSummary({ card: c }: { card: OnboardingSignup }) {
  const { t } = useT('admin');
  const agree = agreementState(isModuleOn('front_door_v2') ? c.website : null);
  const p = onboardingProgress(c);
  const e = engagement(c);
  const tile = 'flex flex-col gap-1 rounded-lg border border-line bg-surface-2 px-3 py-2.5';
  return (
    <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <div className={tile}><dt className="text-xs text-muted">{t('InvitationCard.tile.agreement')}</dt>
        <dd className={clsx('inline-flex items-center gap-1.5 font-medium', AGREE_LOOK[agree])}><Icon name={agree === 'accepted' ? 'check' : agree === 'unknown' ? 'envelope' : 'warning'} className="size-4" />{t(`InvitationCard.agreement.${agree}`)}</dd></div>
      <div className={tile}><dt className="text-xs text-muted">{t('InvitationCard.tile.onboarding')}</dt>
        <dd className="font-medium">{t('InvitationCard.progress', { done: p.done, total: p.total })}</dd></div>
      <div className={tile}><dt className="text-xs text-muted">{t('InvitationCard.tile.engagement')}</dt>
        <dd className={clsx('inline-flex items-center gap-1.5 font-medium', ENGAGE_LOOK[e])}><Icon name={ENGAGE_ICON[e]} className="size-4" />{t(`InvitationCard.engagement.${e}`)}</dd></div>
    </dl>
  );
}

function EmailActivity({ card: c, name, actions: a }: { card: OnboardingSignup; name: string; actions: InvitationActions }) {
  const { t } = useT('admin');
  const [ask, setAsk] = useState<{ email: ActivityEmail; action: 'send' | 'resend' } | null>(null);
  // email_send_controls (with admin_card_v2): Send now, Resend, Preview, and the onboarding emails numbered 1 to 8. Off,
  // the panel is exactly as before (and, as before, hidden while Email tracking is off).
  const on = sendControlsOn();
  if (!on && !isModuleOn('email_tracking')) return <p className="text-sm text-muted">{t('InvitationCard.trackingOff')}</p>;
  const p = onboardingProgress(c);
  const groups: ActivityGroup[] = emailStatuses(c).map((s) => ({
    id: s.id,
    title: t(`InvitationCard.sequence.${s.id}`),
    summary: s.id === 'onboarding' ? t('InvitationCard.progress', { done: p.done, total: p.total }) : t('Onboarding.mail.divider'),
    emails: s.emails.map((e) => ({ id: e.id, name: t(`Onboarding.mail.name.${e.id}`), when: t(`Onboarding.mail.when.${e.id}`), status: e.status, events: c.emails?.[e.id], untrackedAt: e.status === 'untracked' ? untrackedDate(e.id, c) : null })),
  }));
  const controls: ActivityControls | undefined = on ? {
    number: (e) => displayNumber(e.id),
    state: (e) => sendState(c, e.id, e.status),
    onSend: (e) => { const st = sendState(c, e.id, e.status); if (st.action) setAsk({ email: e, action: st.action }); },
    previewHref: (e) => (SENDABLE_EMAILS.includes(e.id) ? previewPath(c.id, e.id) : null),
    busy: a.busy,
  } : undefined;
  // email_insights (with email_tracking): the tracking strip, its times, the Apple Mail note and View sent copy. Off, none.
  const insights: ActivityInsights | undefined = insightsOn() ? {
    copyHref: (e) => (e.id === '0' ? 'website' : COPY_KEPT.has(e.id) ? sentCopyPath(c.id, e.id) : null),
  } : undefined;
  const label = ask ? `${displayNumber(ask.email.id)} · ${ask.email.name}` : '';
  return (
    <>
      {!isModuleOn('email_tracking') && <p className="mb-3 text-sm text-muted">{t('InvitationCard.trackingOff')}</p>}
      <EmailActivityPanel groups={groups} label={name} controls={controls} insights={insights} />
      {ask && (
        <ConfirmDialog
          title={t(ask.action === 'send' ? 'InvitationCard.send.askSend' : 'InvitationCard.send.askResend', { email: label, name })}
          description={t(ask.action === 'send' ? 'InvitationCard.send.whySend' : 'InvitationCard.send.whyResend', { email: label, name, address: c.email })}
          confirm={t(ask.action === 'send' ? 'InvitationCard.send.yesSend' : 'InvitationCard.send.yesResend')}
          cancel={t('InvitationCard.cancel')} busy={a.busy}
          onClose={() => setAsk(null)}
          onConfirm={() => void a.sendEmail(ask.email.id).then((ok) => { if (ok) setAsk(null); })}
        >
          <p className="mt-3 text-sm">
            <a href={previewPath(c.id, ask.email.id)} target="_blank" rel="noopener noreferrer" className="text-tungsten underline underline-offset-2 hover:no-underline">
              {t('InvitationCard.send.previewExact')} <span aria-hidden>↗</span>
            </a>
          </p>
          <div className="mt-2"><Errors errors={a.errors} /></div>
        </ConfirmDialog>
      )}
    </>
  );
}

/** Every field the card holds, wrapped, never cut off. */
function ApplicantProfilePanel({ card: c, roles, place }: { card: OnboardingSignup; roles: string[]; place: string }) {
  const { t } = useT('admin');
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
      <dt className="text-muted">{t('Onboarding.email')}</dt><dd className="break-all">{c.email}</dd>
      <dt className="text-muted">{t(roles.length > 1 ? 'Onboarding.roles' : 'Onboarding.role')}</dt><dd className="break-words">{roles.join(' · ')}</dd>
      <dt className="text-muted">{t('Onboarding.place')}</dt><dd className="break-words">{place}</dd>
      {c.workLink && (<><dt className="text-muted">{t('Onboarding.work')}</dt><dd className="break-all"><a href={c.workLink} target="_blank" rel="noopener noreferrer nofollow" className="text-tungsten hover:underline">{c.workLink}</a></dd></>)}
      {c.social && (<><dt className="text-muted">{t('Onboarding.social')}</dt><dd className="break-all">{t(`CardEdit.platforms.${c.social.platform}`)}: <a href={c.social.url} target="_blank" rel="noopener noreferrer nofollow" className="text-tungsten hover:underline">{c.social.url}</a></dd></>)}
      {(c.whyJoining.length > 0 || c.whyOther) && (<><dt className="text-muted">{t('Onboarding.why')}</dt><dd className="break-words">{[...c.whyJoining.map((w) => t(`Onboarding.reasons.${w}`)), ...(c.whyOther ? [t('Onboarding.whyOther', { text: c.whyOther })] : [])].join(' · ')}</dd></>)}
      <dt className="text-muted">{t('InvitationCard.signedUp')}</dt><dd>{dateText(c.createdAt)}</dd>
      {c.invitedAt && (<><dt className="text-muted">{t('InvitationCard.invited')}</dt><dd>{t('Onboarding.invitedOn', { date: dateText(c.invitedAt), count: c.inviteCount })}</dd></>)}
      {c.joinedAt && (<><dt className="text-muted">{t('InvitationCard.joined')}</dt><dd>{dateText(c.joinedAt)}</dd></>)}
      {c.archivedAt && (<><dt className="text-muted">{t('InvitationCard.archivedOn')}</dt><dd>{dateText(c.archivedAt)}</dd></>)}
    </dl>
  );
}

/** View full record, Copy invite link and the main invite button; then any copied link, message or error. */
function CardFooter({ card: c, name, actions: a }: { card: OnboardingSignup; name: string; actions: InvitationActions }) {
  const { t } = useT('admin');
  return (
    <footer className="flex flex-col gap-2 border-t border-line pt-3">
      <ApprovalNote card={c} name={name} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {c.status === 'joined' && c.member && <Link to={`/members/${c.member.handle}`} className="label-caps text-tungsten hover:underline">{t('InvitationCard.viewRecord')}</Link>}
        {c.status !== 'joined' && (<>
          <button type="button" onClick={() => void a.copy()} aria-label={t('Onboarding.copyLabel', { name })} className="label-caps min-h-11 text-tungsten hover:underline">{t('Onboarding.copy')}</button>
          {c.approval === 'waiting' && <Button type="button" size="sm" disabled={a.busy || Boolean(c.archivedAt)} className="px-4 py-2" onClick={() => void a.approve()} aria-label={t('Onboarding.approval.approveLabel', { name })}>{t('Onboarding.approval.approve')}</Button>}
          <Button type="button" variant={c.status === 'new' && c.approval !== 'waiting' ? 'primary' : 'secondary'} size="sm" disabled={a.busy || Boolean(c.archivedAt)} className="px-4 py-2" onClick={() => void a.invite()}
            aria-label={t(c.status === 'invited' ? 'Onboarding.inviteAgainLabel' : 'Onboarding.inviteLabel', { name })}>
            {t(c.status === 'invited' ? 'Onboarding.inviteAgain' : 'Onboarding.invite')}
          </Button>
        </>)}
      </div>
      {a.link && (
        <label className="flex flex-col gap-1 text-xs text-muted">
          {a.done === 'copied' ? t('Onboarding.copied') : t('Onboarding.linkLabel')}
          <textarea readOnly rows={2} value={a.link} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} resize-none break-all text-xs`} aria-label={t('Onboarding.linkFor', { name })} />
        </label>
      )}
      <p role="status" className="text-sm text-success">{doneText(t, a.done, name)}</p>
      <Errors errors={a.errors} />
    </footer>
  );
}
