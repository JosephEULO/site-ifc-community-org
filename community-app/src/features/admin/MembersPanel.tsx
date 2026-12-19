import * as Dialog from '@radix-ui/react-dialog';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { addMember, getSpaces, hasPendingInvite, listAllMembers, setModerator, type NewMemberInput } from '@/core/api';
import { LAB_SPACE_ID, LOUNGE_SPACE_ID } from '@/core/api/seed';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { TIERS, tierFor, type Tier } from '@/core/membership/tiers';
import { clearMemberTier, getBillingSummary, setMemberTier, standing } from '@/core/billing';
import { handleFromName } from '@/core/profile/handles';
import { categories, departments, roles } from '@/core/taxonomy';
import { Avatar, Button, Card, MockBadge, Pill, RoleLine, Skeleton } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { MemberCardGrid } from '@/features/studio/members/MemberCardGrid';
import { MoveToTrash } from './MoveToTrash';
import { OnboardingSection } from './OnboardingSection';
import { cancelMemberInvite, listMemberInvites, OPERATIONS_ARE_DEMO, resendMemberInvite, type MemberInviteRow } from '@/core/operations';
import { longDate, tierLabel } from './adminFormat';
import { Trans, useT } from '@/core/i18n';
import { getMemberActionsBoard, memberActionsOn } from '@/core/memberActions';
import { MemberActionsMenu, MemberStatusPill } from './members/MemberActionsMenu';
import { canOpenMemberActivity, memberActivityPageOn, memberActivityPath } from '@/core/memberActivity';
import { canModerate, isSuperAdmin } from '@/core/permissions';

/** An added member's email invite: where it stands, and Resend or Cancel while it's open. */
function InviteLine({ invite, name }: { invite: MemberInviteRow; name: string }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [cancelling, setCancelling] = useState(false);
  const resend = useAdminMutation(() => resendMemberInvite(viewer, invite.memberId));
  const cancel = useAdminMutation(() => cancelMemberInvite(viewer, invite.memberId), () => setCancelling(false));
  const open = invite.status === 'waiting' || invite.status === 'sent' || invite.status === 'expired';
  return (
    <div className="flex flex-col items-end gap-1 text-[11px] text-muted">
      <span>{invite.status === 'sent' && invite.expiresAt ? t('InviteLine.sentUntil', { date: longDate(invite.expiresAt) }) : t(`InviteLine.status.${invite.status}`)}</span>
      {open && !cancelling && (
        <span className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={() => resend.run(undefined)} disabled={resend.pending} aria-label={t('InviteLine.resendLabel', { name })} className="font-medium text-tungsten hover:underline disabled:opacity-50">{t('InviteLine.resend')}</button>
          <button type="button" onClick={() => setCancelling(true)} aria-label={t('InviteLine.cancelLabel', { name })} className="font-medium text-danger hover:underline">{t('InviteLine.cancel')}</button>
        </span>
      )}
      {cancelling && (
        <span role="group" aria-label={t('InviteLine.cancelLabel', { name })} className="flex flex-col items-end gap-1">
          <span>{t('InviteLine.cancelBody', { name })}</span>
          <span className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => cancel.run(undefined)} disabled={cancel.pending} className="font-medium text-danger hover:underline">{t('InviteLine.confirmCancel')}</button>
            <button type="button" onClick={() => setCancelling(false)} className="font-medium text-tungsten hover:underline">{t('keepIt')}</button>
          </span>
        </span>
      )}
      <Errors errors={[...resend.errors, ...cancel.errors]} />
    </div>
  );
}

function RoleSelect({ label, value, onChange, optional }: { label: string; value: string; onChange: (v: string) => void; optional?: boolean }) {
  const { t } = useT('admin');
  const active = roles.filter((r) => r.active);
  return (
    <label className={labelClass}>{label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} required={!optional}>
        <option value="">{optional ? t('RoleSelect.none') : t('RoleSelect.choose')}</option>
        {categories.map((c) => (
          <optgroup key={c.id} label={c.label}>
            {active.filter((r) => r.categoryId === c.id).map((r) => (
              <option key={r.id} value={r.id}>{r.label}{r.department ? ` (${departments.find((d) => d.id === r.department)?.label})` : ''}</option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function AddMemberDialog({ onClose }: { onClose: () => void }) {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const { data: spaces } = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });
  const [input, setInput] = useState<NewMemberInput>({ displayName: '', email: '', handle: '', location: '', primaryRoleId: '', otherRoleIds: ['', ''], tierId: 'community', spaceIds: [] });
  const set = <K extends keyof NewMemberInput>(k: K, v: NewMemberInput[K]) => setInput((i) => ({ ...i, [k]: v }));
  const parts = input.displayName.trim().split(/\s+/);
  const suggested = handleFromName(parts[0] ?? '', parts.slice(1).join(''));
  const [added, setAdded] = useState<{ name: string; handle: string } | null>(null);
  const save = useAdminMutation(() => addMember(viewer, { ...input, otherRoleIds: input.otherRoleIds.filter(Boolean) }), (m) => setAdded({ name: m.displayName, handle: m.handle }));
  const joinable = (spaces ?? []).filter((s) => s.id !== LOUNGE_SPACE_ID && s.id !== LAB_SPACE_ID);

  if (added) {
    return (
      <AdminDialog title={t('AddMemberDialog.addedTitle', { name: added.name })} description={t('AddMemberDialog.addedDescription')} onClose={onClose}>
        <p className="mt-4 text-sm">{t('AddMemberDialog.addedBody')} {OPERATIONS_ARE_DEMO && <MockBadge>{t('AddMemberDialog.noEmail')}</MockBadge>}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Link to={`/members/${added.handle}`} className="label-caps px-4 py-3 text-tungsten hover:underline">{t('AddMemberDialog.seeProfile')}</Link>
          <Button type="button" onClick={onClose}>{t('common:done')}</Button>
        </div>
      </AdminDialog>
    );
  }

  return (
    <AdminDialog title={t('AddMemberDialog.title')} description={t('AddMemberDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>{t('AddMemberDialog.name')}<input value={input.displayName} onChange={(e) => set('displayName', e.target.value)} autoComplete="off" className={inputClass} required /></label>
          <label className={labelClass}>{t('AddMemberDialog.email')}<input type="email" value={input.email} onChange={(e) => set('email', e.target.value)} autoComplete="off" className={inputClass} required /></label>
          <label className={labelClass}>{t('AddMemberDialog.handle')}
            <input value={input.handle} onChange={(e) => set('handle', e.target.value.toLowerCase())} placeholder={suggested ? `@${suggested}` : t('AddMemberDialog.handlePlaceholder')} className={inputClass} aria-describedby="handle-hint" />
            <span id="handle-hint" className="normal-case tracking-normal text-muted">{t('AddMemberDialog.handleHint', { handle: suggested || 'firstnamelastname' })}</span>
          </label>
          <label className={labelClass}>{t('AddMemberDialog.location')}<input value={input.location} onChange={(e) => set('location', e.target.value)} className={inputClass} /></label>
        </div>
        <RoleSelect label={t('AddMemberDialog.primaryRole')} value={input.primaryRoleId} onChange={(v) => set('primaryRoleId', v)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <RoleSelect optional label={t('AddMemberDialog.secondRole')} value={input.otherRoleIds[0] ?? ''} onChange={(v) => set('otherRoleIds', [v, input.otherRoleIds[1] ?? ''])} />
          <RoleSelect optional label={t('AddMemberDialog.thirdRole')} value={input.otherRoleIds[1] ?? ''} onChange={(v) => set('otherRoleIds', [input.otherRoleIds[0] ?? '', v])} />
        </div>
        <label className={labelClass}>{t('AddMemberDialog.tier')}
          <select value={input.tierId} onChange={(e) => set('tierId', e.target.value)} className={inputClass}>
            {TIERS.map((x) => <option key={x.id} value={x.id}>{tierLabel(x.id)} ({x.id === 'community' ? t('AddMemberDialog.free') : x.price})</option>)}
          </select>
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('AddMemberDialog.spaces')}</legend>
          <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked disabled className="size-4" />{t('AddMemberDialog.lounge')}</label>
          {joinable.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--color-tungsten)]" checked={input.spaceIds.includes(s.id)}
                onChange={(e) => set('spaceIds', e.target.checked ? [...input.spaceIds, s.id] : input.spaceIds.filter((x) => x !== s.id))} />
              {s.name}
            </label>
          ))}
          <p className="text-xs text-muted">{t('AddMemberDialog.noLab')}</p>
        </fieldset>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Dialog.Close asChild><Button type="button" variant="ghost">{t('common:cancel')}</Button></Dialog.Close>
          <Button type="submit" disabled={save.pending}>{save.pending ? t('AddMemberDialog.adding') : t('AddMemberDialog.submit')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

/** Members: everyone in the Collective, with their tier, and a way to add people. */
export function MembersPanel() {
  const { t } = useT('admin');
  const { t: tActivity } = useT('memberActivity');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['members-all', account.id, version], queryFn: () => listAllMembers(viewer), placeholderData: keepPreviousData });
  const [adding, setAdding] = useState(false);
  const [tierFor_, setTierFor] = useState<{ id: string; name: string } | null>(null);
  const moderate = useAdminMutation(({ id, on }: { id: string; on: boolean }) => setModerator(viewer, id, on));
  const { data: invites } = useQuery({ queryKey: ['member-invites', account.id, version], queryFn: () => listMemberInvites(viewer) });
  const inviteOf = (id: string) => invites?.find((i) => i.memberId === id);
  // Member actions (switch member_actions): each card's ⋯ menu, and a pill on hibernated or suspended members.
  const actionsOn = memberActionsOn() && viewer.member?.platformRole === 'super_admin';
  const { data: board } = useQuery({ queryKey: ['member-actions', account.id, version], queryFn: () => getMemberActionsBoard(viewer), enabled: actionsOn });
  const statusOf = (id: string) => (actionsOn ? board?.statuses[id] : undefined);
  // A member's activity page (switch member_activity_page): the Super Admin sees all of it, a moderator the Moderation filter.
  const activityOn = memberActivityPageOn() && canModerate(viewer);
  const activityFilter = isSuperAdmin(viewer) ? undefined : 'moderation';
  return (
    <section aria-labelledby="members-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="members-h" className="font-display text-3xl">{t('MembersPanel.title')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t('MembersPanel.intro')}</p>
        </div>
        <Button type="button" onClick={() => setAdding(true)}>{t('MembersPanel.add')}</Button>
      </div>
      {viewer.member?.platformRole === 'super_admin' && <OnboardingSection />}
      {moderate.errors.length > 0 && <p role="alert" className="text-sm text-danger">{moderate.errors[0]}</p>}
      {!data ? <Skeleton className="h-40" /> : (
        // Members as the Members page's cards (Joey, 2026-11-29: "Members to appear as cards everywhere"), with the
        // staff tools (badges, invite, tier, moderator, trash) under each card. A card's data never needs a second fetch.
        <MemberCardGrid testId="admin-member-cards" rowsClassName="grid gap-3 lg:grid-cols-2"
          items={data.map((m) => {
            const tools = (
              <div className="flex w-full flex-col items-center gap-1.5 text-center">
                <div className="flex flex-wrap justify-center gap-1.5">
                  <MemberStatusPill status={statusOf(m.id)} />
                  {m.platformRole === 'super_admin' && <Pill tone="tungsten">{t('MembersPanel.superAdmin')}</Pill>}
                  {m.platformRole === 'moderator' && <Pill tone="tungsten">{t('MembersPanel.moderator')}</Pill>}
                  <Pill>{tierLabel(tierFor(m.id).id)}</Pill>
                </div>
                {inviteOf(m.id) ? <InviteLine invite={inviteOf(m.id)!} name={m.displayName} /> : hasPendingInvite(viewer, m.id) && <span className="text-[11px] text-muted">{t('MembersPanel.invitePending')}</span>}
                <button type="button" onClick={() => setTierFor({ id: m.id, name: m.displayName })} aria-label={t('MembersPanel.setTierLabel', { name: m.displayName })}
                  className="text-xs font-medium text-tungsten underline-offset-2 hover:underline">{t('MembersPanel.setTier')}</button>
                {m.platformRole !== 'super_admin' && (
                  <button type="button" disabled={moderate.pending} onClick={() => moderate.run({ id: m.id, on: m.platformRole !== 'moderator' })}
                    aria-label={m.platformRole === 'moderator' ? t('MembersPanel.removeModLabel', { name: m.displayName }) : t('MembersPanel.makeModLabel', { name: m.displayName })}
                    className="text-xs font-medium text-tungsten underline-offset-2 hover:underline disabled:opacity-50">
                    {m.platformRole === 'moderator' ? t('MembersPanel.removeMod') : t('MembersPanel.makeMod')}
                  </button>
                )}
                {m.platformRole !== 'super_admin' && !statusOf(m.id) && <MoveToTrash kind="member" id={m.id} label={m.displayName} />}
                {activityOn && canOpenMemberActivity(viewer, m) && (
                  <Link to={memberActivityPath(m.id, activityFilter)} data-testid="member-activity-link"
                    aria-label={tActivity('activityLinkLabel', { name: m.displayName })}
                    className="text-xs font-medium text-tungsten underline-offset-2 hover:underline">{tActivity('activityLink')}</Link>
                )}
                {actionsOn && <MemberActionsMenu member={m} status={statusOf(m.id)} />}
              </div>
            );
            return {
              id: m.id, member: m, footer: tools,
              row: (
                <li>
                  <Card className="relative flex items-center gap-3 p-4">
                    <Avatar member={m} size="row" />
                    <div className="min-w-0 flex-1">
                      <Link to={`/members/${m.handle}`} className="font-medium hover:underline">{m.displayName}</Link>
                      <RoleLine roles={m.roles} size="sm" />
                    </div>
                    <div className="max-w-[50%] shrink-0">{tools}</div>
                  </Card>
                </li>
              ),
            };
          })} />
      )}
      {adding && <AddMemberDialog onClose={() => setAdding(false)} />}
      {tierFor_ && <HandTierDialog memberId={tierFor_.id} name={tierFor_.name} onClose={() => setTierFor(null)} />}
    </section>
  );
}

/** Set a member's tier by hand (comped, gifted, corrected), with an optional end date. Wins over Stripe until it ends. */
function HandTierDialog({ memberId, name, onClose }: { memberId: string; name: string; onClose: () => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const { data: summary } = useQuery({ queryKey: ['billing-summary', memberId, 'admin'], queryFn: () => getBillingSummary(viewer, memberId) });
  const [tier, setTier] = useState<string>('');
  const [endsAt, setEndsAt] = useState('');
  const [note, setNote] = useState('');
  const save = useAdminMutation(() => setMemberTier(viewer, memberId, (tier || summary?.tier || 'community') as Tier['id'], endsAt ? new Date(`${endsAt}T23:59:59`).toISOString() : null, note), onClose);
  const clear = useAdminMutation(() => clearMemberTier(viewer, memberId), onClose);
  return (
    <AdminDialog title={t('HandTierDialog.title', { name })} description={t('HandTierDialog.description')} onClose={onClose}>
      <form className="mt-6 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        {summary && <p className="text-sm"><Trans t={t} i18nKey="HandTierDialog.now" values={{ tier: tierLabel(summary.tier), standing: standing(summary) }} components={{ strong: <strong /> }} /></p>}
        <label className={labelClass}>{t('AddMemberDialog.tier')}
          <select className={inputClass} value={tier || summary?.tier || 'community'} onChange={(e) => setTier(e.target.value)}>
            {TIERS.map((x) => <option key={x.id} value={x.id}>{tierLabel(x.id)}</option>)}
          </select>
        </label>
        <label className={labelClass}>{t('HandTierDialog.ends')}
          <input className={inputClass} type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </label>
        <label className={labelClass}>{t('HandTierDialog.note')}
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={t('HandTierDialog.notePlaceholder')} />
        </label>
        <Errors errors={[...save.errors, ...clear.errors]} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.pending}>{t('HandTierDialog.save')}</Button>
          {summary?.handTier && <Button type="button" variant="secondary" onClick={() => clear.run(undefined)} disabled={clear.pending}>{t('HandTierDialog.clear')}</Button>}
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
