import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useId, useState } from 'react';
import { createSpaceInvite, getSpaceInvites, revokeSpaceInvite } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { INVITE_DEFAULT_DAYS, INVITE_DEFAULT_USES, INVITE_MAX_USES, inviteProblems } from '@/core/moderation/reports';
import type { Space, SpaceInvite } from '@/core/types';
import { Button, Card, EmptyState, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';

const DAY_CHOICES = [1, 7, 14, 30, 60, 90];

const statusText: Record<SpaceInvite['status'], string> = {
  active: 'Working', expired: 'Expired', used_up: 'Used up', revoked: 'Turned off',
};

/** The full address of an invite link, for copying. */
export function inviteUrl(token: string): string {
  const origin = typeof window !== 'undefined' && /^https?:/.test(window.location.origin) ? window.location.origin : 'https://community.theindiefilmcollective.org';
  return `${origin}/invite/${token}`;
}

const dateText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Invite links for one Space (plan, section 2b), for its moderators and Super Admins: make one with an
 * expiry and a use limit (for Indie Film Lab, a link that only opens the application), copy it (the full link shows once: only a hash is kept), see how many joined
 * through each, and turn one off at once.
 */
export function SpaceInvitesPanel({ space }: { space: Space }) {
  const { viewer, account } = useViewer();
  const lab = space.visibility === 'application';
  const queryClient = useQueryClient();
  const daysId = useId();
  const usesId = useId();
  const linkId = useId();
  const [days, setDays] = useState(INVITE_DEFAULT_DAYS);
  const [uses, setUses] = useState(String(INVITE_DEFAULT_USES));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ url: string; copied: boolean } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['space-invites', space.id, account.id], queryFn: () => getSpaceInvites(viewer, space.id) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['space-invites', space.id] });

  if (isLoading) return <Skeleton className="h-40" />;
  if (!data) return <EmptyState title="Invite links">Only this Space’s moderators and Super Admins can make invite links.</EmptyState>;

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setMade({ url, copied: true });
    } catch {
      // No clipboard here (some embedded previews): select the link so it can be copied by hand.
      const field = document.getElementById(linkId) as HTMLInputElement | null;
      field?.select();
      setMade({ url, copied: false });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-col gap-4 p-5 sm:p-6">
        <div>
          <h2 className="font-display text-3xl">{lab ? `Invite people to apply to ${space.name}` : `Invite people to ${space.name}`}</h2>
          <p className="mt-1 text-sm text-muted">
            {lab
              ? 'A Lab link opens the application, marked “invited by” you. It never opens the Lab: Joseph still approves or declines every application. Someone new joins the Collective first, as a free member.'
              : 'Anyone with the link can join this Space. Someone new joins the Collective first, as a free member, and is in the Lounge like everyone. A link never opens Indie Film Lab and never changes anyone’s membership tier.'}
          </p>
        </div>
        <form className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={async (e) => {
          e.preventDefault();
          const maxUses = Number(uses);
          const problems = inviteProblems(days, maxUses);
          if (problems.length) return setErrors(problems);
          setBusy(true);
          const result = await createSpaceInvite(viewer, space.id, { days, maxUses });
          setBusy(false);
          if (!result.ok) return setErrors(result.errors);
          setErrors([]);
          setMade({ url: inviteUrl(result.value.token), copied: false });
          refresh();
        }}>
          <label htmlFor={daysId} className={labelClass}>
            Works for
            <select id={daysId} value={days} onChange={(e) => setDays(Number(e.target.value))} className={inputClass}>
              {DAY_CHOICES.map((d) => <option key={d} value={d}>{d} {d === 1 ? 'day' : 'days'}</option>)}
            </select>
          </label>
          <label htmlFor={usesId} className={labelClass}>
            Number of people
            <input id={usesId} type="number" inputMode="numeric" min={1} max={INVITE_MAX_USES} value={uses} onChange={(e) => setUses(e.target.value)} className={inputClass} />
          </label>
          <Button type="submit" disabled={busy} className="px-5 py-3">{busy ? 'Making…' : 'Make a link'}</Button>
        </form>
        <Errors errors={errors} />
        {made && (
          <div role="status" className="flex flex-col gap-2 border border-tungsten/60 bg-surface-2 p-4">
            <label htmlFor={linkId} className="text-sm font-medium">Your new link. Copy it now: for safety it’s only shown once.</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input id={linkId} readOnly value={made.url} onFocus={(e) => e.currentTarget.select()} className={clsx(inputClass, 'font-mono text-xs')} />
              <Button type="button" variant="secondary" onClick={() => copy(made.url)} className="px-4 py-2.5">{made.copied ? 'Copied' : 'Copy link'}</Button>
            </div>
            {made.copied === false && <p className="text-xs text-muted">If copying doesn’t work here, select the link and copy it yourself.</p>}
          </div>
        )}
      </Card>

      <section aria-labelledby={`${linkId}-list`} className="flex flex-col gap-3">
        <h2 id={`${linkId}-list`} className="label-caps text-tungsten">{lab ? 'Links to apply' : 'Links for this Space'}</h2>
        {data.length === 0 && <p className="text-sm text-muted">No invite links yet.</p>}
        <ul className="flex flex-col gap-2">
          {data.map((inv) => (
            <li key={inv.id} className="flex flex-col gap-2 border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm">
                <p className="font-medium">
                  Link ending in <span className="font-mono">…{inv.tokenHint}</span>{' '}
                  <span className={clsx('label-caps ml-1 text-[10px]', inv.status === 'active' ? 'text-tungsten' : 'text-muted')}>{statusText[inv.status]}</span>
                </p>
                <p className="text-xs text-muted">
                  {inv.useCount} of {inv.maxUses} {lab ? 'applied' : 'joined'} · {inv.status === 'expired' ? 'ended' : 'ends'} {dateText(inv.expiresAt)}
                  {inv.createdBy ? ` · made by ${inv.createdBy.displayName}` : ''}{inv.revokedAt ? ` · turned off ${dateText(inv.revokedAt)}` : ''}
                </p>
              </div>
              {inv.status === 'active' && (confirming === inv.id ? (
                <span className="flex items-center gap-2">
                  <span className="text-xs">Turn this link off? It stops working at once.</span>
                  <Button type="button" variant="danger" className="px-3 py-2" onClick={async () => {
                    const result = await revokeSpaceInvite(viewer, inv.id);
                    setConfirming(null);
                    if (!result.ok) return setErrors(result.errors);
                    refresh();
                  }}>Turn off</Button>
                  <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setConfirming(null)}>Keep</Button>
                </span>
              ) : (
                <Button type="button" variant="secondary" className="px-4 py-2" onClick={() => setConfirming(inv.id)} aria-label={`Revoke the link ending in ${inv.tokenHint}`}>Revoke</Button>
              ))}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
