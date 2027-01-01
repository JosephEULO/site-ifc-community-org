/**
 * Admin, Chapters (Joey, Nov 18; Nov 20: each chapter its own site, one template, pages switched per chapter, guest
 * preview). The Super Admin sets chapters up: name, subdomain, area, description, time zone, language, linked Space,
 * open or closed, guest preview, which pages its site shows, its order, and its Coordinators. A coordinator edits their
 * chapter's description and cover, and moderates its Space while they coordinate it.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { getSpaces, isModuleOn, listAllMembers } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import {
  BASE_DOMAIN, CHAPTER_LANGUAGES, CHAPTER_MODULE_IDS, addCoordinator, chapterPreviewPath, chapterSiteUrl, draftOf, listChapters, moveChapter,
  createChapterRooms, planChapterRooms, removeChapter, removeCoordinator, saveChapter, setChapterArchived, setChapterCover, setChapterModule, setChapterPicture, slugFor,
  timeZones, type Chapter, type ChapterDraft,
} from '@/core/chapters';
import { fmtNumber, isLanguage, languageMeta, useT } from '@/core/i18n';
import { isSuperAdmin } from '@/core/permissions';
import type { WriteResult } from '@/core/profile/schema';
import { Button, Card, Skeleton } from '@/design-system';
import { ChapterAreas, ChapterInvites } from '@/features/chapters/ChapterAccess';
import { CHAPTER_COVER_SHAPE } from '@/features/chapters/ChapterCover';
import { useChaptersKey } from '@/features/chapters/useChaptersKey';
import { PictureEditButton } from '@/features/media/PictureEditor';
import { AdminDialog, Errors, inputClass, labelClass } from './AdminDialog';
import { ChapterLeadershipAdmin } from './ChapterLeadershipAdmin';

/**
 * Whether a chapter's subdomain answers yet. The browser asks the address itself (no Cloudflare API key needed): an
 * answer means its DNS and certificate are in place. A new or renamed chapter's address is connected in Cloudflare
 * (Pages custom domain); until then this says so. Only on the real domain: elsewhere there are no chapter subdomains.
 */
function SubdomainStatus({ slug }: { slug: string }) {
  const { t } = useT('admin');
  const host = typeof window === 'undefined' ? '' : window.location.hostname.toLowerCase();
  const onDomain = host === BASE_DOMAIN || host.endsWith(`.${BASE_DOMAIN}`);
  const { data } = useQuery({
    queryKey: ['chapters', 'subdomain', slug], enabled: onDomain, staleTime: 5 * 60e3, retry: false,
    queryFn: async () => { try { await fetch(`${chapterSiteUrl(slug)}/`, { mode: 'no-cors', cache: 'no-store' }); return true; } catch { return false; } },
  });
  if (!onDomain || data === undefined) return null;
  return <span className={data ? 'text-tungsten' : undefined}>{data ? t('Chapters.subdomainLive') : t('Chapters.subdomainNotYet')}</span>;
}

function ChapterForm({ chapter, onClose, onSaved }: { chapter: Chapter | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const { data: spaces = [] } = useQuery({ queryKey: ['spaces', ...key], queryFn: () => getSpaces(viewer) });
  const [d, setD] = useState<ChapterDraft>(() => chapter ? draftOf(chapter)
    : { slug: '', name: '', area: '', description: '', spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: false, guestPreview: false });
  const [zones] = useState(() => timeZones());
  const [slugTouched, setSlugTouched] = useState(Boolean(chapter));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<ChapterDraft>) => setD((x) => ({ ...x, ...patch }));
  return (
    <AdminDialog title={chapter ? t('Chapters.editTitle', { name: chapter.name }) : t('Chapters.addTitle')} description={t('Chapters.formDescription')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await saveChapter(viewer, chapter?.id ?? null, d);
        setBusy(false);
        if (!r.ok) return setErrors(r.errors);
        onSaved();
        onClose();
      }}>
        <label className={labelClass}>{t('Chapters.name')}
          <input className={inputClass} value={d.name} maxLength={80} required
            onChange={(e) => set({ name: e.target.value, ...(slugTouched ? {} : { slug: slugFor(e.target.value) }) })} />
        </label>
        <label className={labelClass}>{t('Chapters.slug')}
          <input className={inputClass} value={d.slug} maxLength={32} required autoCapitalize="none" spellCheck={false}
            onChange={(e) => { setSlugTouched(true); set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }); }} />
          {/* i18n-ignore: the chapter site's address, not wording */}
          <span className="normal-case tracking-normal text-xs font-normal text-muted break-all">{`${d.slug || '…'}.${BASE_DOMAIN}`}</span>
        </label>
        <label className={labelClass}>{t('Chapters.area')}
          <input className={inputClass} value={d.area} maxLength={80} onChange={(e) => set({ area: e.target.value })} />
        </label>
        <label className={labelClass}>{t('Chapters.description')}
          <textarea className={`${inputClass} min-h-24`} value={d.description} maxLength={1000} onChange={(e) => set({ description: e.target.value })} />
        </label>
        <label className={labelClass}>{t('Chapters.space')}
          <select className={inputClass} value={d.spaceId ?? ''} onChange={(e) => set({ spaceId: e.target.value || null })}>
            <option value="">{t('Chapters.noSpace')}</option>
            {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <span className="normal-case tracking-normal text-xs font-normal text-muted">{t('Chapters.spaceHint')}</span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>{t('Chapters.timeZone')}
            <select className={inputClass} value={d.timeZone} onChange={(e) => set({ timeZone: e.target.value })}>
              {(zones.includes(d.timeZone) ? zones : [d.timeZone, ...zones]).map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('Chapters.language')}
            <select className={inputClass} value={d.language} onChange={(e) => set({ language: e.target.value as ChapterDraft['language'] })}>
              {CHAPTER_LANGUAGES.filter(isLanguage).map((l) => <option key={l} value={l}>{languageMeta(l).native}</option>)}
            </select>
          </label>
        </div>
        <div className="flex items-start gap-3 text-sm">
          <input id="chapter-open" type="checkbox" className="mt-1 size-4 accent-tungsten" checked={d.isOpen} aria-describedby="chapter-open-hint" onChange={(e) => set({ isOpen: e.target.checked })} />
          <span className="min-w-0"><label htmlFor="chapter-open" className="font-medium">{t('Chapters.open')}</label><span id="chapter-open-hint" className="block text-xs text-muted">{t('Chapters.openHint')}</span></span>
        </div>
        <div className="flex items-start gap-3 text-sm">
          <input id="chapter-guests" type="checkbox" className="mt-1 size-4 accent-tungsten" checked={d.guestPreview} aria-describedby="chapter-guests-hint" onChange={(e) => set({ guestPreview: e.target.checked })} />
          <span className="min-w-0"><label htmlFor="chapter-guests" className="font-medium">{t('Chapters.guestPreview')}</label><span id="chapter-guests-hint" className="block text-xs text-muted">{t('Chapters.guestPreviewHint')}</span></span>
        </div>
        <Errors errors={errors} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit" disabled={busy}>{chapter ? t('Chapters.save') : t('Chapters.add')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

/** Which pages a chapter's site shows (Nov 20). The community-wide switch in Modules still has to be on too. */
function ChapterModules({ chapter, onChanged }: { chapter: Chapter; onChanged: () => void }) {
  const { t } = useT('admin');
  const { t: tApp } = useT('app');
  const { viewer } = useViewer();
  const [errors, setErrors] = useState<string[]>([]);
  const onCount = CHAPTER_MODULE_IDS.filter((id) => chapter.modules[id]).length;
  return (
    <details className="group">
      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.14em] text-muted hover:text-text">
        {t('Chapters.pages', { on: onCount, all: CHAPTER_MODULE_IDS.length })}
      </summary>
      <p className="mt-2 text-xs text-muted">{t('Chapters.pagesHint')}</p>
      <ul className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3" aria-label={t('Chapters.pagesOf', { name: chapter.name })}>
        {CHAPTER_MODULE_IDS.map((id) => (
          <li key={id}>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-tungsten" checked={chapter.modules[id] === true}
                onChange={async (e) => { setErrors([]); const r = await setChapterModule(viewer, chapter.id, id, e.target.checked); if (!r.ok) setErrors(r.errors); onChanged(); }} />
              <span className="min-w-0 break-words">{tApp(`Modules.${id}`)}</span>
            </label>
          </li>
        ))}
      </ul>
      <Errors errors={errors} />
    </details>
  );
}

function Coordinators({ chapter, onChanged }: { chapter: Chapter; onChanged: () => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const { data: members } = useQuery({ queryKey: ['admin-all-members'], queryFn: () => listAllMembers(viewer) });
  const [pick, setPick] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const run = async (action: () => Promise<WriteResult<true>>) => {
    setErrors([]);
    const r = await action();
    if (!r.ok) setErrors(r.errors); else { setPick(''); onChanged(); }
  };
  const byId = new Map((members ?? []).map((m) => [m.id, m]));
  const choices = (members ?? []).filter((m) => !m.isAi && !chapter.coordinatorIds.includes(m.id)).sort((a, b) => a.displayName.localeCompare(b.displayName));
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{t('Chapters.coordinators')}</p>
      {chapter.coordinatorIds.length === 0 ? <p className="text-sm text-muted">{t('Chapters.noCoordinators')}</p> : (
        <ul className="flex flex-wrap gap-2" aria-label={t('Chapters.coordinatorsOf', { name: chapter.name })}>
          {chapter.coordinatorIds.map((id) => (
            <li key={id} className="flex max-w-full items-center gap-2 border border-line px-2 py-1 text-sm">
              <span className="min-w-0 break-words">{byId.get(id)?.displayName ?? t('Chapters.aMember')}</span>
              <button type="button" className="text-xs text-muted hover:text-text" aria-label={t('Chapters.removeCoordinator', { name: byId.get(id)?.displayName ?? '' })}
                onClick={() => void run(() => removeCoordinator(viewer, chapter.id, id))}>{t('Chapters.remove')}</button>
            </li>
          ))}
        </ul>
      )}
      {/* Phones: the member list gets the full width, so names aren't cut off (Governor report 40). */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className={`${labelClass} w-full min-w-0 sm:flex-1`}>{t('Chapters.addCoordinator')}
          <select className={inputClass} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">{t('Chapters.pickMember')}</option>
            {choices.map((m) => <option key={m.id} value={m.id}>{m.displayName}{m.location ? ` · ${m.location}` : ''}</option>)}
          </select>
        </label>
        <Button type="button" variant="secondary" className="self-start px-3 py-2 sm:self-auto" disabled={!pick} onClick={() => void run(() => addCoordinator(viewer, chapter.id, pick))}>
          {t('Chapters.makeCoordinator')}
        </Button>
      </div>
      <Errors errors={errors} />
    </div>
  );
}

/**
 * Chapter Rooms for chapters made before Rooms (owner, Dec 13: "one click, nobody runs SQL"): shows which Rooms would be
 * made, with their moderator and member counts (the dry run, which writes nothing), then makes them on a confirm. Safe to
 * press twice: chapters that have a Room are skipped. The Super Admin only (so is the data service's route).
 */
function ChapterRoomsBackfill() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof planChapterRooms>>>(null);
  const [done, setDone] = useState<number | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  if (!isModuleOn('chapter_rooms')) return null;
  const check = async () => { setBusy(true); setErrors([]); setDone(null); setPlan(await planChapterRooms(viewer)); setBusy(false); };
  const create = async () => {
    setBusy(true); setErrors([]);
    const r = await createChapterRooms(viewer);
    setBusy(false);
    if (!r.ok) return setErrors(r.errors);
    setDone(r.value.created); setPlan(null);
    void qc.invalidateQueries({ queryKey: ['chapters'] }); void qc.invalidateQueries({ queryKey: ['spaces'] });
  };
  return (
    <section aria-labelledby="chapter-rooms-h" className="mt-4 flex flex-col gap-3 border border-line p-4">
      <h3 id="chapter-rooms-h" className="font-medium">{t('Chapters.roomsTitle')}</h3>
      <p className="text-sm text-muted">{t('Chapters.roomsIntro')}</p>
      {!plan && <Button type="button" variant="secondary" className="self-start px-3 py-2" disabled={busy} onClick={() => void check()}>{t('Chapters.roomsCheck')}</Button>}
      {plan && plan.chapters.length === 0 && <p className="text-sm">{t('Chapters.roomsNone')}</p>}
      {plan && plan.chapters.length > 0 && (
        <>
          <p className="text-sm">{t('Chapters.roomsWould', { count: plan.chapters.length, n: fmtNumber(plan.chapters.length) })}</p>
          <ul className="flex flex-col gap-1 text-sm" aria-label={t('Chapters.roomsListLabel')}>
            {plan.chapters.map((c) => (
              <li key={c.chapterId} className="break-words">{t('Chapters.roomsLine', { name: c.name, moderators: fmtNumber(c.moderators), members: fmtNumber(c.members) })}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="px-3 py-2" disabled={busy} onClick={() => void create()}>{t('Chapters.roomsConfirm', { count: plan.chapters.length, n: fmtNumber(plan.chapters.length) })}</Button>
            <Button type="button" variant="ghost" className="px-3 py-2" disabled={busy} onClick={() => setPlan(null)}>{t('common:cancel')}</Button>
          </div>
        </>
      )}
      {done !== null && <p role="status" className="text-sm">{t('Chapters.roomsDone', { count: done, n: fmtNumber(done) })}</p>}
      <Errors errors={errors} />
    </section>
  );
}

export function ChaptersPanel() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const qc = useQueryClient();
  const superAdmin = isSuperAdmin(viewer);
  const { data, isLoading } = useQuery({ queryKey: ['chapters', 'list', ...key], queryFn: () => listChapters(viewer), enabled: superAdmin });
  const { data: spaces = [] } = useQuery({ queryKey: ['spaces', ...key], queryFn: () => getSpaces(viewer), enabled: superAdmin });
  const [editing, setEditing] = useState<null | { chapter: Chapter | null }>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  // Archive and Restore (switch chapter_archive_ui, off to start). Off: the Remove control, as before.
  const archiveUi = isModuleOn('chapter_archive_ui');
  const [errors, setErrors] = useState<string[]>([]);
  if (!superAdmin) return null;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['chapters'] });
  const run = async (action: () => Promise<WriteResult<true>>) => { setErrors([]); const r = await action(); if (!r.ok) setErrors(r.errors); refresh(); };

  return (
    <Card as="section" aria-labelledby="chapters-h" className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h2 id="chapters-h" className="font-display text-3xl">{t('Chapters.title')}</h2>
          <p className="mt-1 text-sm text-muted">{t('Chapters.intro')}</p>
        </div>
        <Button type="button" onClick={() => setEditing({ chapter: null })}>{t('Chapters.addChapter')}</Button>
      </div>
      {!isModuleOn('chapters') && <p className="mt-3 text-sm">{t('Chapters.off')} <Link to="/admin?tab=modules" className="text-tungsten hover:underline">{t('FrontSite.openModules')}</Link></p>}
      {!isModuleOn('guest_preview') && <p className="mt-2 text-sm text-muted">{t('Chapters.guestModuleOff')} <Link to="/admin?tab=modules" className="text-tungsten hover:underline">{t('FrontSite.openModules')}</Link></p>}
      <ChapterRoomsBackfill />
      <Errors errors={errors} />
      {isLoading || !data ? <Skeleton className="mt-4 h-48" /> : (
        <ol className="mt-4 divide-y divide-line" aria-label={t('Chapters.listLabel')}>
          {data.map((c, i) => (
            <li key={c.id} className="flex flex-col gap-3 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 break-words">
                  <p className="font-medium"><Link to={`/chapters/${c.slug}`} className="hover:underline">{c.name}</Link>{c.area && <span className="text-muted"> · {c.area}</span>}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    <span className={c.isOpen ? 'text-tungsten' : undefined}>{archiveUi && c.archivedAt ? t('Chapters.archived') : c.isOpen ? t('Chapters.isOpen') : t('Chapters.isClosed')}</span>
                    {' · '}{c.guestPreview ? t('Chapters.guestsOn') : t('Chapters.guestsOff')}
                    {' · '}{t('Chapters.memberCount', { count: c.memberCount, n: fmtNumber(c.memberCount) })} · {c.spaceId ? t('Chapters.linkedSpace', { name: spaces.find((s) => s.id === c.spaceId)?.name ?? '' }) : t('Chapters.noSpaceYet')}
                  </p>
                  <p className="mt-0.5 text-xs break-all">
                    <a href={chapterSiteUrl(c.slug)} className="text-tungsten hover:underline">{`${c.slug}.${BASE_DOMAIN}`}</a>
                    {' · '}<a href={chapterPreviewPath(c.slug)} className="text-tungsten hover:underline">{t('Chapters.previewHere')}</a>
                    {' · '}<SubdomainStatus slug={c.slug} />
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {archiveUi && c.archivedAt ? (
                    <Button type="button" variant="secondary" className="px-3 py-1" aria-label={t('Chapters.restoreLabel', { name: c.name })} onClick={() => void run(() => setChapterArchived(viewer, c.id, false))}>{t('Chapters.restore')}</Button>
                  ) : <>
                    <Button type="button" variant="ghost" className="px-2 py-1" disabled={i === 0} aria-label={t('Chapters.moveUp', { name: c.name })} onClick={() => void run(() => moveChapter(viewer, c.id, 'up'))}>↑</Button>
                    <Button type="button" variant="ghost" className="px-2 py-1" disabled={i === data.length - 1} aria-label={t('Chapters.moveDown', { name: c.name })} onClick={() => void run(() => moveChapter(viewer, c.id, 'down'))}>↓</Button>
                    <Button type="button" variant="secondary" className="px-3 py-1" aria-label={t('Chapters.editLabel', { name: c.name })} onClick={() => setEditing({ chapter: c })}>{t('Chapters.edit')}</Button>
                    <PictureEditButton slot="banner" trigger="button" label={t('Chapters.coverButton')} ownerLabel={t('chapters:coverOwner', { name: c.name })}
                      owner={{ kind: 'chapter', id: c.id }} current={c.cover} frame={CHAPTER_COVER_SHAPE} advice={t('chapters:coverAdvice')}
                      onSave={async (p) => { const r = await setChapterCover(viewer, c.id, p); refresh(); return r; }} />
                    <PictureEditButton slot="avatar" shape="round" trigger="button" label={t('Chapters.pictureButton')} ownerLabel={t('chapters:coverOwner', { name: c.name })}
                      owner={{ kind: 'chapter', id: c.id }} current={c.picture ?? c.cover}
                      onSave={async (p) => { const r = await setChapterPicture(viewer, c.id, p); refresh(); return r; }} />
                    {archiveUi
                      ? <Button type="button" variant="ghost" className="px-3 py-1" aria-label={t('Chapters.archiveLabel', { name: c.name })} onClick={() => setRemoving(c.id)}>{t('Chapters.archive')}</Button>
                      : <Button type="button" variant="ghost" className="px-3 py-1" aria-label={t('Chapters.removeLabel', { name: c.name })} onClick={() => setRemoving(c.id)}>{t('Chapters.remove')}</Button>}
                  </>}
                </div>
              </div>
              {archiveUi && !c.archivedAt && removing === c.id && (
                <div role="group" aria-label={t('Chapters.archiveLabel', { name: c.name })} className="flex flex-wrap items-center gap-3 border border-line p-3">
                  <p className="min-w-0 flex-1 break-words text-sm">{t('Chapters.archiveConfirm', { name: c.name })}</p>
                  <Button type="button" variant="secondary" className="px-3 py-2" onClick={() => { setRemoving(null); void run(() => setChapterArchived(viewer, c.id, true)); }}>{t('Chapters.archive')}</Button>
                  <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setRemoving(null)}>{t('common:cancel')}</Button>
                </div>
              )}
              {!archiveUi && removing === c.id && (
                <div role="group" aria-label={t('Chapters.removeLabel', { name: c.name })} className="flex flex-wrap items-center gap-3 border border-line p-3">
                  <p className="min-w-0 flex-1 break-words text-sm">{t('Chapters.removeConfirm', { name: c.name })}</p>
                  <Button type="button" variant="secondary" className="px-3 py-2" onClick={() => { setRemoving(null); void run(() => removeChapter(viewer, c.id)); }}>{t('Chapters.removeYes')}</Button>
                  <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setRemoving(null)}>{t('common:cancel')}</Button>
                </div>
              )}
              {!(archiveUi && c.archivedAt) && <>
                <ChapterModules chapter={c} onChanged={refresh} />
                <ChapterAreas chapter={c} onChanged={refresh} />
                <ChapterInvites chapter={c} onChanged={refresh} />
                <Coordinators chapter={c} onChanged={refresh} />
              </>}
            </li>
          ))}
        </ol>
      )}
      <ChapterLeadershipAdmin />
      {editing && <ChapterForm chapter={editing.chapter} onClose={() => setEditing(null)} onSaved={refresh} />}
    </Card>
  );
}
