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
import { useAdminMutation } from './useAdminMutation';
import { tierLabel } from './adminFormat';
import { CreateSpaceDialog } from './CreateSpaceDialog';
import { keepEscapeInEditor, RichTextField } from '@/features/richtext';
import { MoveToTrash } from './MoveToTrash';
import { SpaceRequestsSection } from './SpaceRequestsSection';
import { isSuperAdmin } from '@/core/permissions';
import { fmtNumber, Trans, useT } from '@/core/i18n';

const inputClass = 'w-full border border-line bg-[var(--color-input)] px-3 py-2.5 text-sm text-text focus:border-tungsten focus:outline-none not-[select]:[unicode-bidi:plaintext]';
const labelClass = 'flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';
const editableVisibility: SpaceVisibility[] = ['public', 'members', 'private'];

type Row = AdminSettings['spaces'][number];

function SpaceEditor({ row, allMembers, onClose }: { row: Row; allMembers: Member[]; onClose: () => void }) {
  const { t } = useT('admin');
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
          <Dialog.Title className="font-display text-3xl break-words">{t('SpaceEditor.title', { name: space.name })}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted">{t('SpaceEditor.description')}</Dialog.Description>
          <form
            className="mt-5 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (visibilityChanged && !confirming) return setConfirming(true);
              save.run(undefined);
            }}
          >
            <label className={labelClass}>{t('SpaceForm.name')}<input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} /></label>
            <label className={labelClass}>{t('SpaceForm.tagline')}<input value={tagline} onChange={(e) => setTagline(e.target.value)} className={inputClass} /></label>
            <div className={labelClass}><span id={`desc-${space.id}`}>{t('SpaceForm.description')}</span><RichTextField labelId={`desc-${space.id}`} value={description} onChange={setDescription} maxLength={600} variant="full" size="sm" /></div>
            <label className={labelClass}>
              {t('SpaceForm.whoCanJoin')}
              {isLab ? (
                <span className="text-sm normal-case tracking-normal text-text/85">{t('SpaceEditor.labOnly')}</span>
              ) : (
                <select value={visibility} onChange={(e) => { setVisibility(e.target.value as SpaceVisibility); setConfirming(false); }} className={inputClass}>
                  {editableVisibility.map((v) => <option key={v} value={v}>{t(`visibility.${v}`)}</option>)}
                </select>
              )}
            </label>
            {!isLab && <p className="-mt-2 text-xs text-muted">{t(`visibilityExplainer.${visibility}`)}</p>}
            {!isLab && !isLounge && (
              <label className={labelClass}>{t('SpaceEditor.tierNeeded')}
                <select value={minTier} onChange={(e) => setMinTier(e.target.value as Tier['id'])} className={inputClass}>
                  {TIERS.map((x) => <option key={x.id} value={x.id}>{x.id === 'community' ? t('SpaceEditor.everyMember') : t('tierAndUp', { tier: tierLabel(x.id) })}</option>)}
                </select>
                <span className="normal-case tracking-normal text-xs font-normal">{t('SpaceEditor.tierHint')}</span>
              </label>
            )}
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('SpaceForm.moderators')}</legend>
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
                <Trans t={t} i18nKey="SpaceEditor.confirmVisibility" values={{ from: t(`visibility.${space.visibility}`), to: t(`visibility.${visibility}`) }} components={{ strong: <strong /> }} />
              </p>
            )}
            {save.errors.length > 0 && <ul role="alert" className="list-disc ps-5 text-sm text-danger">{save.errors.map((m) => <li key={m}>{m}</li>)}</ul>}
            <div className="flex flex-wrap justify-end gap-3">
              <Dialog.Close asChild><Button type="button" variant="ghost">{t('common:cancel')}</Button></Dialog.Close>
              <Button type="submit" disabled={save.pending}>{save.pending ? t('common:saving') : confirming ? t('SpaceEditor.confirmSave') : t('SpaceEditor.saveChanges')}</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Space settings: details, who can join, and moderators. */
export function SpacesPanel() {
  const { t } = useT('admin');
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
          <h2 id="spaces-h" className="font-display text-3xl">{t('SpacesPanel.title')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t('SpacesPanel.intro')}</p>
        </div>
        <Button type="button" onClick={() => setCreating(true)} disabled={!members}>{t('SpacesPanel.create')}</Button>
      </div>
      {isSuperAdmin(viewer) && <SpaceRequestsSection />}
      <ul className="grid gap-4 lg:grid-cols-2">
        {data.spaces.map((r) => {
          return (
            <li key={r.space.id}>
              <Card className="flex h-full flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-display text-2xl leading-tight">{r.space.name}</h3>
                  <Pill tone={r.space.visibility === 'application' ? 'lab' : 'neutral'}>{t(`visibility.${r.space.visibility}`)}</Pill>
                </div>
                <p className="text-sm text-text/85">{r.space.tagline}</p>
                <p className="text-xs text-muted">
                  {t('SpacesPanel.memberCount', { count: r.memberCount, n: fmtNumber(r.memberCount) })} · {t('SpacesPanel.moderators', { names: r.moderators.length ? r.moderators.map((m) => m.displayName).join(', ') : t('SpacesPanel.none') })}
                </p>
                <div className="mt-auto flex flex-wrap items-center gap-3">
                  <Button type="button" variant="secondary" className="px-4 py-2.5" onClick={() => setEditing(r.space.id)} aria-label={t('SpacesPanel.editLabel', { name: r.space.name })}>{t('common:edit')}</Button>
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
