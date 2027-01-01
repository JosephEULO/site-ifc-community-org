/**
 * Project details (Joey, 2026-11-28: "Allow an Image and banner upload, and a video embed link on the Create a Project
 * workflow", then "Add all of them"): an image for project cards, a banner for the project's page, a YouTube or Vimeo
 * link played on the page, logline and synopsis, timeline, pay type, a lookbook or pitch deck PDF, budget range,
 * production company, a crowdfunding or website link and target festivals. All optional, behind the project_details
 * switch, which starts off: off, none of this shows and the form is as before. Used in every layout.
 *
 * The image and banner upload like post images (the 'post-images' bucket, {member}/{file}.webp) and show through
 * signed links; the lookbook is a PDF in 'project-files'. The data service decides who may read each one.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { isModuleOn, uploadAdapterFor } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import {
  BUDGETS, emptyProjectDetails, getProjectSettings, lookbookLink, PAY_TYPES, PROJECT_DETAIL_LIMITS, uploadLookbook, videoEmbedUrl,
  type ProjectBudget, type ProjectDetails, type ProjectPayType,
} from '@/core/projectsDir';
import type { ProjectPreview } from '@/core/types';
import { currentLocale, useT } from '@/core/i18n';
import { Icon, Still } from '@/design-system';
import { inputClass, labelClass } from '@/features/admin/AdminDialog';
import { IMAGE_LIMITS, optimizeImage } from '@/features/media/imageOptimizer';
import { UploadError } from '@/features/media/uploadAdapter';
import { useSignedUrl } from '@/features/media/useSignedUrl';

const BUCKET = 'post-images';
const L = PROJECT_DETAIL_LIMITS;
const IMAGE_MB = L.maxImageBytes / (1024 * 1024);

/** Whether project details are on (Admin, Modules: Project details and media). */
export const projectDetailsOn = () => isModuleOn('project_details');

/** A project's details while the switch is on; undefined otherwise or when none were added. */
export const detailsOf = (p: Pick<ProjectPreview, 'details'>): ProjectDetails | undefined => (projectDetailsOn() ? p.details : undefined);

/** A stored project image through a signed link (the demo keeps a local address, shown as is). */
export function ProjectPicture({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const local = /^(blob:|data:|https?:)/.test(path);
  const { url } = useSignedUrl(BUCKET, local ? undefined : path);
  const src = local ? path : url;
  if (!src) return <span role="img" aria-label={alt} className={clsx('block animate-pulse bg-surface-2', className)} />;
  return <img src={src} alt={alt} loading="lazy" className={clsx('object-cover', className)} />;
}

/** A project card's picture: its uploaded image while the switch is on, otherwise the picture it always had. */
export function ProjectCardImage({ project, className, decorative }: { project: Pick<ProjectPreview, 'details' | 'still' | 'title'>; className?: string; decorative?: boolean }) {
  const { t } = useT('studioProjects');
  const image = detailsOf(project)?.image;
  if (!image) return <Still still={project.still} className={className} decorative={decorative} />;
  // Full width unless the caller gives a width: both together let the full width win, and a small thumbnail filled its row.
  const sized = /(^|\s)w-/.test(className ?? '');
  return <ProjectPicture path={image} alt={decorative ? '' : t('Details.imageAlt', { title: project.title })} className={clsx(!sized && 'w-full', className)} />;
}

/** The banner across the top of the project's page, when one was added (null otherwise, so the page keeps its own). */
export function ProjectBannerImage({ project, className }: { project: Pick<ProjectPreview, 'details' | 'title'>; className?: string }) {
  const { t } = useT('studioProjects');
  const banner = detailsOf(project)?.banner;
  if (!banner) return null;
  return <ProjectPicture path={banner} alt={t('Details.bannerAlt', { title: project.title })} className={clsx('w-full', className)} />;
}

/** The project's image at its own shape (a poster keeps its full height), beside the title on the project's page. */
export function ProjectPoster({ project, className }: { project: Pick<ProjectPreview, 'details' | 'title'>; className?: string }) {
  const { t } = useT('studioProjects');
  const image = detailsOf(project)?.image;
  if (!image) return null;
  return <ProjectPicture path={image} alt={t('Details.imageAlt', { title: project.title })} className={clsx('h-auto max-h-72 min-h-20 w-full self-start rounded-lg sm:max-h-[26rem]', className)} />;
}

/**
 * The line that introduces a project on cards and lists: its logline, or for a project from before the logline took the
 * place of "What it's about" (FOUNDER-001), the words it already had. Never blank.
 */
export const projectBlurb = (p: Pick<ProjectPreview, 'details' | 'summary'>) => detailsOf(p)?.logline.trim() || p.summary;

export const payTypeText = (t: (k: string) => string, p: ProjectPayType) => (p ? t(`Details.pay.${p}`) : '');
export const budgetText = (t: (k: string) => string, b: ProjectBudget) => (b ? t(`Details.budget.${b}`) : '');
/** "March 2027" in the viewer's language, always the calendar the month was picked in (currentLocale, LANG-016). */
export function monthText(month: string): string {
  if (!/^\d{4}-\d{2}$/.test(month)) return '';
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, 15)).toLocaleDateString(currentLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The project's video, played on its page. Only YouTube (privacy-enhanced) and Vimeo addresses are embedded. */
export function ProjectVideo({ url, title, className }: { url: string; title: string; className?: string }) {
  const { t } = useT('studioProjects');
  const src = videoEmbedUrl(url);
  if (!src) return null;
  return (
    <div className={clsx('aspect-video w-full overflow-hidden rounded-lg bg-ink', className)}>
      <iframe src={src} title={t('Details.videoTitle', { title })} className="size-full" loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
        allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen />
    </div>
  );
}

function LookbookLink({ lookbook }: { lookbook: { path: string; name: string } }) {
  const { t } = useT('studioProjects');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} className="inline-flex items-center gap-1.5 text-tungsten hover:underline" onClick={async () => {
        setBusy(true); setFailed(false);
        const url = await lookbookLink(lookbook.path, lookbook.name).catch(() => null);
        setBusy(false);
        if (!url) return setFailed(true);
        window.open(url, '_blank', 'noopener,noreferrer');
      }}>
        <Icon name="script" className="size-4" />{lookbook.name || t('Details.lookbookDefault')}
      </button>
      {failed && <span role="alert" className="text-xs text-danger">{t('Details.lookbookOpenFailed')}</span>}
    </span>
  );
}

export const loglineClass = 'font-display text-xl italic leading-snug';

/** Everything else on the project's page: the video, logline, synopsis and a short list of facts. */
export function ProjectDetailsSection({ project, className, hideLogline = false }: { project: Pick<ProjectPreview, 'details' | 'title'>; className?: string; /** The page already shows it as the project's opening line. */ hideLogline?: boolean }) {
  const { t } = useT('studioProjects');
  const d = detailsOf(project);
  const { data: settings } = useQuery({ queryKey: ['project-settings'], queryFn: getProjectSettings, enabled: Boolean(d?.payType === 'sweat_equity') });
  const headingId = useId();
  if (!d) return null;
  const facts: { label: string; value: React.ReactNode }[] = [];
  const when = [monthText(d.shootMonth), d.timeline].filter(Boolean).join(' · ');
  if (when) facts.push({ label: t('Details.timeline'), value: when });
  if (d.payType) {
    facts.push({ label: t('Details.payType'), value: d.payType === 'sweat_equity' && settings?.sweatEquityUrl
      ? <>{payTypeText(t, d.payType)} · <a href={settings.sweatEquityUrl} target="_blank" rel="noreferrer" className="text-tungsten hover:underline">{t('Details.sweatAgreement')}</a></>
      : payTypeText(t, d.payType) });
  }
  if (d.budgetRange) facts.push({ label: t('Details.budgetRange'), value: budgetText(t, d.budgetRange) });
  if (d.productionCompany) facts.push({ label: t('Details.company'), value: d.productionCompany });
  if (d.festivals.length) facts.push({ label: t('Details.festivals'), value: d.festivals.join(' · ') });
  if (d.websiteUrl) facts.push({ label: t('Details.website'), value: <a href={d.websiteUrl} target="_blank" rel="noreferrer nofollow ugc" className="break-all text-tungsten hover:underline">{d.websiteUrl.replace(/^https:\/\//, '')}</a> });
  if (d.lookbook) facts.push({ label: t('Details.lookbook'), value: <LookbookLink lookbook={d.lookbook} /> });
  const logline = hideLogline ? '' : d.logline;
  if (!d.videoUrl && !logline && !d.synopsis && !facts.length) return null;
  return (
    <section aria-labelledby={headingId} className={clsx('flex flex-col gap-4', className)}>
      <h2 id={headingId} className="sr-only">{t('Details.heading')}</h2>
      {logline && <p dir="auto" className={loglineClass}>{logline}</p>}
      <ProjectVideo url={d.videoUrl} title={project.title} />
      {d.synopsis && (
        <div>
          <h3 className="label-caps text-muted">{t('Details.synopsis')}</h3>
          <p className="mt-1 whitespace-pre-line text-sm text-text/90">{d.synopsis}</p>
        </div>
      )}
      {facts.length > 0 && (
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="label-caps text-muted">{f.label}</dt>
              <dd className="break-words">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

// The form ---------------------------------------------------------------------------------------------------------

type Slot = 'image' | 'banner';

function ImageSlot({ slot, value, title, onChange, onBusy }: { slot: Slot; value: string | null; title: string; onChange: (p: string | null) => void; onBusy: (b: boolean) => void }) {
  const { t } = useT('studioProjects');
  const inputId = useId();
  const hintId = useId();
  const [preview, setPreview] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'uploading' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!(L.imageTypes as readonly string[]).includes(file.type)) { setStatus('error'); setError(t('Details.wrongType', { name: file.name })); return; }
    if (file.size > L.maxImageBytes) { setStatus('error'); setError(t('Details.tooBig', { name: file.name, mb: IMAGE_MB })); return; }
    setPreview(URL.createObjectURL(file)); setStatus('uploading'); setError(null); onBusy(true);
    try {
      const optimized = await optimizeImage(file, slot === 'banner' ? IMAGE_LIMITS.banner : IMAGE_LIMITS.post);
      const up = await uploadAdapterFor({ purpose: 'post' }).upload(optimized.file, {});
      if (!alive.current) return;
      onChange(up.path ?? up.url); setStatus('idle'); setPreview(null);
    } catch (err: unknown) {
      if (!alive.current) return;
      setStatus('error'); setError(err instanceof UploadError ? err.message : t('Details.uploadFailed'));
    } finally { onBusy(false); }
  };
  const label = slot === 'image' ? t('Details.image') : t('Details.banner');
  const alt = slot === 'image' ? t('Details.imageAlt', { title: title.trim() || t('Details.thisProject') }) : t('Details.bannerAlt', { title: title.trim() || t('Details.thisProject') });
  const frame = slot === 'image' ? 'aspect-[4/5] w-28' : 'aspect-[3/1] w-full max-w-sm';
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      <p id={hintId} className="text-xs text-muted">{slot === 'image' ? t('Details.imageHint', { mb: IMAGE_MB }) : t('Details.bannerHint', { mb: IMAGE_MB })}</p>
      {(preview || value) && (
        <div className={clsx('relative overflow-hidden rounded-lg', frame)}>
          {preview ? <img src={preview} alt={alt} className={clsx('size-full object-cover', status === 'uploading' && 'opacity-60')} /> : value && <ProjectPicture path={value} alt={alt} className="size-full" />}
        </div>
      )}
      {status === 'uploading' && <p role="status" className="text-xs text-muted">{t('Details.uploading')}</p>}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={inputId} className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-tungsten focus-within:outline focus-within:outline-2 focus-within:outline-tungsten">
          <Icon name="image" className="size-4" />{value ? t('Details.replace', { what: label }) : t('Details.add', { what: label })}
          <input id={inputId} type="file" accept={L.imageTypes.join(',')} aria-describedby={hintId} className="sr-only" disabled={status === 'uploading'}
            onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {value && status !== 'uploading' && <button type="button" className="rounded-md px-3 py-2 text-sm text-muted hover:text-danger" onClick={() => { onChange(null); setPreview(null); }}>{t('Details.remove', { what: label })}</button>}
      </div>
    </div>
  );
}

function LookbookField({ value, onChange, onBusy }: { value: ProjectDetails['lookbook']; onChange: (v: ProjectDetails['lookbook']) => void; onBusy: (b: boolean) => void }) {
  const { viewer } = useViewer();
  const { t } = useT('studioProjects');
  const inputId = useId();
  const hintId = useId();
  const [status, setStatus] = useState<'idle' | 'uploading'>('idle');
  const [error, setError] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return setError(t('Details.lookbookPdf'));
    if (file.size > L.maxPdfBytes) return setError(t('Details.lookbookBig', { mb: 10 }));
    setStatus('uploading'); setError(null); onBusy(true);
    const r = await uploadLookbook(viewer, file);
    setStatus('idle'); onBusy(false);
    if (!r.ok) return setError(r.errors[0] ?? t('Details.uploadFailed'));
    onChange(r.value);
  };
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{t('Details.lookbook')}</span>
      <p id={hintId} className="text-xs text-muted">{t('Details.lookbookHint')}</p>
      {value && <p className="flex items-center gap-2 text-sm"><Icon name="script" className="size-4 text-tungsten" /><span className="break-all">{value.name || t('Details.lookbookDefault')}</span></p>}
      {status === 'uploading' && <p role="status" className="text-xs text-muted">{t('Details.uploading')}</p>}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={inputId} className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-tungsten focus-within:outline focus-within:outline-2 focus-within:outline-tungsten">
          <Icon name="script" className="size-4" />{value ? t('Details.replace', { what: t('Details.lookbookShort') }) : t('Details.add', { what: t('Details.lookbookShort') })}
          <input id={inputId} type="file" accept="application/pdf,.pdf" aria-describedby={hintId} className="sr-only" disabled={status === 'uploading'}
            onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {value && status !== 'uploading' && <button type="button" className="rounded-md px-3 py-2 text-sm text-muted hover:text-danger" onClick={() => onChange(null)}>{t('Details.remove', { what: t('Details.lookbookShort') })}</button>}
      </div>
    </div>
  );
}

/**
 * The details part of Create a Project and Edit project, in its own section. It starts open every time (FOUNDER-001: a
 * founding member took the folded section on a second project for a missing one) and can still be folded away. The
 * logline is asked for at the top of the form, not here.
 * Calls onBusy while an upload is going, so the form can hold Save until it's done.
 */
export function ProjectDetailsFields({ value, title, onChange, onBusy }: { value: ProjectDetails; title: string; onChange: (change: (d: ProjectDetails) => ProjectDetails) => void; onBusy: (busy: boolean) => void }) {
  const { t } = useT('studioProjects');
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState(true);
  useEffect(() => { onBusy(Object.values(busy).some(Boolean)); }, [busy, onBusy]);
  const busyFor = (k: string) => (b: boolean) => setBusy((s) => ({ ...s, [k]: b }));
  // Always onto the newest answers: an upload finishes while the member is still typing (FOUNDER-001).
  const set = <K extends keyof ProjectDetails>(k: K, v: ProjectDetails[K]) => onChange((d) => ({ ...d, [k]: v }));
  const [festivals, setFestivals] = useState(value.festivals.join(', '));
  const videoOk = !value.videoUrl.trim() || Boolean(videoEmbedUrl(value.videoUrl));
  const videoHint = useId();
  return (
    <details className="group rounded-lg border border-line p-4 open:pb-5" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer list-none text-sm font-semibold marker:hidden">
        <span className="inline-flex items-center gap-2"><Icon name="chevron" className="size-4 transition group-open:rotate-180" />{t('Details.formHeading')}</span>
        <span className="ms-6 block text-xs font-normal text-muted">{t('Details.formNote')}</span>
      </summary>
      <div className="mt-4 flex flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-[auto,1fr]">
          <ImageSlot slot="image" value={value.image} title={title} onChange={(p) => set('image', p)} onBusy={busyFor('image')} />
          <ImageSlot slot="banner" value={value.banner} title={title} onChange={(p) => set('banner', p)} onBusy={busyFor('banner')} />
        </div>
        <label className={labelClass}>{t('Details.video')}
          <input type="url" inputMode="url" value={value.videoUrl} maxLength={L.videoUrl} onChange={(e) => set('videoUrl', e.target.value)} className={inputClass}
            placeholder={t('Details.videoPlaceholder')} aria-describedby={videoHint} aria-invalid={!videoOk} />
          <span id={videoHint} className={clsx('text-xs font-normal normal-case tracking-normal', videoOk ? 'text-muted' : 'text-danger')}>{videoOk ? t('Details.videoHint') : t('Details.errors.video')}</span>
        </label>
        <label className={labelClass}>{t('Details.synopsis')}
          <textarea value={value.synopsis} rows={4} maxLength={L.synopsis} onChange={(e) => set('synopsis', e.target.value)} className={inputClass} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>{t('Details.shootMonth')}
            <input type="month" value={value.shootMonth} onChange={(e) => set('shootMonth', e.target.value)} className={inputClass} />
          </label>
          <label className={labelClass}>{t('Details.timelineNote')}
            <input value={value.timeline} maxLength={L.timeline} onChange={(e) => set('timeline', e.target.value)} className={inputClass} placeholder={t('Details.timelinePlaceholder')} />
          </label>
          <label className={labelClass}>{t('Details.payType')}
            <select value={value.payType} onChange={(e) => set('payType', e.target.value as ProjectPayType)} className={inputClass}>
              <option value="">{t('Details.notSaying')}</option>
              {PAY_TYPES.map((p) => <option key={p} value={p}>{payTypeText(t, p)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('Details.budgetRange')}
            <select value={value.budgetRange} onChange={(e) => set('budgetRange', e.target.value as ProjectBudget)} className={inputClass}>
              <option value="">{t('Details.notSaying')}</option>
              {BUDGETS.map((b) => <option key={b} value={b}>{budgetText(t, b)}</option>)}
            </select>
          </label>
        </div>
        {value.payType === 'sweat_equity' && <p className="-mt-2 text-xs text-muted">{t('Details.sweatNote')}</p>}
        <LookbookField value={value.lookbook} onChange={(v) => set('lookbook', v)} onBusy={busyFor('lookbook')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>{t('Details.company')}
            <input value={value.productionCompany} maxLength={L.productionCompany} onChange={(e) => set('productionCompany', e.target.value)} className={inputClass} />
          </label>
          <label className={labelClass}>{t('Details.website')}
            <input type="url" inputMode="url" value={value.websiteUrl} maxLength={L.websiteUrl} onChange={(e) => set('websiteUrl', e.target.value)} className={inputClass} placeholder={t('Details.urlPlaceholder')} />
          </label>
        </div>
        <label className={labelClass}>{t('Details.festivalsField')}
          <input value={festivals} onChange={(e) => { setFestivals(e.target.value); set('festivals', e.target.value.split(',').map((f) => f.trim()).filter(Boolean)); }}
            className={inputClass} placeholder={t('Details.festivalsPlaceholder')} />
        </label>
      </div>
    </details>
  );
}

/** The logline is one line: an older text's line breaks become spaces, as they do when it's typed. */
const onOneLine = (s: string) => s.trim().replace(/\s*\n\s*/g, ' ');

/**
 * The form's starting details: the project's own, or empty. The logline takes the place of "What it's about"
 * (FOUNDER-001), so an older project's About text comes along and is never dropped: it fills an empty logline when it
 * fits, otherwise it goes on top of the synopsis. The owner sees both before saving; nothing changes until they save.
 */
export function startingDetails(p?: Pick<ProjectPreview, 'details' | 'summary'>): ProjectDetails {
  const saved = { ...emptyProjectDetails(), ...(p?.details ?? {}) };
  const d = { ...saved, logline: onOneLine(saved.logline) };
  const about = p?.summary.trim() ?? '';
  if (!about || onOneLine(about) === d.logline) return d;
  if (!d.logline && [...about].length <= L.logline) return { ...d, logline: onOneLine(about) };
  if (d.synopsis.includes(about)) return d;
  const synopsis = [about, d.synopsis.trim()].filter(Boolean).join('\n\n');
  // Too long to join: the About text is handed back by aboutLeftOver, and the form keeps its box for it.
  return [...synopsis].length <= L.synopsis ? { ...d, synopsis } : d;
}

/**
 * What to save when an older project is edited without a logline being written (FOUNDER-001): changing the stage or a role
 * doesn't wait for one. Its About text then stays in its own place and doesn't also go into the synopsis. Null when the
 * logline was changed, or the carried-over About text was reworded: the form then asks for a logline.
 */
export function withoutNewLogline(p: Pick<ProjectPreview, 'details' | 'summary'>, starting: ProjectDetails, d: ProjectDetails): ProjectDetails | null {
  if (d.logline.trim() !== starting.logline.trim()) return null;
  const synopsis = p.details?.synopsis ?? '';
  if (starting.synopsis === synopsis) return d;
  if (d.synopsis === starting.synopsis) return { ...d, synopsis };
  const about = p.summary.trim();
  return d.synopsis.startsWith(`${about}\n\n`) || d.synopsis === about ? { ...d, synopsis: d.synopsis.slice(about.length).trimStart() } : null;
}

/** True when an older About text fits neither the logline nor the synopsis, so the form still has to show its own box. */
export function aboutLeftOver(p: Pick<ProjectPreview, 'details' | 'summary'> | undefined, d: ProjectDetails): boolean {
  const about = p?.summary.trim() ?? '';
  return Boolean(about) && onOneLine(about) !== onOneLine(d.logline) && !d.synopsis.includes(about);
}

