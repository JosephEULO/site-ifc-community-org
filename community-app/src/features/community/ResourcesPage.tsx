import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { COMMUNITY_IS_DEMO, RESOURCE_CATEGORIES, setResourceImage, type Resource } from '@/core/community';
import { PictureEditButton } from '../media/PictureEditor';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate } from '@/core/permissions';
import { TIERS } from '@/core/membership/tiers';
import { listResources } from '@/core/community';
import { Button, ButtonLink, Card, EmptyState, Icon, inputClass, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { ReportCardTeaser } from '../reportCard/ReportCardTeaser';
import { useT } from '@/core/i18n';
import { resourceCategoryText } from './labels';
import { EditResourceDialog, OpenButton, ResourceDialog, resourceStill, ResourceThumb, size } from './ResourceParts';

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
