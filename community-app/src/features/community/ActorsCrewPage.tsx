import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDeferredValue, useId, useState } from 'react';
import { Link } from 'react-router';
import {
  AVAILABILITY_LABEL, COMMUNITY_IS_DEMO, contactListing, EMPTY_LISTING, EXPERIENCE_LABEL, findTalent, getMyListing, getTalentAccess, myContacts,
  removeMyListing, saveMyListing, TRAVEL_LABEL, UNION_LABEL,
  type Availability, type Experience, type TalentListing, type TalentResult, type TalentSide, type Travel, type UnionStatus,
} from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { roles } from '@/core/taxonomy';
import { Avatar, Button, ButtonLink, Card, EmptyState, ErrorList, fieldLabelClass, Icon, inputClass, MockBadge, Notice, PageHeader, panelId, Reveal, RoleLine, Skeleton, Switch, TabList, tabId, memberHref } from '@/design-system';
import { AdminDialog } from '../admin/AdminDialog';
import { OnlineDot } from './OnlinePresence';

const TABS = ['Actors', 'Crew'] as const;
type Tab = (typeof TABS)[number];
const sideOf = (t: Tab): TalentSide => (t === 'Actors' ? 'actors' : 'crew');

function ListingCard({ result, side, onContact }: { result: TalentResult; side: TalentSide; onContact: () => void }) {
  const { member: m, listing: l } = result;
  const available = l.availability === 'from' && l.availableFrom ? `Available from ${new Date(`${l.availableFrom}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : AVAILABILITY_LABEL[l.availability];
  return (
    <Card className="flex h-full flex-col gap-3 p-5">
      <div className="flex items-start gap-3">
        <span className="relative shrink-0"><Avatar member={m} size="lg" to={memberHref(m)} /><OnlineDot memberId={m.id} /></span>
        <div className="min-w-0">
          <h2 className="font-display text-2xl leading-tight"><Link to={`/members/${m.handle}`} className="hover:underline">{m.displayName}</Link></h2>
          <RoleLine roles={m.roles} size="sm" />
          <p className="mt-1 text-xs text-muted">{[m.location, TRAVEL_LABEL[l.travel]].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      {l.headline && <p className="text-sm">{l.headline}</p>}
      <p className={`inline-flex w-fit items-center gap-1.5 text-xs ${l.availability === 'booked' ? 'text-muted' : 'text-success'}`}>
        <span aria-hidden className={`size-1.5 rounded-full ${l.availability === 'booked' ? 'bg-muted' : 'bg-success'}`} />{available}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        {side === 'actors' && (l.playingAgeMin || l.playingAgeMax) && <><dt className="text-muted">Playing age</dt><dd>{l.playingAgeMin ?? '?'} to {l.playingAgeMax ?? '?'}</dd></>}
        {side === 'actors' && l.unionStatus && <><dt className="text-muted">Union</dt><dd>{UNION_LABEL[l.unionStatus]}</dd></>}
        {side === 'crew' && l.experience && <><dt className="text-muted">Experience</dt><dd>{EXPERIENCE_LABEL[l.experience]}</dd></>}
        {side === 'crew' && l.dayRate && <><dt className="text-muted">Day rate</dt><dd>{l.dayRate}</dd></>}
        {l.skills.length > 0 && <><dt className="text-muted">Skills</dt><dd>{l.skills.join(', ')}</dd></>}
        {side === 'crew' && l.gear.length > 0 && <><dt className="text-muted">Gear</dt><dd>{l.gear.join(', ')}</dd></>}
      </dl>
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        <Button type="button" className="px-4 py-2" onClick={onContact}>Get in touch{" "}<span className="sr-only">with {m.displayName}</span></Button>
        {l.reelUrl && <a href={l.reelUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-muted hover:text-text"><Icon name="play" className="size-3.5" />Reel{" "}<span className="sr-only">for {m.displayName} (opens in a new tab)</span></a>}
      </div>
    </Card>
  );
}

function ContactDialog({ result, onClose }: { result: TalentResult; onClose: () => void }) {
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
    <AdminDialog title={`Get in touch with ${result.member.displayName}`} description="Your note reaches them here in the Collective. Nobody's email or phone number is shared." onClose={onClose}>
      {sent ? (
        <div className="mt-5 flex flex-col gap-4">
          <Notice tone="success">Sent. {result.member.displayName} sees it in their notifications and on their listing.</Notice>
          <Button type="button" onClick={onClose} className="self-end">Done</Button>
        </div>
      ) : (
        <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
          {errors.length > 0 && <ErrorList errors={errors} />}
          <label className={fieldLabelClass}>Project
            <input value={project} maxLength={120} onChange={(e) => setProject(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder="Short film, music video, feature…" />
          </label>
          <label className={fieldLabelClass}>Message
            <textarea value={message} maxLength={1500} rows={5} onChange={(e) => setMessage(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder="What it is, when and where, and what you can offer." />
          </label>
          <p className="text-xs text-muted">Up to one note a day to each member, and 20 a day in all.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={send.isPending}>Send</Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

function ListingEditor({ initial, onClose }: { initial: TalentListing | null; onClose: () => void }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [l, setL] = useState<TalentListing>(initial ?? EMPTY_LISTING);
  const [skills, setSkills] = useState((initial?.skills ?? []).join(', '));
  const [gear, setGear] = useState((initial?.gear ?? []).join(', '));
  const [errors, setErrors] = useState<string[]>([]);
  const up = <K extends keyof TalentListing>(k: K, v: TalentListing[K]) => setL((x) => ({ ...x, [k]: v }));
  const num = (v: string) => (v.trim() === '' ? null : Number(v));
  const done = () => { void qc.invalidateQueries({ queryKey: ['talent'] }); onClose(); };
  const save = useMutation({ mutationFn: () => saveMyListing(viewer, { ...l, skills: list(skills), gear: list(gear) }), onSuccess: (r) => (r.ok ? done() : setErrors(r.errors)) });
  const remove = useMutation({ mutationFn: () => removeMyListing(viewer), onSuccess: (r) => (r.ok ? done() : setErrors(r.errors)) });
  const ids = { headline: useId(), from: useId() };
  return (
    <AdminDialog title={initial ? 'Your Actors & Crew listing' : 'Create your listing'} description="Shown on the Actors tab, the Crew tab or both, from the roles on your profile. Filmmaker members and up can find you and get in touch." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div className="flex items-center justify-between gap-3 border border-line px-3 py-2 text-sm">
          <span>Show my listing</span>
          <Switch label="Show my listing" checked={l.listed} onChange={(v) => up('listed', v)} />
        </div>
        <label htmlFor={ids.headline} className={fieldLabelClass}>Headline</label>
        <input id={ids.headline} value={l.headline} maxLength={120} onChange={(e) => up('headline', e.target.value)} className={`${inputClass} -mt-3`} placeholder="Actor, drama and comedy · Gaffer with a small kit" />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldLabelClass}>Availability
            <select value={l.availability} onChange={(e) => up('availability', e.target.value as Availability)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
              {(Object.keys(AVAILABILITY_LABEL) as Availability[]).map((a) => <option key={a} value={a}>{AVAILABILITY_LABEL[a]}</option>)}
            </select>
          </label>
          {l.availability === 'from' && (
            <label htmlFor={ids.from} className={fieldLabelClass}>From
              <input id={ids.from} type="date" value={l.availableFrom ?? ''} onChange={(e) => up('availableFrom', e.target.value || null)} className={`${inputClass} mt-1`} />
            </label>
          )}
          <label className={fieldLabelClass}>Travel
            <select value={l.travel} onChange={(e) => up('travel', e.target.value as Travel)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
              {(Object.keys(TRAVEL_LABEL) as Travel[]).map((t) => <option key={t} value={t}>{TRAVEL_LABEL[t]}</option>)}
            </select>
          </label>
          <label className={fieldLabelClass}>Reel link
            <input type="url" value={l.reelUrl ?? ''} onChange={(e) => up('reelUrl', e.target.value || null)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder="https://vimeo.com/…" />
          </label>
        </div>
        <label className={fieldLabelClass}>Skills (commas between)
          <input value={skills} onChange={(e) => setSkills(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder="Stage combat, Spanish, Steadicam" />
        </label>
        <fieldset className="border border-line p-3">
          <legend className="label-caps px-1 text-muted">For actors</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={fieldLabelClass}>Playing age from<input type="number" min={1} max={99} value={l.playingAgeMin ?? ''} onChange={(e) => up('playingAgeMin', num(e.target.value))} className={`${inputClass} mt-1`} /></label>
            <label className={fieldLabelClass}>to<input type="number" min={1} max={99} value={l.playingAgeMax ?? ''} onChange={(e) => up('playingAgeMax', num(e.target.value))} className={`${inputClass} mt-1`} /></label>
            <label className={fieldLabelClass}>Union
              <select value={l.unionStatus ?? ''} onChange={(e) => up('unionStatus', (e.target.value || null) as UnionStatus | null)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
                <option value="">Not saying</option>{(Object.keys(UNION_LABEL) as UnionStatus[]).map((u) => <option key={u} value={u}>{UNION_LABEL[u]}</option>)}
              </select>
            </label>
          </div>
        </fieldset>
        <fieldset className="border border-line p-3">
          <legend className="label-caps px-1 text-muted">For crew</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={fieldLabelClass}>Experience
              <select value={l.experience ?? ''} onChange={(e) => up('experience', (e.target.value || null) as Experience | null)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
                <option value="">Not saying</option>{(Object.keys(EXPERIENCE_LABEL) as Experience[]).map((x) => <option key={x} value={x}>{EXPERIENCE_LABEL[x]}</option>)}
              </select>
            </label>
            <label className={fieldLabelClass}>Day rate<input value={l.dayRate} maxLength={60} onChange={(e) => up('dayRate', e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder="$400, or Ask me" /></label>
          </div>
          <label className={`${fieldLabelClass} mt-3 block`}>Gear (commas between)
            <input value={gear} onChange={(e) => setGear(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} placeholder="Sony FX6, Aputure 600d" />
          </label>
        </fieldset>
        <div className="flex flex-wrap justify-between gap-2">
          {initial ? <Button type="button" variant="ghost" className="text-danger" onClick={() => remove.mutate()}>Delete listing</Button> : <span />}
          <div className="flex gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={save.isPending}>Save listing</Button></div>
        </div>
      </form>
    </AdminDialog>
  );
}

/** Actors & Crew (was the Talent Pool; Joey, 2026-11-13): one page, an Actors tab and a Crew tab. */
export function ActorsCrewPage() {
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
  return (
    <div>
      <PageHeader
        eyebrow="Find your people"
        title="Actors & Crew"
        actions={<div className="flex flex-wrap items-center gap-3">
          {COMMUNITY_IS_DEMO && <MockBadge>Sample listings</MockBadge>}
          {(access?.canList || mine) && <Button type="button" variant={mine ? 'secondary' : 'primary'} onClick={() => setEditing(true)}>{mine ? 'Edit my listing' : 'Create my listing'}</Button>}
        </div>}
      >
        Actors on one tab, crew on the other. Members choose to be listed, and you get in touch through the Collective, never by email or phone.
      </PageHeader>

      {mine && !mine.listed && <Notice className="mb-4">Your listing is hidden. Switch it back on in Edit my listing.</Notice>}
      {contacts && contacts.length > 0 && (
        <Card className="mb-6 p-4">
          <h2 className="label-caps text-muted">People who got in touch</h2>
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
          title="Searching Actors & Crew is part of Filmmaker"
          action={viewer.member ? <ButtonLink to="/settings#membership" variant="secondary">See tiers</ButtonLink> : <ButtonLink to="/join" variant="secondary">Join the Collective</ButtonLink>}
        >
          {access.canList ? 'You can already be listed here, so filmmakers can find you. Filmmaker and up can search and get in touch.' : 'Talent and up can be listed. Filmmaker and up can search and get in touch.'}
        </EmptyState>
      ) : (
        <>
          <TabList tabs={TABS} current={tab} onChange={(t) => { setTab(t); setRoleId(''); }} label="Actors or crew" className="mb-4" />
          <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)}>
            <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor={roleSelect} className={fieldLabelClass}>Role</label>
                <select id={roleSelect} value={roleId} onChange={(e) => setRoleId(e.target.value)} className={inputClass}>
                  <option value="">Any role</option>{roleChoices.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
              </div>
              <label className={fieldLabelClass}>{side === 'actors' ? 'Skill' : 'Skill or gear'}<input value={skill} onChange={(e) => setSkill(e.target.value)} className={`${inputClass} mt-1.5 normal-case tracking-normal`} placeholder={side === 'actors' ? 'Spanish, stage combat…' : 'Steadicam, FX6…'} /></label>
              <label className={fieldLabelClass}>Place<input value={place} onChange={(e) => setPlace(e.target.value)} className={`${inputClass} mt-1.5 normal-case tracking-normal`} placeholder="Brooklyn, Philadelphia…" /></label>
              <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} className="size-4 accent-[var(--color-tungsten)]" />Available in the next 30 days</label>
            </div>
            {isLoading || !data ? <Skeleton className="h-40" /> : data.length === 0 ? (
              <EmptyState level="h2" title={`No ${side === 'actors' ? 'actors' : 'crew'} match yet`}>Try another role, skill or place, or clear the filters.</EmptyState>
            ) : (
              <>
                <p role="status" className="mb-3 text-sm text-muted">{data.length} {data.length === 1 ? 'listing' : 'listings'}</p>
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
