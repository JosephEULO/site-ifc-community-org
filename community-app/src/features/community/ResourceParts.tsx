/**
 * The resource library's pieces shared by the Resources page and a Room's Resources tab (Room features, Nov 29, 2026):
 * the open button, the picture beside a listing, and the add and edit dialogs.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { addResource, addResourceVersion, liveSessionIdFromLink, removeResource, RESOURCE_CATEGORIES, resourceDownload, updateResource, type Resource, type ResourceVersion } from '@/core/community';
import type { MockStill, Space } from '@/core/types';
import { useViewer } from '@/core/auth/useViewer';
import { TIERS } from '@/core/membership/tiers';
import type { TierId } from '@/core/membership/moduleAccess';
import { getSpaces, spaceModuleOn } from '@/core/api';
import { Button, ButtonLink, ErrorList, fieldLabelClass, Icon, inputClass } from '@/design-system';
import { AdminDialog } from '../admin/AdminDialog';
import { fmtNumber, t, useT } from '@/core/i18n';
import { resourceCategoryText } from './labels';

export const size = (b: number | null) => (b == null ? '' : b > 1_000_000
  ? t('community:ResourcesPage.sizeMb', { n: fmtNumber(b / 1_000_000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
  : t('community:ResourcesPage.sizeKb', { n: fmtNumber(Math.round(b / 1000)) }));

export function OpenButton({ resource, version }: { resource: Resource; version: ResourceVersion }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const [note, setNote] = useState<string | null>(null);
  // A Live replay opens its session's page here on the site: the replay, the chat and the questions (Joey, 2026-11-15).
  const liveId = resource.categoryId === 'live-replays' ? liveSessionIdFromLink(version.linkUrl) : null;
  if (liveId) return <ButtonLink to={`/live/${liveId}`} variant="secondary" className="px-3 py-1.5">{t('OpenButton.watchReplay')}<span className="sr-only">: {resource.title}</span></ButtonLink>;
  const open = async () => {
    const url = await resourceDownload(viewer, resource.id, version);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else setNote(t('OpenButton.previewNote'));
  };
  return (
    <span className="inline-flex flex-col">
      <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={() => void open()}>
        {version.linkUrl ? t('common:open') : t('OpenButton.download')}{" "}<span className="sr-only">{t('OpenButton.srVersion', { title: resource.title, version: version.version })}</span>
      </Button>
      {note && <span role="status" className="mt-1 text-xs text-muted">{note}</span>}
    </span>
  );
}

/** Rooms whose Resources tab is on (Room features), plus the Room a resource is already filed under. */
function useResourceRooms(keep?: string | null): Space[] {
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['spaces', 'resource-rooms', account.id], queryFn: () => getSpaces(viewer) });
  return (data ?? []).filter((s) => s.id !== 'lab' && (spaceModuleOn(s, 'resources') || s.id === keep));
}

/** Where a resource is filed: the whole community, or one Room whose Resources tab is on. Hidden while no Room has one. */
function RoomSelect({ rooms, value, onChange }: { rooms: Space[]; value: string; onChange: (v: string) => void }) {
  const { t } = useT('community');
  if (rooms.length === 0) return null;
  return (
    <label className={fieldLabelClass}>{t('ResourceDialog.room')}
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
        <option value="">{t('ResourceDialog.wholeCommunity')}</option>
        {rooms.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>
  );
}

/** Add a resource, or a new version of one. From a Room's Resources tab, spaceId files it under that Room. */
export function ResourceDialog({ resource, spaceId, onClose }: { resource?: Resource; spaceId?: string; onClose: () => void }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState(RESOURCE_CATEGORIES[0]!.id);
  const [minTier, setMinTier] = useState<TierId | ''>('');
  const [linkUrl, setLinkUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [note, setNote] = useState('');
  const [room, setRoom] = useState(spaceId ?? '');
  const rooms = useResourceRooms(spaceId);
  const [errors, setErrors] = useState<string[]>([]);
  const save = useMutation({
    mutationFn: async () => resource
      ? addResourceVersion(viewer, resource.id, { linkUrl, fileName, note })
      : addResource(viewer, { title, description, categoryId, minTier: minTier || null, linkUrl, fileName, note, ...(room ? { spaceId: room } : {}) }),
    onSuccess: (r) => { if (!r.ok) return setErrors(r.errors); void qc.invalidateQueries({ queryKey: ['resources'] }); onClose(); },
  });
  return (
    <AdminDialog title={resource ? t('ResourceDialog.newVersionOf', { title: resource.title }) : t('ResourceDialog.addTitle')} description={resource ? t('ResourceDialog.newVersionDescription') : t('ResourceDialog.addDescription')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {errors.length > 0 && <ErrorList errors={errors} />}
        {!resource && (
          <>
            <label className={fieldLabelClass}>{t('ResourceDialog.title')}<input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
            <label className={fieldLabelClass}>{t('ResourceDialog.whatFor')}<textarea value={description} rows={3} maxLength={1000} onChange={(e) => setDescription(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={fieldLabelClass}>{t('ResourceDialog.category')}
                <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`}>{RESOURCE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{resourceCategoryText(c.id)}</option>)}</select>
              </label>
              <label className={fieldLabelClass}>{t('ResourceDialog.whoCanOpen')}
                <select value={minTier} onChange={(e) => setMinTier(e.target.value as TierId | '')} className={`${inputClass} mt-1 normal-case tracking-normal`}>
                  <option value="">{t('ResourceDialog.everyone')}</option>
                  {TIERS.filter((x) => x.id !== 'community' && x.id !== 'storyteller').map((x) => <option key={x.id} value={x.id}>{t('ResourceDialog.tierAndUp', { tier: x.name })}</option>)}
                </select>
              </label>
            </div>
            <RoomSelect rooms={rooms} value={room} onChange={setRoom} />
          </>
        )}
        <label className={fieldLabelClass}>{t('ResourceDialog.link')}<input type="url" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://drive.google.com/…" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label> {/* i18n-ignore: an address */}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldLabelClass}>{t('ResourceDialog.fileName')}<input value={fileName} maxLength={160} onChange={(e) => setFileName(e.target.value)} placeholder={t('ResourceDialog.fileNamePlaceholder')} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
          <label className={fieldLabelClass}>{t('ResourceDialog.whatChanged')}<input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        </div>
        <p className="text-xs text-muted">{t('ResourceDialog.uploadNote')}</p>
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.isPending}>{resource ? t('ResourceDialog.addVersion') : t('ResourceDialog.addResource')}</Button></div>
      </form>
    </AdminDialog>
  );
}

/** Each category's own tile colours, shown when a resource has no picture yet. */
const CATEGORY_TONES: Record<string, [string, string]> = {
  agreements: ['#6b4f1d', '#1b140a'], releases: ['#1f4d5c', '#0b161a'], 'call-sheets': ['#4a2f5e', '#140d1a'],
  budgets: ['#2f5a33', '#0c160d'], guides: ['#5e2a2a', '#1a0b0b'], templates: ['#3a3f4f', '#0f1015'],
};

export function resourceStill(r: Resource): MockStill {
  const [from, to] = CATEGORY_TONES[r.categoryId] ?? ['#2a2118', '#0b0b0d'];
  return { from, to, alt: r.title, ...(r.image ? { src: r.image.src, focusX: r.image.focusX, focusY: r.image.focusY, zoom: r.image.zoom } : {}) };
}

/** The picture beside a listing (Joey, 2026-11-15), or its category's tile until staff add one. */
export function ResourceThumb({ resource: r }: { resource: Resource }) {
  const s = resourceStill(r);
  return (
    <span className="relative block size-20 shrink-0 overflow-hidden rounded-xl border border-line sm:size-28" style={{ background: `linear-gradient(135deg, ${s.from}, ${s.to})` }}>
      {s.src ? (
        <img src={s.src} alt="" className="size-full object-cover" style={{ objectPosition: `${s.focusX ?? 50}% ${s.focusY ?? 50}%`, transform: `scale(${s.zoom ?? 1})` }} />
      ) : (
        <span aria-hidden className="grid size-full place-items-center text-white/85"><Icon name="resources" className="size-8 sm:size-10" /></span>
      )}
    </span>
  );
}

export function EditResourceDialog({ resource, onClose }: { resource: Resource; onClose: () => void }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [title, setTitle] = useState(resource.title);
  const [description, setDescription] = useState(resource.description);
  const [categoryId, setCategoryId] = useState(resource.categoryId);
  const [minTier, setMinTier] = useState<TierId | ''>(resource.minTier ?? '');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [room, setRoom] = useState(resource.spaceId ?? '');
  const rooms = useResourceRooms(resource.spaceId);
  const [errors, setErrors] = useState<string[]>([]);
  const done = (r: { ok: boolean; errors?: string[] }) => { if (!r.ok) return setErrors(r.errors ?? []); void qc.invalidateQueries({ queryKey: ['resources'] }); onClose(); };
  // The Room is sent only when the picker shows, so an edit with no Room features on leaves it as it is.
  const save = useMutation({ mutationFn: () => updateResource(viewer, resource.id, { title, description, categoryId, minTier: minTier || null, ...(rooms.length ? { spaceId: room || null } : {}) }), onSuccess: done });
  const remove = useMutation({ mutationFn: () => removeResource(viewer, resource.id), onSuccess: done });
  return (
    <AdminDialog title={t('EditResourceDialog.title', { title: resource.title })} description={t('EditResourceDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <label className={fieldLabelClass}>{t('ResourceDialog.title')}<input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>{t('ResourceDialog.whatFor')}<textarea value={description} rows={3} maxLength={1000} onChange={(e) => setDescription(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldLabelClass}>{t('ResourceDialog.category')}
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`}>{RESOURCE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{resourceCategoryText(c.id)}</option>)}</select>
          </label>
          <label className={fieldLabelClass}>{t('ResourceDialog.whoCanOpen')}
            <select value={minTier} onChange={(e) => setMinTier(e.target.value as TierId | '')} className={`${inputClass} mt-1 normal-case tracking-normal`}>
              <option value="">{t('ResourceDialog.everyone')}</option>
              {TIERS.filter((x) => x.id !== 'community' && x.id !== 'storyteller').map((x) => <option key={x.id} value={x.id}>{t('ResourceDialog.tierAndUp', { tier: x.name })}</option>)}
            </select>
          </label>
        </div>
        <RoomSelect rooms={rooms} value={room} onChange={setRoom} />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          {confirmRemove ? (
            <span className="flex flex-wrap items-center gap-2 text-sm">{t('EditResourceDialog.removeQuestion')}
              <Button type="button" variant="danger" className="px-3 py-1.5" disabled={remove.isPending} onClick={() => remove.mutate()}>{t('EditResourceDialog.yesRemove')}</Button>
              <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => setConfirmRemove(false)}>{t('EditResourceDialog.keep')}</Button>
            </span>
          ) : <Button type="button" variant="ghost" className="px-3 py-1.5 text-danger" onClick={() => setConfirmRemove(true)}>{t('EditResourceDialog.remove')}</Button>}
          <span className="flex flex-wrap gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.isPending}>{t('EditResourceDialog.save')}</Button></span>
        </div>
      </form>
    </AdminDialog>
  );
}

