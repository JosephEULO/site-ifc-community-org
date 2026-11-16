import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { addResource, addResourceVersion, COMMUNITY_IS_DEMO, liveSessionIdFromLink, removeResource, RESOURCE_CATEGORIES, resourceDownload, setResourceImage, updateResource, type Resource, type ResourceVersion } from '@/core/community';
import type { MockStill } from '@/core/types';
import { PictureEditButton } from '../media/PictureEditor';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate } from '@/core/permissions';
import { TIERS } from '@/core/membership/tiers';
import type { TierId } from '@/core/membership/moduleAccess';
import { listResources } from '@/core/community';
import { Button, ButtonLink, Card, EmptyState, ErrorList, fieldLabelClass, Icon, inputClass, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { AdminDialog } from '../admin/AdminDialog';
import { ReportCardTeaser } from '../reportCard/ReportCardTeaser';
import { fmtNumber, t, useT } from '@/core/i18n';
import { resourceCategoryText } from './labels';

const size = (b: number | null) => (b == null ? '' : b > 1_000_000
  ? t('community:ResourcesPage.sizeMb', { n: fmtNumber(b / 1_000_000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
  : t('community:ResourcesPage.sizeKb', { n: fmtNumber(Math.round(b / 1000)) }));

function OpenButton({ resource, version }: { resource: Resource; version: ResourceVersion }) {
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

function ResourceDialog({ resource, onClose }: { resource?: Resource; onClose: () => void }) {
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
  const [errors, setErrors] = useState<string[]>([]);
  const save = useMutation({
    mutationFn: async () => resource
      ? addResourceVersion(viewer, resource.id, { linkUrl, fileName, note })
      : addResource(viewer, { title, description, categoryId, minTier: minTier || null, linkUrl, fileName, note }),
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

function resourceStill(r: Resource): MockStill {
  const [from, to] = CATEGORY_TONES[r.categoryId] ?? ['#2a2118', '#0b0b0d'];
  return { from, to, alt: r.title, ...(r.image ? { src: r.image.src, focusX: r.image.focusX, focusY: r.image.focusY, zoom: r.image.zoom } : {}) };
}

/** The picture beside a listing (Joey, 2026-11-15), or its category's tile until staff add one. */
function ResourceThumb({ resource: r }: { resource: Resource }) {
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

function EditResourceDialog({ resource, onClose }: { resource: Resource; onClose: () => void }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [title, setTitle] = useState(resource.title);
  const [description, setDescription] = useState(resource.description);
  const [categoryId, setCategoryId] = useState(resource.categoryId);
  const [minTier, setMinTier] = useState<TierId | ''>(resource.minTier ?? '');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const done = (r: { ok: boolean; errors?: string[] }) => { if (!r.ok) return setErrors(r.errors ?? []); void qc.invalidateQueries({ queryKey: ['resources'] }); onClose(); };
  const save = useMutation({ mutationFn: () => updateResource(viewer, resource.id, { title, description, categoryId, minTier: minTier || null }), onSuccess: done });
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

function ResourcePictureButton({ resource: r }: { resource: Resource }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const refresh = useRefreshAfterPicture();
  return (
    <PictureEditButton
      slot="avatar"
      trigger="button"
      shape="square"
      label={r.image ? t('ResourcePictureButton.change') : t('ResourcePictureButton.add')}
      ownerLabel={r.title}
      owner={{ kind: 'resource', id: r.id }}
      current={resourceStill(r)}
      className="px-3 py-1.5"
      onSave={async (p) => refresh(await setResourceImage(viewer, r.id, p ? { src: p.src, focusX: p.focusX, focusY: p.focusY, zoom: p.zoom } : null))}
    />
  );
}

/** The shared library: agreements, releases, call sheets and templates, with every version kept (milestone 8). */
export function ResourcesPage() {
  const { t } = useT('community');
  const { viewer, account } = useViewer();
  const { data, isLoading } = useQuery({ queryKey: ['resources', account.id], queryFn: () => listResources(viewer) });
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const [dialog, setDialog] = useState<null | { resource?: Resource }>(null);
  const [editing, setEditing] = useState<Resource | null>(null);
  const team = canModerate(viewer);
  if (!viewer.member) return <EmptyState page title={t('ResourcesPage.signInTitle')} action={<ButtonLink to="/sign-in" variant="secondary">{t('signIn')}</ButtonLink>} />;
  const shown = (data ?? []).filter((r) => (!category || r.categoryId === category) && (!q.trim() || `${r.title} ${r.description}`.toLowerCase().includes(q.trim().toLowerCase())));
  const anyLocked = (data ?? []).some((r) => !r.canOpen);
  return (
    <div>
      <PageHeader eyebrow={t('ResourcesPage.eyebrow')} title={t('ResourcesPage.title')} actions={<div className="flex flex-wrap items-center gap-3">{COMMUNITY_IS_DEMO && <MockBadge>{t('ResourcesPage.sampleFiles')}</MockBadge>}{team && <Button type="button" onClick={() => setDialog({})}>{t('ResourceDialog.addTitle')}</Button>}</div>}>
        {t('ResourcesPage.intro')}
      </PageHeader>
      <ReportCardTeaser />
      {anyLocked && <p role="note" className="mb-4 flex items-center gap-2 border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm"><Icon name="lock" className="size-4 shrink-0 text-tungsten" /><span className="min-w-0 break-words">{t('ResourcesPage.lockedNote')}</span> <a href="/settings#membership" className="ms-auto text-tungsten hover:underline">{t('seeTiers')}</a></p>}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <label className="flex-1"><span className="sr-only">{t('ResourcesPage.search')}</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('ResourcesPage.search')} className={inputClass} /></label>
        <label><span className="sr-only">{t('ResourceDialog.category')}</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}><option value="">{t('ResourcesPage.allCategories')}</option>{RESOURCE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{resourceCategoryText(c.id)}</option>)}</select>
        </label>
      </div>
      {isLoading ? <Skeleton className="h-40" /> : shown.length === 0 ? <EmptyState level="h2" title={t('ResourcesPage.emptyTitle')}>{team ? t('ResourcesPage.emptyTeam') : t('ResourcesPage.emptyMember')}</EmptyState> : (
        <ul className="flex flex-col gap-3">
          {shown.map((r) => {
            const [latest, ...older] = r.versions;
            return (
              <li key={r.id} id={r.id}>
                <Card className="flex gap-4 p-4 sm:gap-5 sm:p-5">
                  <ResourceThumb resource={r} />
                  <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="label-caps text-muted">{resourceCategoryText(r.categoryId)}</p>
                      <h2 className="mt-1 font-display text-2xl">{r.title}</h2>
                      {r.description && <p className="mt-1 text-sm text-text/90">{r.description}</p>}
                      <p className="mt-1 text-xs text-muted">{t('ResourcesPage.version', { n: r.currentVersion })}{latest ? ` · ${latest.fileName}${latest.sizeBytes ? ` · ${size(latest.sizeBytes)}` : ''}` : ''}{r.minTier ? ` · ${t('ResourceDialog.tierAndUp', { tier: TIERS.find((x) => x.id === r.minTier)?.name })}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {latest ? <OpenButton resource={r} version={latest} /> : <span className="inline-flex items-center gap-1 text-xs text-muted"><Icon name="lock" className="size-3.5" />{t('ResourcesPage.locked')}</span>}
                    </div>
                  </div>
                  {team && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => setEditing(r)}>{t('common:edit')}{" "}<span className="sr-only">{r.title}</span></Button>
                      <ResourcePictureButton resource={r} />
                      <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => setDialog({ resource: r })}>{t('ResourcesPage.newVersion')}{" "}<span className="sr-only">{t('ResourcesPage.srOf', { title: r.title })}</span></Button>
                    </div>
                  )}
                  {older.length > 0 && (
                    <details className="mt-3 text-sm">
                      <summary className="cursor-pointer text-muted">{t('ResourcesPage.earlier', { count: older.length })}</summary>
                      <ul className="mt-2 flex flex-col gap-2">{older.map((v) => <li key={v.version} className="flex flex-wrap items-center gap-3">{t('ResourcesPage.version', { n: v.version })}{v.note && <span className="text-muted">· {v.note}</span>}<OpenButton resource={r} version={v} /></li>)}</ul>
                    </details>
                  )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {dialog && <ResourceDialog resource={dialog.resource} onClose={() => setDialog(null)} />}
      {editing && <EditResourceDialog resource={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
