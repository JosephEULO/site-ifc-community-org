import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDeferredValue, useId, useState } from 'react';
import { Link } from 'react-router';
import {
  AVAILABILITY_LABEL, COMMUNITY_IS_DEMO, contactListing, EMPTY_LISTING, EXPERIENCE_LABEL, findTalent, getMyListing, getTalentAccess, getUnionAsk, myContacts,
  removeMyListing, saveMyListing, TRAVEL_LABEL, UNION_LABEL,
  type Availability, type Experience, type TalentListing, type TalentResult, type TalentSide, type Travel, type UnionStatus,
} from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { roles, roleText } from '@/core/taxonomy';
import { fmtDate, useT } from '@/core/i18n';
import { availabilityText, experienceText, travelText, unionText } from './labels';
import { Avatar, Button, ButtonLink, Card, EmptyState, ErrorList, fieldLabelClass, Icon, inputClass, MockBadge, Notice, PageHeader, panelId, Reveal, RoleLine, Skeleton, Switch, TabList, tabId, memberHref } from '@/design-system';
import { AdminDialog } from '../admin/AdminDialog';
import { OnlineDot } from './OnlinePresence';
import { TranslatedText } from '@/features/languages/Translated';

const TABS = ['Actors', 'Crew'] as const;
type Tab = (typeof TABS)[number];
const sideOf = (t: Tab): TalentSide => (t === 'Actors' ? 'actors' : 'crew');

function ListingCard({ result, side, onContact }: { result: TalentResult; side: TalentSide; onContact: () => void }) {
  const { t } = useT('community');
  const { member: m, listing: l } = result;
  const available = l.availability === 'from' && l.availableFrom ? t('ListingCard.availableFrom', { date: fmtDate(`${l.availableFrom}T12:00:00`, { month: 'short', day: 'numeric' }) }) : availabilityText(l.availability);
  return (
    <Card className="flex h-full flex-col gap-3 p-5">
      <div className="flex items-start gap-3">
        <span className="relative shrink-0"><Avatar member={m} size="lg" to={memberHref(m)} onlineDot={false} /><OnlineDot memberId={m.id} /></span>
        <div className="min-w-0">
          <h2 className="font-display text-2xl leading-tight"><Link to={`/members/${m.handle}`} className="hover:underline">{m.displayName}</Link></h2>
          <RoleLine roles={m.roles} size="sm" />
          <p className="mt-1 text-xs text-muted">{[m.location, travelText(l.travel)].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      {l.headline && <TranslatedText kind="listing" id={m.id} field="headline" text={l.headline} className="text-sm" />}
      <p className={`inline-flex w-fit items-center gap-1.5 text-xs ${l.availability === 'booked' ? 'text-muted' : 'text-success'}`}>
        <span aria-hidden className={`size-1.5 rounded-full ${l.availability === 'booked' ? 'bg-muted' : 'bg-success'}`} />{available}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        {side === 'actors' && (l.playingAgeMin || l.playingAgeMax) && <><dt className="text-muted">{t('ListingCard.playingAge')}</dt><dd>{t('ListingCard.ageRange', { min: l.playingAgeMin ?? '?', max: l.playingAgeMax ?? '?' })}</dd></>}
        {side === 'actors' && l.unionStatus && <><dt className="text-muted">{t('ListingCard.union')}</dt><dd>{unionText(l.unionStatus)}</dd></>}
        {side === 'crew' && l.experience && <><dt className="text-muted">{t('ListingCard.experience')}</dt><dd>{experienceText(l.experience)}</dd></>}
        {side === 'crew' && l.dayRate && <><dt className="text-muted">{t('ListingCard.dayRate')}</dt><dd>{l.dayRate}</dd></>}
        {l.skills.length > 0 && <><dt className="text-muted">{t('ListingCard.skills')}</dt><dd>{l.skills.join(', ')}</dd></>}
        {side === 'crew' && l.gear.length > 0 && <><dt className="text-muted">{t('ListingCard.gear')}</dt><dd>{l.gear.join(', ')}</dd></>}
      </dl>
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        <Button type="button" className="px-4 py-2" onClick={onContact}>{t('ListingCard.getInTouch')}{" "}<span className="sr-only">{t('ListingCard.srWith', { name: m.displayName })}</span></Button>
        {l.reelUrl && <a href={l.reelUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-muted hover:text-text"><Icon name="play" className="size-3.5" />{t('ListingCard.reel')}{" "}<span className="sr-only">{t('ListingCard.srReelFor', { name: m.displayName })}</span></a>}
      </div>
    </Card>
  );
}

function ContactDialog({ result, onClose }: { result: TalentResult; onClose: () => void }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const [project, setProject] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  const send = useMutation({
    mutationFn: () => contactListing(viewer, result.member.id, { project, message }),
    onSuccess: (r) => (r.ok ? setSent(true) : setErrors(r.errors)),
  });
  return (
    <AdminDialog title={t('ContactDialog.title', { name: result.member.displayName })} description={t('ContactDialog.description')} onClose={onClose}>
      {sent ? (
        <div className="mt-5 flex flex-col gap-4">
          <Notice tone="success">{t('ContactDialog.sent', { name: result.member.displayName })}</Notice>
          <Button type="button" onClick={onClose} className="self-end">{t('common:done')}</Button>
        </div>
      ) : (
        <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
          {errors.length > 0 && <ErrorList errors={errors} />}
          <label className={fieldLabelClass}>{t('ContactDialog.project')}
            <input value={project} maxLength={120} onChange={(e) => setProject(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder={t('ContactDialog.projectPlaceholder')} />
          </label>
          <label className={fieldLabelClass}>{t('ContactDialog.message')}
            <textarea value={message} maxLength={1500} rows={5} onChange={(e) => setMessage(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder={t('ContactDialog.messagePlaceholder')} />
          </label>
          <p className="text-xs text-muted">{t('ContactDialog.limit')}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
            <Button type="submit" disabled={send.isPending}>{t('common:send')}</Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

function ListingEditor({ initial, onClose }: { initial: TalentListing | null; onClose: () => void }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [l, setL] = useState<TalentListing>(initial ?? EMPTY_LISTING);
  const [skills, setSkills] = useState((initial?.skills ?? []).join(', '));
  const [gear, setGear] = useState((initial?.gear ?? []).join(', '));
  const [errors, setErrors] = useState<string[]>([]);
  // union_status_consent: while it is on, a union status is kept only with this box ticked (null: not touched yet).
  const { data: union } = useQuery({ queryKey: ['talent', 'union-ask', viewer.member?.id], queryFn: () => getUnionAsk(viewer) });
  const [agree, setAgree] = useState<boolean | null>(null);
  const agreed = agree ?? union?.agreed ?? false;
  const up = <K extends keyof TalentListing>(k: K, v: TalentListing[K]) => setL((x) => ({ ...x, [k]: v }));
  const num = (v: string) => (v.trim() === '' ? null : Number(v));
  const done = () => { void qc.invalidateQueries({ queryKey: ['talent'] }); onClose(); };
  const save = useMutation({ mutationFn: () => saveMyListing(viewer, { ...l, skills: list(skills), gear: list(gear), ...(union?.ask ? { unionAgreed: agreed } : {}) }), onSuccess: (r) => (r.ok ? done() : setErrors(r.errors)) });
  const remove = useMutation({ mutationFn: () => removeMyListing(viewer), onSuccess: (r) => (r.ok ? done() : setErrors(r.errors)) });
  const ids = { headline: useId(), from: useId() };
  return (
    <AdminDialog title={initial ? t('ListingEditor.titleEdit') : t('ListingEditor.titleCreate')} description={t('ListingEditor.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div className="flex items-center justify-between gap-3 border border-line px-3 py-2 text-sm">
          <span className="min-w-0 break-words">{t('ListingEditor.show')}</span>
          <Switch label={t('ListingEditor.show')} checked={l.listed} onChange={(v) => up('listed', v)} />
        </div>
        <label htmlFor={ids.headline} className={fieldLabelClass}>{t('ListingEditor.headline')}</label>
        <input id={ids.headline} value={l.headline} maxLength={120} onChange={(e) => up('headline', e.target.value)} className={`${inputClass} -mt-3`} placeholder={t('ListingEditor.headlinePlaceholder')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldLabelClass}>{t('ListingEditor.availability')}
            <select value={l.availability} onChange={(e) => up('availability', e.target.value as Availability)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
              {(Object.keys(AVAILABILITY_LABEL) as Availability[]).map((a) => <option key={a} value={a}>{availabilityText(a)}</option>)}
            </select>
          </label>
          {l.availability === 'from' && (
            <label htmlFor={ids.from} className={fieldLabelClass}>{t('ListingEditor.from')}
              <input id={ids.from} type="date" value={l.availableFrom ?? ''} onChange={(e) => up('availableFrom', e.target.value || null)} className={`${inputClass} mt-1`} />
            </label>
          )}
          <label className={fieldLabelClass}>{t('ListingEditor.travel')}
            <select value={l.travel} onChange={(e) => up('travel', e.target.value as Travel)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
              {(Object.keys(TRAVEL_LABEL) as Travel[]).map((x) => <option key={x} value={x}>{travelText(x)}</option>)}
            </select>
          </label>
          <label className={fieldLabelClass}>{t('ListingEditor.reelLink')}
            <input type="url" value={l.reelUrl ?? ''} onChange={(e) => up('reelUrl', e.target.value || null)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder="https://vimeo.com/…" /> {/* i18n-ignore: an address */}
          </label>
        </div>
        <label className={fieldLabelClass}>{t('ListingEditor.skills')}
          <input value={skills} onChange={(e) => setSkills(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder={t('ListingEditor.skillsPlaceholder')} />
        </label>
        <fieldset className="border border-line p-3">
          <legend className="label-caps px-1 text-muted">{t('ListingEditor.forActors')}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={fieldLabelClass}>{t('ListingEditor.ageFrom')}<input type="number" min={1} max={99} value={l.playingAgeMin ?? ''} onChange={(e) => up('playingAgeMin', num(e.target.value))} className={`${inputClass} mt-1`} /></label>
            <label className={fieldLabelClass}>{t('ListingEditor.ageTo')}<input type="number" min={1} max={99} value={l.playingAgeMax ?? ''} onChange={(e) => up('playingAgeMax', num(e.target.value))} className={`${inputClass} mt-1`} /></label>
            <label className={fieldLabelClass}>{t('ListingCard.union')}
              <select value={l.unionStatus ?? ''} onChange={(e) => up('unionStatus', (e.target.value || null) as UnionStatus | null)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
                <option value="">{t('ListingEditor.notSaying')}</option>{(Object.keys(UNION_LABEL) as UnionStatus[]).map((u) => <option key={u} value={u}>{unionText(u)}</option>)}
              </select>
            </label>
          </div>
          {union?.ask && l.unionStatus && (
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgree(e.target.checked)} />
              <span className="min-w-0 break-words">{t('ListingEditor.unionAgree')}</span>
            </label>
          )}
        </fieldset>
        <fieldset className="border border-line p-3">
          <legend className="label-caps px-1 text-muted">{t('ListingEditor.forCrew')}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={fieldLabelClass}>{t('ListingCard.experience')}
              <select value={l.experience ?? ''} onChange={(e) => up('experience', (e.target.value || null) as Experience | null)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
                <option value="">{t('ListingEditor.notSaying')}</option>{(Object.keys(EXPERIENCE_LABEL) as Experience[]).map((x) => <option key={x} value={x}>{experienceText(x)}</option>)}
              </select>
            </label>
            <label className={fieldLabelClass}>{t('ListingCard.dayRate')}<input value={l.dayRate} maxLength={60} onChange={(e) => up('dayRate', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder={t('ListingEditor.dayRatePlaceholder')} /></label>
          </div>
          <label className={`${fieldLabelClass} mt-3 block`}>{t('ListingEditor.gear')}
            <input value={gear} onChange={(e) => setGear(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder="Sony FX6, Aputure 600d" /> {/* i18n-ignore: product names */}
          </label>
        </fieldset>
        <div className="flex flex-wrap justify-between gap-2">
          {initial ? <Button type="button" variant="ghost" className="text-danger" onClick={() => remove.mutate()}>{t('ListingEditor.delete')}</Button> : <span />}
          <div className="flex flex-wrap gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.isPending}>{t('ListingEditor.save')}</Button></div>
        </div>
      </form>
    </AdminDialog>
  );
}

/** Actors & Crew (was the Talent Pool; Joey, 2026-11-13): one page, an Actors tab and a Crew tab. */
export function ActorsCrewPage() {
  const { t } = useT('community');
  const { viewer, account } = useViewer();
  const [tab, setTab] = useState<Tab>('Actors');
  const [roleId, setRoleId] = useState('');
  const [skill, setSkill] = useState('');
  const [place, setPlace] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [contacting, setContacting] = useState<TalentResult | null>(null);
  const [editing, setEditing] = useState(false);
  const side = sideOf(tab);
  const filters = { roleId: roleId || undefined, skill: useDeferredValue(skill), place: useDeferredValue(place), availableOnly };
  const { data: access } = useQuery({ queryKey: ['talent', 'access', account.id], queryFn: () => getTalentAccess(viewer) });
  const { data: mine } = useQuery({ queryKey: ['talent', 'mine', account.id], queryFn: () => getMyListing(viewer), enabled: Boolean(viewer.member) });
  const { data: contacts } = useQuery({ queryKey: ['talent', 'contacts', account.id], queryFn: () => myContacts(viewer), enabled: Boolean(mine) });
  const { data, isLoading } = useQuery({ queryKey: ['talent', side, filters, account.id], queryFn: () => findTalent(viewer, side, filters), enabled: Boolean(access?.canSearch) });
  const roleChoices = roles.filter((r) => r.active && (side === 'actors' ? r.categoryId === 'actor' : r.categoryId !== 'actor'));
  const roleSelect = useId();
  const tabLabel: Record<Tab, string> = { Actors: t('ActorsCrewPage.tabActors'), Crew: t('ActorsCrewPage.tabCrew') };
  return (
    <div>
      <PageHeader
        eyebrow={t('ActorsCrewPage.eyebrow')}
        title={t('ActorsCrewPage.title')}
        actions={<div className="flex flex-wrap items-center gap-3">
          {COMMUNITY_IS_DEMO && <MockBadge>{t('ActorsCrewPage.sampleListings')}</MockBadge>}
          {(access?.canList || mine) && <Button type="button" variant={mine ? 'secondary' : 'primary'} onClick={() => setEditing(true)}>{mine ? t('ActorsCrewPage.editMine') : t('ActorsCrewPage.createMine')}</Button>}
        </div>}
      >
        {t('ActorsCrewPage.intro')}
      </PageHeader>

      {mine && !mine.listed && <Notice className="mb-4">{t('ActorsCrewPage.hidden')}</Notice>}
      {contacts && contacts.length > 0 && (
        <Card className="mb-6 p-4">
          <h2 className="label-caps text-muted">{t('ActorsCrewPage.gotInTouch')}</h2>
          <ul className="mt-2 flex flex-col gap-3">
            {contacts.slice(0, 5).map((c) => (
              <li key={c.id} className="flex gap-3 text-sm">
                <Avatar member={c.from} size="sm" to={memberHref(c.from)} />
                <div><p><Link to={`/members/${c.from.handle}`} className="font-medium hover:underline">{c.from.displayName}</Link>{c.project && <span className="text-muted"> · {c.project}</span>}</p><p className="text-text/90">{c.message}</p></div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {access && !access.canSearch ? (
        <EmptyState level="h2"
          title={t('ActorsCrewPage.gateTitle')}
          action={viewer.member ? <ButtonLink to="/settings#membership" variant="secondary">{t('seeTiers')}</ButtonLink> : <ButtonLink to="/join" variant="secondary">{t('joinCollective')}</ButtonLink>}
        >
          {access.canList ? t('ActorsCrewPage.gateCanList') : t('ActorsCrewPage.gateOther')}
        </EmptyState>
      ) : (
        <>
          <TabList tabs={TABS.map((x) => tabLabel[x])} current={tabLabel[tab]} onChange={(label) => { setTab(TABS.find((x) => tabLabel[x] === label) ?? 'Actors'); setRoleId(''); }} label={t('ActorsCrewPage.tabsLabel')} className="mb-4" />
          <div role="tabpanel" id={panelId(tabLabel[tab])} aria-labelledby={tabId(tabLabel[tab])}>
            <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor={roleSelect} className={fieldLabelClass}>{t('ActorsCrewPage.role')}</label>
                <select id={roleSelect} value={roleId} onChange={(e) => setRoleId(e.target.value)} className={inputClass}>
                  <option value="">{t('ActorsCrewPage.anyRole')}</option>{roleChoices.map((r) => <option key={r.id} value={r.id}>{roleText(r)}</option>)}
                </select>
              </div>
              <label className={fieldLabelClass}>{side === 'actors' ? t('ActorsCrewPage.skill') : t('ActorsCrewPage.skillOrGear')}<input value={skill} onChange={(e) => setSkill(e.target.value)} className={`${inputClass} mt-1.5 normal-case tracking-normal`} placeholder={side === 'actors' ? t('ActorsCrewPage.skillPlaceholderActors') : t('ActorsCrewPage.skillPlaceholderCrew')} /></label>
              <label className={fieldLabelClass}>{t('ActorsCrewPage.place')}<input value={place} onChange={(e) => setPlace(e.target.value)} className={`${inputClass} mt-1.5 normal-case tracking-normal`} placeholder={t('ActorsCrewPage.placePlaceholder')} /></label>
              <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} className="size-4 shrink-0 accent-[var(--color-tungsten)]" />{t('ActorsCrewPage.availableSoon')}</label>
            </div>
            {isLoading || !data ? <Skeleton className="h-40" /> : data.length === 0 ? (
              <EmptyState level="h2" title={side === 'actors' ? t('ActorsCrewPage.noActors') : t('ActorsCrewPage.noCrew')}>{t('ActorsCrewPage.noMatchHint')}</EmptyState>
            ) : (
              <>
                <p role="status" className="mb-3 text-sm text-muted">{t('ActorsCrewPage.listings', { count: data.length })}</p>
                <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {data.map((r, i) => <li key={r.member.id}><Reveal index={i} className="h-full"><ListingCard result={r} side={side} onContact={() => setContacting(r)} /></Reveal></li>)}
                </ul>
              </>
            )}
          </div>
        </>
      )}
      {contacting && <ContactDialog result={contacting} onClose={() => setContacting(null)} />}
      {editing && <ListingEditor initial={mine ?? null} onClose={() => setEditing(false)} />}
    </div>
  );
}
