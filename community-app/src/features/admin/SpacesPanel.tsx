import * as Dialog from '@radix-ui/react-dialog';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getAdminSettings, isDefaultSpace, listAllMembers, updateSpaceSettings, type AdminSettings } from '@/core/api';
import { getSpaceMinTier, setSpaceMinTier } from '@/core/billing';
import { TIERS, type Tier } from '@/core/membership/tiers';
import { LAB_SPACE_ID, LOUNGE_SPACE_ID } from '@/core/api/seed';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import type { Member, SpaceVisibility } from '@/core/types';
import { Button, Card, Pill, Skeleton } from '@/design-system';
import { visibilityLabel, visibilityExplainer } from '../spaces/SpacesPage';
import { useAdminMutation } from './useAdminMutation';
import { CreateSpaceDialog } from './CreateSpaceDialog';
import { keepEscapeInEditor, RichTextField } from '@/features/richtext';
import { MoveToTrash } from './MoveToTrash';
import { SpaceRequestsSection } from './SpaceRequestsSection';
import { isSuperAdmin } from '@/core/permissions';

const inputClass = 'w-full border border-line bg-surface-2 px-3 py-2.5 text-sm text-text focus:border-tungsten focus:outline-none';
const labelClass = 'flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';
const editableVisibility: SpaceVisibility[] = ['public', 'members', 'private'];

type Row = AdminSettings['spaces'][number];

function SpaceEditor({ row, allMembers, onClose }: { row: Row; allMembers: Member[]; onClose: () => void }) {
  const { viewer } = useViewer();
  const { space } = row;
  const isLab = space.id === LAB_SPACE_ID;
  const [name, setName] = useState(space.name);
  const [tagline, setTagline] = useState(space.tagline);
  const [description, setDescription] = useState(space.description);
  const [visibility, setVisibility] = useState<SpaceVisibility>(space.visibility);
  const [moderatorIds, setModeratorIds] = useState<string[]>(space.moderatorIds ?? []);
  const [confirming, setConfirming] = useState(false);
  const isLounge = isDefaultSpace(space);
  const startTier = getSpaceMinTier(space.id) ?? 'community';
  const [minTier, setMinTier] = useState<Tier['id']>(startTier);
  const save = useAdminMutation(async () => {
    if (minTier !== startTier) {
      const t = await setSpaceMinTier(viewer, space.id, minTier === 'community' ? null : minTier);
      if (!t.ok) return t;
    }
    return updateSpaceSettings(viewer, space.id, { name, tagline, description, visibility, moderatorIds });
  }, onClose);
  const visibilityChanged = visibility !== space.visibility;

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content onEscapeKeyDown={keepEscapeInEditor} className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto border-t border-line bg-surface p-6 text-text sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,620px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:border">
          <Dialog.Title className="font-display text-3xl">Edit {space.name}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted">Every change is saved to the audit log.</Dialog.Description>
          <form
            className="mt-5 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (visibilityChanged && !confirming) return setConfirming(true);
              save.run(undefined);
            }}
          >
            <label className={labelClass}>Name<input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} /></label>
            <label className={labelClass}>Tagline<input value={tagline} onChange={(e) => setTagline(e.target.value)} className={inputClass} /></label>
            <div className={labelClass}><span id={`desc-${space.id}`}>Description</span><RichTextField labelId={`desc-${space.id}`} value={description} onChange={setDescription} maxLength={600} variant="full" size="sm" /></div>
            <label className={labelClass}>
              Who can join
              {isLab ? (
                <span className="text-sm normal-case tracking-normal text-text/85">Application only. Indie Film Lab always stays application only, so access only ever comes from your approval.</span>
              ) : (
                <select value={visibility} onChange={(e) => { setVisibility(e.target.value as SpaceVisibility); setConfirming(false); }} className={inputClass}>
                  {editableVisibility.map((v) => <option key={v} value={v}>{visibilityLabel[v].text}</option>)}
                </select>
              )}
            </label>
            {!isLab && <p className="-mt-2 text-xs text-muted">{visibilityExplainer[visibility]}</p>}
            {!isLab && !isLounge && (
              <label className={labelClass}>Tier needed to join
                <select value={minTier} onChange={(e) => setMinTier(e.target.value as Tier['id'])} className={inputClass}>
                  {TIERS.map((t) => <option key={t.id} value={t.id}>{t.id === 'community' ? 'Every member' : `${t.name} and up`}</option>)}
                </select>
                <span className="normal-case tracking-normal text-xs font-normal">Members below it can see the Space but can’t join it themselves. People you or its moderators add, and people added by an invite link or a discount code, keep access.</span>
              </label>
            )}
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Moderators</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {allMembers.map((m) => (
                  <label key={m.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-[var(--color-tungsten)]" checked={moderatorIds.includes(m.id)}
                      onChange={(e) => setModeratorIds((ids) => (e.target.checked ? [...ids, m.id] : ids.filter((x) => x !== m.id)))} />
                    {m.displayName}
                  </label>
                ))}
              </div>
            </fieldset>
            {confirming && (
              <p role="alert" className="border border-tungsten/50 bg-surface-2 p-3 text-sm">
                Changing who can join from <strong>{visibilityLabel[space.visibility].text}</strong> to <strong>{visibilityLabel[visibility].text}</strong> changes who can see this Space's posts. Save again to confirm.
              </p>
            )}
            {save.errors.length > 0 && <ul role="alert" className="list-disc pl-5 text-sm text-danger">{save.errors.map((m) => <li key={m}>{m}</li>)}</ul>}
            <div className="flex flex-wrap justify-end gap-3">
              <Dialog.Close asChild><Button type="button" variant="ghost">Cancel</Button></Dialog.Close>
              <Button type="submit" disabled={save.pending}>{save.pending ? 'Saving…' : confirming ? 'Confirm and save' : 'Save changes'}</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Space settings: details, who can join, and moderators. */
export function SpacesPanel() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-settings', account.id, version], queryFn: () => getAdminSettings(viewer), placeholderData: keepPreviousData });
  const { data: members } = useQuery({ queryKey: ['members-all', account.id, version], queryFn: () => listAllMembers(viewer), placeholderData: keepPreviousData });
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  if (!data) return <Skeleton className="h-64" />;
  const row = data.spaces.find((r) => r.space.id === editing);

  return (
    <section aria-labelledby="spaces-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="spaces-h" className="font-display text-3xl">Spaces</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">Create Spaces, and edit each one's details, who can join, and its moderators. Moderator powers are still an open decision, so for now they're listed on the Space's About tab.</p>
        </div>
        <Button type="button" onClick={() => setCreating(true)} disabled={!members}>Create a Space</Button>
      </div>
      {isSuperAdmin(viewer) && <SpaceRequestsSection />}
      <ul className="grid gap-4 lg:grid-cols-2">
        {data.spaces.map((r) => {
          const vis = visibilityLabel[r.space.visibility];
          return (
            <li key={r.space.id}>
              <Card className="flex h-full flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-display text-2xl leading-tight">{r.space.name}</h3>
                  <Pill tone={r.space.visibility === 'application' ? 'lab' : 'neutral'}>{vis.text}</Pill>
                </div>
                <p className="text-sm text-text/85">{r.space.tagline}</p>
                <p className="text-xs text-muted">
                  {r.memberCount.toLocaleString()} members · Moderators: {r.moderators.length ? r.moderators.map((m) => m.displayName).join(', ') : 'none'}
                </p>
                <div className="mt-auto flex flex-wrap items-center gap-3">
                  <Button type="button" variant="secondary" className="px-4 py-2.5" onClick={() => setEditing(r.space.id)} aria-label={`Edit ${r.space.name}`}>Edit</Button>
                  {r.space.id !== LAB_SPACE_ID && r.space.id !== LOUNGE_SPACE_ID && <MoveToTrash kind="space" id={r.space.id} label={r.space.name} />}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      {row && members && <SpaceEditor row={row} allMembers={members} onClose={() => setEditing(null)} />}
      {creating && members && <CreateSpaceDialog allMembers={members} onClose={() => setCreating(false)} />}
    </section>
  );
}
