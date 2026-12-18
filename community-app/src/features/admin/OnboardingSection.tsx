import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { useSession } from '@/core/auth/session';
import { listOnboardingSignups, ONBOARDING_IS_DEMO, onboardingCardPhoto, onboardingInviteLink, removeOnboardingSignup, sendOnboardingInvite, type OnboardingSignup } from '@/core/onboardingSignups';
import { Avatar, Button, Card, MockBadge, Pill } from '@/design-system';
import { fmtDate, useT } from '@/core/i18n';
import { Errors, inputClass } from './AdminDialog';

const dateText = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric' });
/** This site's address for the join link. The claude.ai preview has no web address of its own, so it shows staging's. */
const siteOrigin = () => (/^https?:\/\//.test(window.location.origin) && !/claude(usercontent)?\.(ai|com)$/.test(window.location.hostname) ? window.location.origin : 'https://ifc-staging.pages.dev');

/**
 * Admin, Members, Onboarding (file 67, Joey Nov 17): every card from the public site's sign-up, newest first, with
 * all its answers (wrapped, never cut off), a copyable invite link and an Invite button. Inviting emails the link
 * through Brevo and marks the card invited; when the person signs in with that email the card turns joined.
 */
export function OnboardingSection() {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const on = isModuleOn('onboarding');
  const { data } = useQuery({ queryKey: ['onboarding-signups', account.id, version], queryFn: () => listOnboardingSignups(viewer), enabled: on });
  const open = (data ?? []).filter((c) => c.status !== 'joined');
  const joined = (data ?? []).filter((c) => c.status === 'joined');
  const waiting = open.filter((c) => c.status === 'new').length;
  return (
    <section aria-labelledby="onboarding-h" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 id="onboarding-h" className="font-display text-2xl">{t('Onboarding.title')} {waiting > 0 && <span className="text-tungsten">({waiting})</span>}</h3>
        {on && ONBOARDING_IS_DEMO && <MockBadge />}
      </div>
      <p className="max-w-2xl text-sm text-muted">{t('Onboarding.intro')}</p>
      {!on ? (
        <p className="text-sm">{t('Onboarding.off')} <Link to="/admin?tab=modules" className="text-tungsten hover:underline">{t('Onboarding.openModules')}</Link></p>
      ) : !data ? null : data.length === 0 ? (
        <p className="text-sm text-muted">{t('Onboarding.none')}</p>
      ) : (
        <>
          <ul className="grid gap-3 lg:grid-cols-2">
            {open.map((c) => <li key={c.id}><SignupCard card={c} /></li>)}
          </ul>
          {open.length === 0 && <p className="text-sm text-muted">{t('Onboarding.allJoined')}</p>}
          {joined.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">{t('Onboarding.joined', { count: joined.length })}</summary>
              <ul className="mt-3 grid gap-3 lg:grid-cols-2">
                {joined.map((c) => <li key={c.id}><SignupCard card={c} /></li>)}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Front door v2 (front_door_v2): the card's private photo, fetched with the Super Admin's sign-in as a blob (never an
 * address anyone could reuse), in the community's avatar shape (a rounded square, like every member's picture). Initials
 * while it loads or when there is none.
 */
function CardPhoto({ card: c, name }: { card: OnboardingSignup; name: string }) {
  const { viewer } = useViewer();
  const [src, setSrc] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!c.hasPhoto) return undefined;
    let url: string | null = null;
    let gone = false;
    void onboardingCardPhoto(viewer, c.id).then((blob) => {
      if (gone || !blob) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    });
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [c.id, c.hasPhoto, viewer]);
  return <Avatar member={{ displayName: name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: name, src } }} size="feature" liveAs={null} onlineDot={false} />;
}

function SignupCard({ card: c }: { card: OnboardingSignup }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const name = `${c.firstName} ${c.lastName}`;
  const place = [c.city, c.state, c.country].filter(Boolean).join(', ');
  const role = c.role === 'other' ? t('Onboarding.somethingElse', { role: c.roleOther ?? '' }) : c.role;
  // Front door v2: the photo, pronouns and short bio from the website's card, only while the switch is on.
  const v2 = isModuleOn('front_door_v2');

  const copy = async () => {
    setErrors([]);
    const res = await onboardingInviteLink(viewer, c.id, siteOrigin());
    if (!res.ok) return setErrors(res.errors);
    setLink(res.value);
    try { await navigator.clipboard.writeText(res.value); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the link is on screen to copy by hand */ }
  };
  const invite = async () => {
    setErrors([]);
    setBusy(true);
    const res = await sendOnboardingInvite(viewer, c.id, c.status === 'invited');
    setBusy(false);
    if (!res.ok) return setErrors(res.errors);
    await queryClient.invalidateQueries({ queryKey: ['onboarding-signups'] });
  };
  const remove = async () => {
    setErrors([]);
    setBusy(true);
    const res = await removeOnboardingSignup(viewer, c.id);
    setBusy(false);
    if (!res.ok) return setErrors(res.errors);
    setConfirmRemove(false);
    await queryClient.invalidateQueries({ queryKey: ['onboarding-signups'] });
  };

  return (
    <Card className="flex h-full flex-col gap-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-3">
          {v2 && <CardPhoto card={c} name={name} />}
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <h4 className="min-w-0 break-words font-display text-xl leading-tight">{name}</h4>
            {v2 && c.pronouns && <span className="text-sm text-muted">{c.pronouns}</span>}
          </div>
        </div>
        <Pill tone={c.status === 'new' ? 'tungsten' : 'neutral'}>{t(`Onboarding.status.${c.status}`)}</Pill>
      </div>
      {v2 && c.bio && (
        <blockquote className="break-words border-s-2 border-tungsten ps-3 text-sm italic">“{c.bio}”</blockquote>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-muted">{t('Onboarding.email')}</dt><dd className="break-all">{c.email}</dd>
        <dt className="text-muted">{t('Onboarding.role')}</dt><dd className="break-words">{role}</dd>
        <dt className="text-muted">{t('Onboarding.place')}</dt><dd className="break-words">{place}</dd>
        {c.workLink && (<><dt className="text-muted">{t('Onboarding.work')}</dt><dd className="break-all"><a href={c.workLink} target="_blank" rel="noopener noreferrer nofollow" className="text-tungsten hover:underline">{c.workLink}</a></dd></>)}
        {c.whyJoining.length > 0 && (<><dt className="text-muted">{t('Onboarding.why')}</dt>
          <dd><ul className="flex flex-wrap gap-1.5">{c.whyJoining.map((w) => <li key={w} className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs">{t(`Onboarding.reasons.${w}`)}</li>)}</ul></dd></>)}
      </dl>
      <p className="text-xs text-muted">
        {t('Onboarding.signedUp', { date: dateText(c.createdAt) })}
        {c.invitedAt && <> · {t('Onboarding.invitedOn', { date: dateText(c.invitedAt), count: c.inviteCount })}</>}
        {c.joinedAt && <> · {t('Onboarding.joinedOn', { date: dateText(c.joinedAt) })}</>}
      </p>
      {link && (
        <label className="flex flex-col gap-1 text-xs text-muted">
          {copied ? t('Onboarding.copied') : t('Onboarding.linkLabel')}
          <textarea readOnly rows={3} value={link} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} resize-none break-all text-xs`} aria-label={t('Onboarding.linkFor', { name })} />
        </label>
      )}
      <Errors errors={errors} />
      {confirmRemove ? (
        <div role="group" aria-label={t('Onboarding.removeLabel', { name })} className="mt-auto flex flex-col gap-2 border-t border-line pt-3">
          <p className="text-sm">{t('Onboarding.removeAsk', { name })}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="danger" disabled={busy} className="px-4 py-2" onClick={remove}>{t('Onboarding.removeYes')}</Button>
            <Button type="button" variant="secondary" disabled={busy} className="px-4 py-2" onClick={() => setConfirmRemove(false)}>{t('Onboarding.removeKeep')}</Button>
          </div>
        </div>
      ) : (
        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          {c.status !== 'joined' && (<>
            <Button type="button" disabled={busy} className="px-4 py-2" onClick={invite} aria-label={t(c.status === 'invited' ? 'Onboarding.inviteAgainLabel' : 'Onboarding.inviteLabel', { name })}>
              {c.status === 'invited' ? t('Onboarding.inviteAgain') : t('Onboarding.invite')}
            </Button>
            <Button type="button" variant="secondary" className="px-4 py-2" onClick={copy} aria-label={t('Onboarding.copyLabel', { name })}>{t('Onboarding.copy')}</Button>
          </>)}
          <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => { setErrors([]); setConfirmRemove(true); }} aria-label={t('Onboarding.removeLabel', { name })}>{t('Onboarding.remove')}</Button>
        </div>
      )}
    </Card>
  );
}
