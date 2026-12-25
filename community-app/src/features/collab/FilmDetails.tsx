/**
 * Film details in the Screening Room (Joey, 2026-11-28: "For the Screening Room- Submit a film workflow, add a optional
 * Synopsis, poster image, and Genre Dropdown", then "Add all of them"). Behind the screening_film_details switch, off
 * to start: off, nothing here shows and the form and film page look as before.
 * - FilmDetailsFields: the optional part of Submit a film and of editing a Screening Room film.
 * - FilmDetailsView: the film page's poster, laurels, credits, facts, trailer and content advisory.
 * - FilmFilterBar: genre, format, runtime and year filters on the Screening Room.
 * The poster uploads like a post image (post-images, the member's own folder) and shows through a signed link.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { findMentionCandidates, isModuleOn, uploadAdapterFor } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import {
  CREDIT_ROLES, FILM_DETAIL_LIMITS, FILM_GENRES, FILM_SYNOPSIS, SCREENING_FORMATS, SYNOPSIS_MAX,
  type CreditRole, type Film, type FilmDetails, type FilmDetailsInput, type FilmKind, type FilmLaurel, type MemberCard,
} from '@/core/collab';
import { FILM_DETAILS_SWITCH, NO_FILTERS, peopleByRole, RUNTIME_BANDS, type FilmFilters, type RuntimeBand } from '@/core/collab/filmDetails';
import { useT } from '@/core/i18n';
import { Avatar, Icon } from '@/design-system';
import { IMAGE_LIMITS, optimizeImage } from '@/features/media/imageOptimizer';
import { UploadError } from '@/features/media/uploadAdapter';
import { useSignedUrl } from '@/features/media/useSignedUrl';
import { inputClass, labelClass } from '../admin/AdminDialog';
import { FilmPlayer } from './shared';

const BUCKET = 'post-images';
const POSTER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const POSTER_MB = 10;

/** Whether a kind of film gets the details (only the Screening Room, only on the data service, only while switched on). */
export const filmDetailsOn = (kind: FilmKind) => kind === 'screening' && FILM_SYNOPSIS && isModuleOn(FILM_DETAILS_SWITCH);

function useDetailLabels() {
  const { t } = useT('collab');
  return {
    t,
    genre: (g: string) => ((FILM_GENRES as readonly string[]).includes(g) ? t(`FilmDetails.genres.${g}`) : g),
    format: (f: string) => ((SCREENING_FORMATS as readonly string[]).includes(f) ? t(`FilmDetails.formats.${f}`) : f),
    role: (r: CreditRole) => t(`FilmDetails.roles.${r}`),
  };
}

// The poster ------------------------------------------------------------------------------------------------------

/** A stored poster through a signed link (the preview keeps it in this browser), with a quiet 2:3 tile while it loads. */
export function FilmPoster({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const { url } = useSignedUrl(BUCKET, path);
  if (!url) return <span role="img" aria-label={alt} className={clsx('block aspect-[2/3] animate-pulse bg-surface-2', className)} />;
  return <img src={url} alt={alt} loading="lazy" className={clsx('aspect-[2/3] object-cover', className)} />;
}

/** A film card's top: the poster standing in its own soft, blurred copy, so a tall poster fits the wide card. */
export function FilmCardPoster({ path, alt }: { path: string; alt: string }) {
  const { url } = useSignedUrl(BUCKET, path);
  return (
    <div className="relative flex h-36 justify-center overflow-hidden bg-black">
      {url && <img src={url} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-md" />}
      {url ? <img src={url} alt={alt} loading="lazy" className="relative h-full w-auto object-contain shadow-lg" /> : <span role="img" aria-label={alt} className="block h-full w-full animate-pulse bg-surface-2" />}
    </div>
  );
}

function PosterField({ path, title, onChange, onBusy }: { path: string | null; title: string; onChange: (path: string | null) => void; onBusy: (busy: boolean) => void }) {
  const { t } = useT('collab');
  const inputId = useId();
  const hintId = useId();
  const [preview, setPreview] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'uploading' | 'error'>('idle');
  const [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const alt = t('FilmDetails.posterAlt', { title: title.trim() || t('FilmDetails.thisFilm') });

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!POSTER_TYPES.includes(file.type)) { setStatus('error'); setError(t('FilmDetails.posterType', { name: file.name })); return; }
    if (file.size > POSTER_MB * 1024 * 1024) { setStatus('error'); setError(t('FilmDetails.posterSize', { name: file.name, mb: POSTER_MB })); return; }
    setPreview(URL.createObjectURL(file));
    setStatus('uploading');
    onBusy(true);
    try {
      const optimized = await optimizeImage(file, IMAGE_LIMITS.post);
      const uploaded = await uploadAdapterFor({ purpose: 'post' }).upload(optimized.file, {});
      if (!alive.current) return;
      // The live site keeps the stored path; the preview keeps the image in this browser and shows it from its local address.
      onChange(uploaded.path ?? uploaded.url);
      setStatus('idle');
      setPreview(null);
    } catch (err: unknown) {
      if (!alive.current) return;
      setStatus('error');
      setError(err instanceof UploadError ? err.message : t('FilmDetails.posterFailed'));
    } finally {
      if (alive.current) onBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{t('FilmDetails.poster')}</span>
      <div className="w-32 overflow-hidden rounded-lg border border-line bg-surface-2">
        {preview ? <img src={preview} alt={alt} className={clsx('aspect-[2/3] w-full object-cover', status === 'uploading' && 'opacity-60')} />
          : path ? <FilmPoster path={path} alt={alt} className="w-full" />
          : <span aria-hidden className="flex aspect-[2/3] w-full items-center justify-center text-muted"><Icon name="image" className="size-7" /></span>}
      </div>
      <label htmlFor={inputId} className="inline-flex w-32 cursor-pointer items-center justify-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-tungsten focus-within:outline focus-within:outline-2 focus-within:outline-tungsten">
        <Icon name="image" className="size-4" />{path ? t('FilmDetails.posterChange') : t('FilmDetails.posterAdd')}
        <input id={inputId} type="file" accept={POSTER_TYPES.join(',')} aria-describedby={hintId} className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {path && status !== 'uploading' && <button type="button" onClick={() => onChange(null)} className="w-32 rounded-md border border-line px-3 py-1.5 text-sm hover:border-danger hover:text-danger">{t('FilmDetails.posterRemove')}</button>}
      <p id={hintId} className="w-32 text-xs text-muted">{t('FilmDetails.posterHint', { mb: POSTER_MB })}</p>
      {status === 'uploading' && <p role="status" className="w-32 text-xs text-muted">{t('FilmDetails.posterUploading')}</p>}
      {status === 'error' && <p role="alert" className="w-32 break-words text-xs text-danger">{error}</p>}
    </div>
  );
}

// Credits ------------------------------------------------------------------------------------------------------

type PersonRow = NonNullable<FilmDetailsInput['people']>[number];

/** One credit: role, a typed name, and a member link when the name matches someone in the community. */
function PersonField({ row, index, known, onChange, onRemove }: { row: PersonRow; index: number; known?: MemberCard; onChange: (row: PersonRow) => void; onRemove: () => void }) {
  const L = useDetailLabels();
  const { t } = L;
  const { viewer } = useViewer();
  const listId = useId();
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const term = row.memberId ? '' : row.name.trim();
  const [debounced, setDebounced] = useState(term);
  useEffect(() => { const h = setTimeout(() => setDebounced(term), 250); return () => clearTimeout(h); }, [term]);
  const { data } = useQuery({ queryKey: ['film-credit-search', debounced], queryFn: () => findMentionCandidates(viewer, debounced), enabled: focused && debounced.length >= 2 });
  const found = ((data ?? []) as MemberCard[]).filter((m) => !m.isAi).slice(0, 5);
  // A credit opened for editing already has its member's card from the film page (Code Checker L2).
  const [linked, setLinked] = useState<MemberCard | null>(known && known.id === row.memberId ? known : null);
  const open = !row.memberId && focused && found.length > 0;
  const optionId = (i: number) => `${listId}-o${i}`;
  useEffect(() => { setActive(-1); }, [debounced]);
  // After a pick the name field gives way to the linked chip, so focus moves to its Unlink button, not the page.
  const unlinkRef = useRef<HTMLButtonElement>(null);
  const [justPicked, setJustPicked] = useState(false);
  useEffect(() => { if (justPicked && row.memberId) { unlinkRef.current?.focus(); setJustPicked(false); } }, [justPicked, row.memberId]);
  const pick = (m: MemberCard) => { setLinked(m); onChange({ ...row, name: m.displayName, memberId: m.id }); setFocused(false); setActive(-1); setJustPicked(true); };
  // A combobox: the arrow keys move through the suggestions, Enter links one, Escape closes the list (Code Checker M1).
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % found.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a <= 0 ? found.length - 1 : a - 1)); }
    else if (e.key === 'Enter' && active >= 0 && found[active]) { e.preventDefault(); pick(found[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setFocused(false); setActive(-1); }
  };
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line p-3 sm:flex-row sm:items-start">
      <label className={clsx(labelClass, 'sm:w-36')}>
        <span className="sr-only">{t('FilmDetails.roleOf', { n: index + 1 })}</span>
        <select value={row.role} onChange={(e) => onChange({ ...row, role: e.target.value as CreditRole })} className={inputClass} aria-label={t('FilmDetails.roleOf', { n: index + 1 })}>
          {CREDIT_ROLES.map((r) => <option key={r} value={r}>{L.role(r)}</option>)}
        </select>
      </label>
      <div className="relative min-w-0 flex-1">
        {row.memberId ? (
          <div className="flex items-center gap-2 rounded-md border border-tungsten/60 px-3 py-2 text-sm">
            {linked && <Avatar member={linked} size="sm" />}
            <span className="min-w-0 flex-1 break-words font-medium">{row.name}</span>
            <span className="text-xs text-tungsten">{t('FilmDetails.linked')}</span>
            <button ref={unlinkRef} type="button" className="text-xs text-muted underline hover:text-tungsten" onClick={() => { setLinked(null); onChange({ ...row, memberId: null }); }}>{t('FilmDetails.unlink')}</button>
          </div>
        ) : (
          <input value={row.name} maxLength={FILM_DETAIL_LIMITS.name} onChange={(e) => onChange({ ...row, name: e.target.value })} onFocus={() => setFocused(true)}
            onBlur={(e) => { if (!e.currentTarget.closest('li')?.contains(e.relatedTarget as Node | null)) setFocused(false); }} onKeyDown={onKeyDown}
            role="combobox" aria-expanded={open} aria-autocomplete="list" aria-controls={listId} aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
            className={inputClass} aria-label={t('FilmDetails.nameOf', { n: index + 1 })} placeholder={t('FilmDetails.namePlaceholder')} autoComplete="off" />
        )}
        {open && (
          <ul id={listId} role="listbox" aria-label={t('FilmDetails.suggestions')} className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-md border border-line bg-surface shadow-lg">
            {found.map((m, i) => (
              <li key={m.id} id={optionId(i)} role="option" aria-selected={i === active}
                className={clsx('flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-start text-sm hover:bg-surface-2', i === active && 'bg-surface-2')}
                onMouseDown={(e) => e.preventDefault()} onClick={() => pick(m)}>
                <Avatar member={m} size="sm" /><span className="min-w-0 flex-1 break-words">{m.displayName}</span><span dir="ltr" className="text-xs text-muted">@{m.handle}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" onClick={onRemove} aria-label={t('FilmDetails.removeCredit', { n: index + 1 })} title={t('FilmDetails.removeCredit', { n: index + 1 })}
        className="grid size-10 shrink-0 place-items-center self-end rounded-md border border-line text-lg leading-none hover:border-danger hover:text-danger sm:self-start"><span aria-hidden>×</span></button>
    </li>
  );
}

// The form part ------------------------------------------------------------------------------------------------

/** The optional details, as one block under the film's required fields. */
export function FilmDetailsFields({ value, title, runtime, members, onChange, onBusy }: {
  value: FilmDetailsInput; title: string; runtime?: React.ReactNode; members?: MemberCard[]; onChange: (next: FilmDetailsInput) => void; onBusy: (busy: boolean) => void;
}) {
  const L = useDetailLabels();
  const { t } = L;
  const set = <K extends keyof FilmDetailsInput>(k: K, v: FilmDetailsInput[K]) => onChange({ ...value, [k]: v });
  const people = value.people ?? [];
  const laurels = value.laurels ?? [];
  const setLaurel = (i: number, l: FilmLaurel) => set('laurels', laurels.map((x, j) => (j === i ? l : x)));
  const synopsisLeft = SYNOPSIS_MAX - [...(value.synopsis ?? '')].length;
  const synopsisCountId = useId();
  const year = new Date().getUTCFullYear() + 1;
  return (
    <section aria-labelledby="film-details-title" className="flex flex-col gap-5 rounded-xl border border-line bg-surface-2/40 p-4">
      <div>
        <h3 id="film-details-title" className="font-display text-lg">{t('FilmDetails.title')}</h3>
        <p className="text-xs text-muted">{t('FilmDetails.intro')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <PosterField path={value.posterPath ?? null} title={title} onChange={(p) => set('posterPath', p)} onBusy={onBusy} />
        <div className="flex flex-col gap-1">
          <label className={labelClass}>{t('FilmDetails.synopsis')}
            <textarea value={value.synopsis ?? ''} rows={9} maxLength={SYNOPSIS_MAX} onChange={(e) => set('synopsis', e.target.value)} className={inputClass} placeholder={t('FilmDetails.synopsisPlaceholder')} aria-describedby={synopsisCountId} />
          </label>
          <span id={synopsisCountId} className="text-xs text-muted">{t('FilmDetails.charsLeft', { n: synopsisLeft.toLocaleString() })}</span>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={labelClass}>{t('FilmDetails.genre')}
          <select value={value.genre ?? ''} onChange={(e) => set('genre', e.target.value)} className={inputClass}>
            <option value="">{t('FilmDetails.choose')}</option>
            {FILM_GENRES.map((g) => <option key={g} value={g}>{L.genre(g)}</option>)}
          </select>
        </label>
        <label className={labelClass}>{t('FilmDetails.format')}
          <select value={value.format ?? ''} onChange={(e) => set('format', e.target.value)} className={inputClass}>
            <option value="">{t('FilmDetails.choose')}</option>
            {SCREENING_FORMATS.map((f) => <option key={f} value={f}>{L.format(f)}</option>)}
          </select>
        </label>
        {runtime}
        <label className={labelClass}>{t('FilmDetails.year')}
          <input type="number" inputMode="numeric" min={1888} max={year} value={value.releaseYear ?? ''} onChange={(e) => set('releaseYear', e.target.value ? Number(e.target.value) : null)} className={inputClass} placeholder={String(year - 1)} />
        </label>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t('FilmDetails.credits')}</legend>
        <p className="text-xs text-muted">{t('FilmDetails.creditsHint')}</p>
        {people.length > 0 && (
          <ul className="flex flex-col gap-2">
            {people.map((p, i) => (
              <PersonField key={i} row={p} index={i} known={members?.find((m) => m.id === p.memberId)} onChange={(row) => set('people', people.map((x, j) => (j === i ? row : x)))} onRemove={() => set('people', people.filter((_, j) => j !== i))} />
            ))}
          </ul>
        )}
        {people.length < FILM_DETAIL_LIMITS.people && (
          <div className="flex flex-wrap gap-2">
            {CREDIT_ROLES.map((r) => (
              <button key={r} type="button" onClick={() => set('people', [...people, { role: r, name: '', memberId: null }])} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm hover:border-tungsten">
                <Icon name="plus" className="size-3.5" />{L.role(r)}
              </button>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t('FilmDetails.laurels')}</legend>
        <p className="text-xs text-muted">{t('FilmDetails.laurelsHint')}</p>
        {laurels.length > 0 && (
          <ul className="flex flex-col gap-2">
            {laurels.map((l, i) => (
              <li key={i} className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-[1fr_1fr_6rem_auto]">
                <input value={l.festival} maxLength={FILM_DETAIL_LIMITS.festival} onChange={(e) => setLaurel(i, { ...l, festival: e.target.value })} className={inputClass} aria-label={t('FilmDetails.festivalOf', { n: i + 1 })} placeholder={t('FilmDetails.festivalPlaceholder')} />
                <input value={l.award} maxLength={FILM_DETAIL_LIMITS.award} onChange={(e) => setLaurel(i, { ...l, award: e.target.value })} className={inputClass} aria-label={t('FilmDetails.awardOf', { n: i + 1 })} placeholder={t('FilmDetails.awardPlaceholder')} />
                <input type="number" inputMode="numeric" min={1888} max={year} value={l.year ?? ''} onChange={(e) => setLaurel(i, { ...l, year: e.target.value ? Number(e.target.value) : null })} className={inputClass} aria-label={t('FilmDetails.laurelYearOf', { n: i + 1 })} placeholder={t('FilmDetails.year')} />
                <button type="button" onClick={() => set('laurels', laurels.filter((_, j) => j !== i))} aria-label={t('FilmDetails.removeLaurel', { n: i + 1 })} title={t('FilmDetails.removeLaurel', { n: i + 1 })}
                  className="grid size-10 place-items-center rounded-md border border-line text-lg leading-none hover:border-danger hover:text-danger"><span aria-hidden>×</span></button>
              </li>
            ))}
          </ul>
        )}
        {laurels.length < FILM_DETAIL_LIMITS.laurels && (
          <button type="button" onClick={() => set('laurels', [...laurels, { festival: '', award: '', year: null }])} className="inline-flex w-fit items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm hover:border-tungsten">
            <Icon name="plus" className="size-3.5" />{t('FilmDetails.addLaurel')}
          </button>
        )}
      </fieldset>

      <label className={labelClass}>{t('FilmDetails.trailer')}
        <input type="url" value={value.trailerUrl ?? ''} onChange={(e) => set('trailerUrl', e.target.value)} className={inputClass} placeholder="https://youtube.com/…" /* i18n-ignore: a web address */ />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>{t('FilmDetails.language')}
          <input value={value.language ?? ''} maxLength={FILM_DETAIL_LIMITS.language} onChange={(e) => set('language', e.target.value)} className={inputClass} placeholder={t('FilmDetails.languagePlaceholder')} />
        </label>
        <label className={labelClass}>{t('FilmDetails.subtitles')}
          <input value={value.subtitles ?? ''} maxLength={FILM_DETAIL_LIMITS.subtitles} onChange={(e) => set('subtitles', e.target.value)} className={inputClass} placeholder={t('FilmDetails.subtitlesPlaceholder')} />
        </label>
      </div>
      <label className={labelClass}>{t('FilmDetails.advisory')}
        <input value={value.contentAdvisory ?? ''} maxLength={FILM_DETAIL_LIMITS.advisory} onChange={(e) => set('contentAdvisory', e.target.value)} className={inputClass} placeholder={t('FilmDetails.advisoryPlaceholder')} />
      </label>
    </section>
  );
}

// The film page -------------------------------------------------------------------------------------------------

/** A laurel: the festival inside two wreath branches, the award or selection above it. */
export function Laurel({ laurel }: { laurel: FilmLaurel }) {
  const branch = (flip: boolean) => (
    <svg aria-hidden viewBox="0 0 20 56" className={clsx('h-14 w-5 shrink-0 text-tungsten', flip ? '-scale-x-100 rtl:scale-x-100' : 'rtl:-scale-x-100')} fill="currentColor">
      <path d="M15 54C6 46 3 36 4 26 5 16 9 8 15 2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      {[8, 15, 22, 29, 36, 43].map((y, i) => <ellipse key={y} cx={i < 3 ? 9 + i : 6 + (i - 3) * 0.6} cy={y} rx="4.2" ry="2" transform={`rotate(${-35 + i * 6} ${i < 3 ? 9 + i : 6} ${y})`} />)}
    </svg>
  );
  return (
    <li className="flex items-center gap-1">
      {branch(false)}
      <span className="flex max-w-40 flex-col items-center text-center leading-tight">
        {laurel.award && <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-tungsten">{laurel.award}</span>}
        <span className="text-xs font-medium">{laurel.festival}</span>
        {laurel.year && <span className="text-[11px] text-muted">{laurel.year}</span>}
      </span>
      {branch(true)}
    </li>
  );
}

/** The festivals and awards, as laurels. Nothing when there are none. */
export function FilmLaurels({ details, className }: { details?: FilmDetails; className?: string }) {
  const { t } = useT('collab');
  if (!details?.laurels.length) return null;
  return <ul aria-label={t('FilmDetails.laurels')} className={clsx('flex flex-wrap items-center gap-x-5 gap-y-3', className)}>{details.laurels.map((l, i) => <Laurel key={i} laurel={l} />)}</ul>;
}

/** Genre · format · year · runtime · language · subtitles, as a quiet line of facts (compact: genre, format and year, for cards). */
export function FilmFacts({ film, className, compact = false }: { film: Film; className?: string; compact?: boolean }) {
  const L = useDetailLabels();
  const d = film.details;
  if (!d) return null;
  const facts = [d.genre && L.genre(d.genre), d.format && L.format(d.format), d.releaseYear && String(d.releaseYear), film.runtimeMinutes && L.t('FilmCard.minutes', { n: film.runtimeMinutes }),
    !compact && d.language, !compact && d.subtitles && L.t('FilmDetails.subtitlesShort', { list: d.subtitles })].filter(Boolean) as string[];
  if (!facts.length) return null;
  return <ul className={clsx('flex flex-wrap gap-1.5', className)}>{facts.map((f) => <li key={f} className="rounded-full border border-line px-2.5 py-0.5 text-xs text-muted">{f}</li>)}</ul>;
}

/** The credits, by role; a linked member opens their profile. */
export function FilmCredits({ details }: { details?: FilmDetails }) {
  const L = useDetailLabels();
  if (!details?.people.length) return null;
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
      {peopleByRole(details.people).map((g) => (
        <div key={g.role}>
          <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{L.role(g.role)}</dt>
          <dd className="mt-1 flex flex-col gap-1.5">
            {g.people.map((p, i) => (p.member?.handle
              ? <Link key={i} to={`/members/${p.member.handle}`} className="flex items-center gap-2 font-medium hover:text-tungsten"><Avatar member={p.member} size="sm" />{p.name}</Link>
              : <span key={i} className="font-medium">{p.name}</span>))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The trailer, opened on request so the film's own player stays first. */
export function FilmTrailer({ film }: { film: Film }) {
  const { t } = useT('collab');
  const [open, setOpen] = useState(false);
  const url = film.details?.trailerUrl;
  if (!url) return null;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-tungsten">
        <Icon name="play" className="size-4" />{open ? t('FilmDetails.hideTrailer') : t('FilmDetails.watchTrailer')}
      </button>
      {open && <div className="mt-3 overflow-hidden rounded-lg border border-line"><FilmPlayer url={url} title={t('FilmDetails.trailerOf', { title: film.title })} /></div>}
    </div>
  );
}

/** A content advisory, before anyone presses play. */
export function FilmAdvisory({ film }: { film: Film }) {
  const { t } = useT('collab');
  const a = film.details?.contentAdvisory;
  if (!a) return null;
  return <p className="flex items-start gap-2 border-s-2 border-tungsten bg-surface-2/60 px-3 py-2 text-sm"><span className="font-semibold">{t('FilmDetails.advisoryShort')}</span><span>{a}</span></p>;
}

// The Screening Room's filters ----------------------------------------------------------------------------------

export function FilmFilterBar({ films, value, onChange }: { films: Film[]; value: FilmFilters; onChange: (next: FilmFilters) => void }) {
  const L = useDetailLabels();
  const { t } = L;
  const genres = FILM_GENRES.filter((g) => films.some((f) => f.details?.genre === g));
  const formats = SCREENING_FORMATS.filter((x) => films.some((f) => f.details?.format === x));
  const years = [...new Set(films.map((f) => f.details?.releaseYear).filter((y): y is number => Boolean(y)))].sort((a, b) => b - a);
  const set = <K extends keyof FilmFilters>(k: K, v: FilmFilters[K]) => onChange({ ...value, [k]: v });
  const any = value.genre || value.format || value.runtime || value.year;
  const sel = 'rounded-md border border-line bg-surface px-3 py-2 text-sm';
  return (
    <div role="search" aria-label={t('FilmDetails.filters')} className="mb-5 flex flex-wrap items-center gap-2">
      <select aria-label={t('FilmDetails.genre')} value={value.genre} onChange={(e) => set('genre', e.target.value)} className={sel}>
        <option value="">{t('FilmDetails.allGenres')}</option>{genres.map((g) => <option key={g} value={g}>{L.genre(g)}</option>)}
      </select>
      <select aria-label={t('FilmDetails.format')} value={value.format} onChange={(e) => set('format', e.target.value)} className={sel}>
        <option value="">{t('FilmDetails.allFormats')}</option>{formats.map((x) => <option key={x} value={x}>{L.format(x)}</option>)}
      </select>
      <select aria-label={t('FilmDetails.runtime')} value={value.runtime} onChange={(e) => set('runtime', e.target.value as '' | RuntimeBand)} className={sel}>
        <option value="">{t('FilmDetails.anyLength')}</option>{RUNTIME_BANDS.map((b) => <option key={b} value={b}>{t(`FilmDetails.bands.${b}`)}</option>)}
      </select>
      <select aria-label={t('FilmDetails.year')} value={value.year} onChange={(e) => set('year', e.target.value)} className={sel}>
        <option value="">{t('FilmDetails.anyYear')}</option>{years.map((y) => <option key={y} value={String(y)}>{y}</option>)}
      </select>
      {any && <button type="button" onClick={() => onChange(NO_FILTERS)} className="text-sm text-muted underline hover:text-tungsten">{t('FilmDetails.clearFilters')}</button>}
    </div>
  );
}
