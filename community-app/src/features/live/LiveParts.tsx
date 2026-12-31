import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useLiveStatus } from '@/core/live/status';
import { liveNow, type LiveSession } from '@/core/live';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDateTime, t as tr, useT } from '@/core/i18n';
import { Avatar, ButtonLink, memberHref } from '@/design-system';
import { useMobileLayoutV2 } from '@/core/layout/mobileV2';
import { useSetupQuiet } from '@/features/welcome/useSetupQuiet';

/** Sessions live now in Spaces this member can see. Refreshes every half minute. */
export function useLiveNow() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  return useQuery({ queryKey: ['live-now', account.id, version], queryFn: () => liveNow(viewer), enabled: Boolean(viewer.member), refetchInterval: 30_000 }).data ?? [];
}

export function LiveDot({ className }: { className?: string }) {
  return <span aria-hidden className={clsx('inline-block size-2 rounded-full bg-[#e5484d] motion-safe:animate-pulse', className)} />;
}

/**
 * The "Live now" card above every page while someone is live in a Space this member can see (Joey, 2026-11-15, from
 * his mockup): the host's LIVE picture, then "Live now", the title large, the host and Space underneath, and Watch on
 * the right (under it on phones). Other live sessions sit behind a small "+2 more" chip. A session that ends drops off
 * at once (the realtime "ended" in src/core/live/status.ts).
 */
export function LiveNowBar() {
  const { t } = useT('live');
  const sessions = useLiveNow();
  const ended = useLiveStatus((st) => st.ended);
  const { pathname } = useLocation();
  const v2 = useMobileLayoutV2();
  const quiet = useSetupQuiet(); // hidden during the welcome gates and the tour (WELCOME-001)
  const shown = sessions.filter((x) => pathname !== `/live/${x.id}` && !ended[x.id]);
  if (quiet || !shown.length) return null;
  const s = shown[0]!;
  const others = shown.slice(1);
  // Consistent phone and tablet layout: a slim 48px strip on every page but Home, which keeps the full card.
  if (v2 && pathname !== '/') return (
    <section aria-label={t('LiveNowBar.label')} data-live-strip
      className="relative mb-4 flex h-12 items-center gap-3 rounded-xl border border-line bg-[linear-gradient(100deg,rgba(220,24,32,0.14),rgba(220,24,32,0.04)_40%,transparent_75%)] ps-2 pe-1 shadow-[inset_3px_0_0_var(--live-red)] rtl:bg-[linear-gradient(-100deg,rgba(220,24,32,0.14),rgba(220,24,32,0.04)_40%,transparent_75%)] rtl:shadow-[inset_-3px_0_0_var(--live-red)]">
      {s.host && <span className="shrink-0"><Avatar member={s.host} size="sm" /></span>}
      <p className="flex min-w-0 flex-1 items-center gap-2 text-sm">
        <span className="label-caps inline-flex shrink-0 items-center gap-1.5 text-[11px] text-live-text"><LiveDot />{t('LiveNowBar.label')}</span>
        <span dir="auto" className="truncate font-medium as-written">{s.title}</span>
      </p>
      {others.length > 0 && <span className="hidden shrink-0 text-xs sm:inline"><MoreLive sessions={others} /></span>}
      <Link to={`/live/${s.id}`} className="ifc-hit inline-flex h-9 shrink-0 items-center rounded-lg border border-text/40 px-3 text-sm font-medium hover:border-tungsten hover:text-tungsten">
        {t('LiveNowBar.watch')}<span className="sr-only">: {s.title}</span>
      </Link>
    </section>
  );
  return (
    <section
      aria-label={t('LiveNowBar.label')}
      className="relative mb-6 flex flex-col gap-4 overflow-visible rounded-xl border border-line bg-[linear-gradient(100deg,rgba(220,24,32,0.14),rgba(220,24,32,0.04)_40%,transparent_75%)] p-4 shadow-[inset_3px_0_0_var(--live-red)] rtl:bg-[linear-gradient(-100deg,rgba(220,24,32,0.14),rgba(220,24,32,0.04)_40%,transparent_75%)] rtl:shadow-[inset_-3px_0_0_var(--live-red)] sm:flex-row sm:items-center sm:gap-5 sm:p-5"
    >
      <div className="flex min-w-0 flex-1 items-center gap-4 sm:gap-5">
        {s.host && <span className="shrink-0 pb-2"><Avatar member={s.host} size="feature" to={memberHref(s.host)} /></span>}
        <div className="flex min-w-0 flex-col gap-1">
          <span className="label-caps inline-flex items-center gap-2 text-[11px] text-live-text"><LiveDot />{t('LiveNowBar.label')}</span>
          <p dir="auto" className="truncate font-display text-xl font-semibold leading-snug sm:text-[1.35rem] as-written">{s.title}</p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
            <span>{s.host?.displayName ?? t('LivePage.aHost')}</span>
            <span aria-hidden>·</span>
            <span>{s.space.name}</span>
            {others.length > 0 && <MoreLive sessions={others} />}
          </p>
        </div>
      </div>
      <ButtonLink to={`/live/${s.id}`} variant="secondary" className="w-full shrink-0 rounded-lg px-7 py-3 text-sm sm:w-auto">{t('LiveNowBar.watch')}<span className="sr-only">: {s.title}</span></ButtonLink>
    </section>
  );
}

/** "+2 more": a small chip that lists the other sessions live now. */
function MoreLive({ sessions }: { sessions: LiveSession[] }) {
  const { t } = useT('live');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const listId = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <span ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        className="ifc-btn-sm inline-flex items-center gap-1.5 rounded-full border border-live-text/40 bg-[#dc1820]/15 px-2.5 py-0.5 text-xs font-medium text-live-text-strong hover:border-live-text/70 hover:text-live-text-hover"
      >
        <LiveDot className="size-1.5" />{t('MoreLive.more', { count: sessions.length })}
      </button>
      {open && (
        <ul id={listId} aria-label={t('MoreLive.label')} className="absolute start-0 top-full z-40 mt-2 w-72 max-w-[80vw] overflow-hidden rounded-xl border border-line bg-surface shadow-2xl shadow-black/50">
          {sessions.map((x) => (
            <li key={x.id}>
              <Link to={`/live/${x.id}`} onClick={() => setOpen(false)} className="flex items-center gap-3 px-3 py-2.5 hover:bg-surface-2">
                {x.host && <span className="shrink-0 pb-1.5"><Avatar member={x.host} size="sm" /></span>}
                <span className="min-w-0">
                  <span dir="auto" className="block truncate text-sm font-medium text-text as-written">{x.title}</span>
                  <span className="block truncate text-xs text-muted">{x.host?.displayName ?? t('LivePage.aHost')} · {x.space.name}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

export function sessionWhen(s: LiveSession): string {
  const d = new Date(s.status === 'live' ? s.startedAt : s.endedAt ?? s.startedAt);
  const time = fmtDateTime(d, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return s.status === 'live' ? tr('live:sessionWhen.since', { time }) : tr('live:sessionWhen.ended', { time });
}
