/**
 * Start a crew (Joey, Dec 2, 2026: "With my approval"): any member asks; the crew shows once the Super Admin approves it.
 * Name, tagline, about, home base (typed freely, optional for a Remote crew), How we work, open roles (with Remote OK),
 * and the first invites, which go out once it's approved. The one asking becomes its Producer (Crew Lead).
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { CREW_LIMITS, createCrew, getCrew, type CrewInviteDraft, type CrewRole, type CrewStanding, type OpenRole, type WorkMode } from '@/core/crews';
import { useMembersById } from '@/core/members/useMembersById';
import { useT } from '@/core/i18n';
import { Button, ButtonLink, Card, EmptyState, ErrorList, Notice, PageHeader } from '@/design-system';
import { inputClass, labelClass } from '@/features/admin/AdminDialog';
import { CrewCardView, CrewsOffNote, MemberPicker, OpenRolesEditor, RoleSelect, StandingSelect, WorkModeField, canSeeCrews, useCrewsKey, useCrewsRefresh } from './CrewParts';

function SentCard({ slug }: { slug: string }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const key = useCrewsKey();
  const { data } = useQuery({ queryKey: ['crews', 'one', slug, ...key], queryFn: () => getCrew(viewer, slug) });
  return (
    <div className="flex flex-col gap-4">
      <Notice tone="success">{t('startPage.sent')}</Notice>
      {data && <div className="max-w-md"><CrewCardView crew={data} /></div>}
      <div className="flex flex-wrap gap-2">
        <ButtonLink to="/crews" variant="secondary">{t('allCrews')}</ButtonLink>
      </div>
    </div>
  );
}

export function StartCrewPage() {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const refresh = useCrewsRefresh();
  const [name, setName] = useState('');
  const [tagline, setTagline] = useState('');
  const [about, setAbout] = useState('');
  const [homeBase, setHomeBase] = useState('');
  const [workMode, setWorkMode] = useState<WorkMode>('in_person');
  const [open, setOpen] = useState<OpenRole[]>([]);
  const [invites, setInvites] = useState<CrewInviteDraft[]>([]);
  const [pick, setPick] = useState('');
  const [role, setRole] = useState<CrewRole>('director');
  const [standing, setStanding] = useState<CrewStanding>('member');
  const [guestFor, setGuestFor] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const people = useMembersById(invites.map((i) => i.profileId));

  if (!viewer.member) return <EmptyState page title={t('signIn')} action={<ButtonLink to="/sign-in">{t('signInButton')}</ButtonLink>}>{t('signInBody')}</EmptyState>;
  if (!canSeeCrews(viewer)) return <EmptyState page title={t('unavailable')}>{t('unavailableBody')}</EmptyState>;

  const addInvite = () => {
    if (!pick) return;
    if (standing === 'guest' && guestFor.trim().length < 2) return setErrors([t('ask.guestForNeeded')]);
    setErrors([]);
    setInvites([...invites, { profileId: pick, crewRole: role, standing, guestFor }]);
    setPick(''); setGuestFor(''); setStanding('member');
  };

  return (
    <div className="flex flex-col gap-6">
      <CrewsOffNote />
      <p className="label-caps text-tungsten"><Link to="/crews" className="hover:underline">{t('eyebrow')}</Link></p>
      <PageHeader title={t('startPage.title')}>{t('startPage.intro')}</PageHeader>
      {sent ? <SentCard slug={sent} /> : (
        <form className="flex max-w-3xl flex-col gap-6" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await createCrew(viewer, { name, tagline, about, homeBase, workMode, openRoles: open, invites });
          setBusy(false);
          if (!r.ok) return setErrors(r.errors);
          setErrors([]);
          refresh();
          setSent(r.value.slug);
        }}>
          <Card className="flex flex-col gap-4 p-5">
            <label className={labelClass}>{t('form.name')}<input className={inputClass} value={name} maxLength={CREW_LIMITS.name} required onChange={(e) => setName(e.target.value)} /></label>
            <label className={labelClass}>{t('form.tagline')}<input className={inputClass} value={tagline} maxLength={CREW_LIMITS.tagline} onChange={(e) => setTagline(e.target.value)} /></label>
            <label className={labelClass}>{t('form.about')}<textarea className={`${inputClass} min-h-24`} value={about} maxLength={CREW_LIMITS.about} onChange={(e) => setAbout(e.target.value)} /></label>
            <WorkModeField value={workMode} onChange={setWorkMode} />
            <label className={labelClass}>{workMode === 'remote' ? t('form.homeBaseOptional') : t('form.homeBase')}
              <input className={inputClass} value={homeBase} maxLength={CREW_LIMITS.homeBase} onChange={(e) => setHomeBase(e.target.value)} />
            </label>
            <p className="-mt-2 text-xs text-muted">{t('form.homeBaseHint')}</p>
          </Card>
          <Card className="p-5"><OpenRolesEditor value={open} onChange={setOpen} /></Card>
          <Card as="section" aria-labelledby="start-invites" className="flex flex-col gap-3 p-5">
            <h2 id="start-invites" className="font-display text-2xl">{t('startPage.invites')}</h2>
            <p className="text-sm text-muted">{t('startPage.invitesBody')}</p>
            {invites.length > 0 && (
              <ul className="flex flex-col gap-2" aria-label={t('startPage.invites')}>
                {invites.map((i) => (
                  <li key={i.profileId} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 break-words">
                      {people.get(i.profileId)?.displayName ?? t('someone')} · {t(`roles.${i.crewRole}`)}
                      {i.standing !== 'member' && <span className="text-muted"> · {i.standing === 'guest' ? t('guestForBadge', { what: i.guestFor }) : t('standing.co_lead')}</span>}
                    </span>
                    <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => setInvites(invites.filter((x) => x.profileId !== i.profileId))}>{t('remove')}</Button>
                  </li>
                ))}
              </ul>
            )}
            <MemberPicker value={pick} onChange={setPick} label={t('joining.who')} exclude={invites.map((i) => i.profileId)} />
            <div className="grid gap-3 sm:grid-cols-2">
              <RoleSelect value={role} onChange={setRole} label={t('crewRole')} />
              <StandingSelect value={standing} onChange={setStanding} label={t('standingLabel')} />
            </div>
            {standing === 'guest' && <label className={labelClass}>{t('guestFor')}<input className={inputClass} value={guestFor} maxLength={CREW_LIMITS.guestFor} onChange={(e) => setGuestFor(e.target.value)} /></label>}
            <div><Button type="button" variant="secondary" className="px-3 py-2" disabled={!pick} onClick={addInvite}>{t('startPage.addInvite')}</Button></div>
          </Card>
          {errors.length > 0 && <ErrorList errors={errors} />}
          <p className="text-sm text-muted">{t('startPage.approvalNote')}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{t('startPage.send')}</Button>
            <ButtonLink to="/crews" variant="ghost">{t('common:cancel')}</ButtonLink>
          </div>
        </form>
      )}
    </div>
  );
}
