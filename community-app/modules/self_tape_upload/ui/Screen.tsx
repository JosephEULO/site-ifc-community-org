/**
 * Self-tapes (self_tape_upload): the member's applications to casting calls that ask for a self-tape, each with its tape.
 * Upload one video (MP4, MOV or WebM, up to the limit), replace it or take it down while the call is open, and watch it.
 * Only the member, the call's poster and the Super Admin can watch a tape. Every tap target is at least 44px tall.
 * ?application=<id> (from the apply form) puts that application first and opens its file picker's card.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, fmtDate, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { fileProblem, tapeApi, type Limits, type MyTapeCall, type TapeApi } from '../client/api';

const NS = moduleNamespace('self_tape_upload');
const tap = 'min-h-11';
export const megabytes = (bytes: number) => Math.max(0.1, Math.round((bytes / 1024 / 1024) * 10) / 10);
const day = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric' });

/** Plays a tape through a ten-minute link, asked for when the member taps Watch. */
export function TapePlayer({ applicationId, api, label }: { applicationId: string; api: TapeApi; label: string }) {
  const { t } = useT(NS);
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  if (src === undefined) {
    return <Button variant="secondary" className={tap} aria-label={t('watchLabel', { label })} onClick={async () => setSrc(await api.playUrl(applicationId))}>{t('watch')}</Button>;
  }
  if (src === null) return <p role="alert" className="text-sm text-danger">{t('watchFailed')}</p>;
  return <video controls preload="metadata" src={src} aria-label={label} className="mt-2 aspect-video w-full max-w-xl bg-black" />;
}

function TapeCard({ row, limits, api, focus, onChange }: { row: MyTapeCall; limits: Limits; api: TapeApi; focus: boolean; onChange: () => void }) {
  const { t } = useT(NS);
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = row.role_name ? t('tapeFor', { title: row.title, role: row.role_name }) : row.title;
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const problem = fileProblem(file, limits);
    if (problem) { setError(problem === 'kind' ? t('problem.kind') : t('problem.size', { mb: megabytes(limits.max_bytes) })); return; }
    setProgress(0);
    const r = await api.upload(row.application_id, file, setProgress);
    setProgress(null);
    if (input.current) input.current.value = '';
    if (!r.ok) { setError(r.error.errors[0] ?? t('problem.failed')); return; }
    onChange();
  };
  const remove = async () => {
    setError(null);
    const r = await api.remove(row.application_id);
    if (!r.ok) { setError(r.error.errors[0] ?? t('problem.failed')); return; }
    onChange();
  };
  return (
    <Card as="li" className={`p-4 ${focus ? 'border-tungsten' : ''}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-xl"><Link to={`/casting/${row.call_id}`} className="hover:underline">{row.title}</Link></h2>
        <span className="text-sm text-muted">{row.open ? (row.closes_on ? t('closes', { date: day(row.closes_on) }) : t('openNow')) : t('closed')}</span>
      </div>
      {row.role_name && <p className="text-sm text-muted">{t('role', { role: row.role_name })}</p>}
      {row.tape ? (
        <div className="mt-3 space-y-2">
          <p className="text-sm">{t('uploaded', { date: fmtDate(row.tape.uploaded_at, { month: 'short', day: 'numeric' }), mb: megabytes(row.tape.size_bytes) })}</p>
          <TapePlayer applicationId={row.application_id} api={api} label={label} />
        </div>
      ) : <p className="mt-3 text-sm text-muted">{row.open ? t('noTapeYet') : t('noTapeClosed')}</p>}
      {row.open && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input ref={input} type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" className="sr-only" id={`tape-${row.application_id}`}
            onChange={(e) => void pick(e.target.files?.[0])} disabled={progress !== null} />
          <label htmlFor={`tape-${row.application_id}`} className={`${tap} inline-flex cursor-pointer items-center border border-tungsten px-4 text-sm text-tungsten hover:bg-tungsten-soft`}>
            {row.tape ? t('replace') : t('upload')}<span className="sr-only"> {label}</span>
          </label>
          {row.tape && <Button variant="ghost" className={tap} onClick={() => void remove()} disabled={progress !== null}>{t('remove')}<span className="sr-only"> {label}</span></Button>}
        </div>
      )}
      {progress !== null && (
        <div className="mt-3" aria-live="polite">
          <progress value={progress} max={1} className="w-full max-w-xl" aria-label={t('uploading')} />
          <p className="text-sm text-muted">{t('uploadingShare', { share: Math.round(progress * 100) })}</p>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </Card>
  );
}

/** A signed-out visitor: what this is, and the usual ways in (joining is by invitation). No member data is asked for. */
export function Guest({ ns }: { ns: string }) {
  const { t } = useT(ns);
  return (
    <EmptyState title={t('guest.title')} action={(
      <div className="flex flex-wrap gap-3">
        <ButtonLink to="/join" className="min-h-11">{t('guest.invite')}</ButtonLink>
        <ButtonLink to="/sign-in" variant="secondary" className="min-h-11">{t('guest.signIn')}</ButtonLink>
      </div>
    )}>{t('guest.body')}</EmptyState>
  );
}

export default function Screen({ api = tapeApi }: { api?: TapeApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [params] = useSearchParams();
  const focus = params.get('application');
  const [rows, setRows] = useState<MyTapeCall[] | null | undefined>(undefined);
  const [limits, setLimits] = useState<Limits | null>(null);
  const load = useCallback(async () => {
    const [mine, lim] = await Promise.all([api.mine(), api.limits()]);
    setLimits(lim);
    setRows(mine);
  }, [api]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);
  const header = (
    <PageHeader eyebrow={t('eyebrow')} title={t('title')}>
      {t('intro', { mb: megabytes(limits?.max_bytes ?? 95 * 1024 * 1024), days: limits?.keep_days ?? 90 })}
    </PageHeader>
  );
  if (!signedIn) return <>{header}<Guest ns={NS} /></>;
  if (rows === undefined) return <>{header}<Skeleton className="h-48" /></>;
  if (rows === null || !limits) return <>{header}<EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => { setRows(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState></>;
  const sorted = focus ? [...rows].sort((a, b) => Number(b.application_id === focus) - Number(a.application_id === focus)) : rows;
  return (
    <>
      {header}
      {!limits.ready && <p role="note" className="mb-4 border border-line px-4 py-3 text-sm">{t('notReady')}</p>}
      {sorted.length === 0 ? (
        <EmptyState title={t('empty.title')} action={<ButtonLink to="/casting" className={tap}>{t('empty.action')}</ButtonLink>}>{t('empty.body')}</EmptyState>
      ) : (
        <ul className="space-y-4">
          {sorted.map((row) => <TapeCard key={row.application_id} row={row} limits={limits} api={api} focus={row.application_id === focus} onChange={() => void load()} />)}
        </ul>
      )}
      <p className="mt-6 text-sm text-muted">{t('privacy', { days: limits.keep_days })}</p>
    </>
  );
}
