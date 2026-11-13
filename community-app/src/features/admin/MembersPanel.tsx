import * as Dialog from '@radix-ui/react-dialog';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { addMember, getSpaces, hasPendingInvite, listAllMembers, setModerator, type NewMemberInput } from '@/core/api';
import { LAB_SPACE_ID, LOUNGE_SPACE_ID } from '@/core/api/seed';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { TIERS, tierFor, type Tier } from '@/core/membership/tiers';
import { clearMemberTier, getBillingSummary, setMemberTier, standing, tierName } from '@/core/billing';
import { handleFromName } from '@/core/profile/handles';
import { categories, departments, roles } from '@/core/taxonomy';
import { Avatar, Button, Card, MockBadge, Pill, RoleLine, Skeleton } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { MoveToTrash } from './MoveToTrash';
import { cancelMemberInvite, listMemberInvites, OPERATIONS_ARE_DEMO, resendMemberInvite, type MemberInviteRow } from '@/core/operations';
import { shortDate } from '@/core/billing';

const INVITE_WORDS: Record<MemberInviteRow['status'], string> = {
  waiting: 'Invite waiting to send', sent: 'Invite sent', accepted: 'Invite accepted', cancelled: 'Invite cancelled', expired: 'Invite expired',
};

/** An added member's email invite: where it stands, and Resend or Cancel while it's open. */
function InviteLine({ invite, name }: { invite: MemberInviteRow; name: string }) {
  const { viewer } = useViewer();
  const [cancelling, setCancelling] = useState(false);
  const resend = useAdminMutation(() => resendMemberInvite(viewer, invite.memberId));
  const cancel = useAdminMutation(() => cancelMemberInvite(viewer, invite.memberId), () => setCancelling(false));
  const open = invite.status === 'waiting' || invite.status === 'sent' || invite.status === 'expired';
  return (
    <div className="flex flex-col items-end gap-1 text-[11px] text-muted">
      <span>{INVITE_WORDS[invite.status]}{invite.status === 'sent' && invite.expiresAt ? `, works until ${shortDate(invite.expiresAt)}` : ''}</span>
      {open && !cancelling && (
        <span className="flex gap-3">
          <button type="button" onClick={() => resend.run(undefined)} disabled={resend.pending} aria-label={`Send ${name}'s invite again`} className="font-medium text-tungsten hover:underline disabled:opacity-50">Send again</button>
          <button type="button" onClick={() => setCancelling(true)} aria-label={`Cancel ${name}'s invite`} className="font-medium text-danger hover:underline">Cancel invite</button>
        </span>
      )}
      {cancelling && (
        <span role="group" aria-label={`Cancel ${name}'s invite`} className="flex flex-col items-end gap-1">
          <span>Cancelling stops the link and moves {name} to the trash for 30 days.</span>
          <span className="flex gap-3">
            <button type="button" onClick={() => cancel.run(undefined)} disabled={cancel.pending} className="font-medium text-danger hover:underline">Yes, cancel it</button>
            <button type="button" onClick={() => setCancelling(false)} className="font-medium text-tungsten hover:underline">Keep it</button>
          </span>
        </span>
      )}
      <Errors errors={[...resend.errors, ...cancel.errors]} />
    </div>
  );
}

function RoleSelect({ label, value, onChange, optional }: { label: string; value: string; onChange: (v: string) => void; optional?: boolean }) {
  const active = roles.filter((r) => r.active);
  return (
    <label className={labelClass}>{label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} required={!optional}>
        <option value="">{optional ? 'None' : 'Choose a role…'}</option>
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
      <AdminDialog title={`${added.name} is in`} description="They're a member now, in the Lounge and any Spaces you chose." onClose={onClose}>
        <p className="mt-4 text-sm">They get an email invite that signs them in and asks them to choose their own password. Nobody chooses a password for them. The link works for 7 days; you can send it again from Members. {OPERATIONS_ARE_DEMO && <MockBadge>No email is sent in the preview</MockBadge>}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Link to={`/members/${added.handle}`} className="label-caps px-4 py-3 text-tungsten hover:underline">See their profile</Link>
          <Button type="button" onClick={onClose}>Done</Button>
        </div>
      </AdminDialog>
    );
  }

  return (
    <AdminDialog title="Add a member" description="For people you're bringing in yourself. They join the Lounge automatically." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Name<input value={input.displayName} onChange={(e) => set('displayName', e.target.value)} autoComplete="off" className={inputClass} required /></label>
          <label className={labelClass}>Email for their invite<input type="email" value={input.email} onChange={(e) => set('email', e.target.value)} autoComplete="off" className={inputClass} required /></label>
          <label className={labelClass}>Handle
            <input value={input.handle} onChange={(e) => set('handle', e.target.value.toLowerCase())} placeholder={suggested ? `@${suggested}` : 'Made from their name'} className={inputClass} aria-describedby="handle-hint" />
            <span id="handle-hint" className="normal-case tracking-normal text-muted">Leave empty to use @{suggested || 'firstnamelastname'} (a number is added if it's taken).</span>
          </label>
          <label className={labelClass}>Location (optional)<input value={input.location} onChange={(e) => set('location', e.target.value)} className={inputClass} /></label>
        </div>
        <RoleSelect label="Primary role" value={input.primaryRoleId} onChange={(v) => set('primaryRoleId', v)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <RoleSelect optional label="Second role" value={input.otherRoleIds[0] ?? ''} onChange={(v) => set('otherRoleIds', [v, input.otherRoleIds[1] ?? ''])} />
          <RoleSelect optional label="Third role" value={input.otherRoleIds[1] ?? ''} onChange={(v) => set('otherRoleIds', [input.otherRoleIds[0] ?? '', v])} />
        </div>
        <label className={labelClass}>Tier
          <select value={input.tierId} onChange={(e) => set('tierId', e.target.value)} className={inputClass}>
            {TIERS.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.price})</option>)}
          </select>
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Spaces</legend>
          <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked disabled className="size-4" />Lounge (everyone)</label>
          {joinable.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--color-tungsten)]" checked={input.spaceIds.includes(s.id)}
                onChange={(e) => set('spaceIds', e.target.checked ? [...input.spaceIds, s.id] : input.spaceIds.filter((x) => x !== s.id))} />
              {s.name}
            </label>
          ))}
          <p className="text-xs text-muted">Indie Film Lab isn't listed: Lab access only comes from an approved application.</p>
        </fieldset>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Dialog.Close asChild><Button type="button" variant="ghost">Cancel</Button></Dialog.Close>
          <Button type="submit" disabled={save.pending}>{save.pending ? 'Adding…' : 'Add member'}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

/** Members: everyone in the Collective, with their tier, and a way to add people. */
export function MembersPanel() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['members-all', account.id, version], queryFn: () => listAllMembers(viewer), placeholderData: keepPreviousData });
  const [adding, setAdding] = useState(false);
  const [tierFor_, setTierFor] = useState<{ id: string; name: string } | null>(null);
  const moderate = useAdminMutation(({ id, on }: { id: string; on: boolean }) => setModerator(viewer, id, on));
  const { data: invites } = useQuery({ queryKey: ['member-invites', account.id, version], queryFn: () => listMemberInvites(viewer) });
  const inviteOf = (id: string) => invites?.find((i) => i.memberId === id);
  return (
    <section aria-labelledby="members-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="members-h" className="font-display text-3xl">Members</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">Everyone, A to Z by first name. Add people yourself, or make someone a moderator: moderators can hide, pin and edit posts and comments, and change profile, event and Space pictures. They can't change members, modules or tiers.</p>
        </div>
        <Button type="button" onClick={() => setAdding(true)}>Add a member</Button>
      </div>
      {moderate.errors.length > 0 && <p role="alert" className="text-sm text-danger">{moderate.errors[0]}</p>}
      {!data ? <Skeleton className="h-40" /> : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {data.map((m) => (
            <li key={m.id}>
              <Card className="relative flex items-center gap-3 p-4">
                <Avatar member={m} size="row" />
                <div className="min-w-0 flex-1">
                  <Link to={`/members/${m.handle}`} className="font-medium hover:underline">{m.displayName}</Link>
                  <RoleLine roles={m.roles} size="sm" />
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {m.platformRole === 'super_admin' && <Pill tone="tungsten">Super Admin</Pill>}
                    {m.platformRole === 'moderator' && <Pill tone="tungsten">Moderator</Pill>}
                    <Pill>{tierFor(m.id).name}</Pill>
                  </div>
                  {inviteOf(m.id) ? <InviteLine invite={inviteOf(m.id)!} name={m.displayName} /> : hasPendingInvite(viewer, m.id) && <span className="text-[11px] text-muted">Invite pending</span>}
                  <button type="button" onClick={() => setTierFor({ id: m.id, name: m.displayName })} aria-label={`Set ${m.displayName}'s tier by hand`}
                    className="text-xs font-medium text-tungsten underline-offset-2 hover:underline">Set tier</button>
                  {m.platformRole !== 'super_admin' && (
                    <button type="button" disabled={moderate.pending} onClick={() => moderate.run({ id: m.id, on: m.platformRole !== 'moderator' })}
                      aria-label={m.platformRole === 'moderator' ? `Remove ${m.displayName} as a moderator` : `Make ${m.displayName} a moderator`}
                      className="text-xs font-medium text-tungsten underline-offset-2 hover:underline disabled:opacity-50">
                      {m.platformRole === 'moderator' ? 'Remove moderator' : 'Make moderator'}
                    </button>
                  )}
                  {m.platformRole !== 'super_admin' && <MoveToTrash kind="member" id={m.id} label={m.displayName} />}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {adding && <AddMemberDialog onClose={() => setAdding(false)} />}
      {tierFor_ && <HandTierDialog memberId={tierFor_.id} name={tierFor_.name} onClose={() => setTierFor(null)} />}
    </section>
  );
}

/** Set a member's tier by hand (comped, gifted, corrected), with an optional end date. Wins over Stripe until it ends. */
function HandTierDialog({ memberId, name, onClose }: { memberId: string; name: string; onClose: () => void }) {
  const { viewer } = useViewer();
  const { data: summary } = useQuery({ queryKey: ['billing-summary', memberId, 'admin'], queryFn: () => getBillingSummary(viewer, memberId) });
  const [tier, setTier] = useState<string>('');
  const [endsAt, setEndsAt] = useState('');
  const [note, setNote] = useState('');
  const save = useAdminMutation(() => setMemberTier(viewer, memberId, (tier || summary?.tier || 'community') as Tier['id'], endsAt ? new Date(`${endsAt}T23:59:59`).toISOString() : null, note), onClose);
  const clear = useAdminMutation(() => clearMemberTier(viewer, memberId), onClose);
  return (
    <AdminDialog title={`${name}'s tier`} description="A tier you set here wins over Stripe until its end date, then billing decides again. It never gives Lab access." onClose={onClose}>
      <form className="mt-6 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        {summary && <p className="text-sm">Now: <strong>{tierName(summary.tier)}</strong> ({standing(summary)})</p>}
        <label className={labelClass}>Tier
          <select className={inputClass} value={tier || summary?.tier || 'community'} onChange={(e) => setTier(e.target.value)}>
            {TIERS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className={labelClass}>Ends (optional)
          <input className={inputClass} type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </label>
        <label className={labelClass}>Note (optional, only you see it)
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Workshop instructor, comped for a year" />
        </label>
        <Errors errors={[...save.errors, ...clear.errors]} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.pending}>Save tier</Button>
          {summary?.handTier && <Button type="button" variant="secondary" onClick={() => clear.run(undefined)} disabled={clear.pending}>Remove hand-set tier</Button>}
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
