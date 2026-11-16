/**
 * Pieces the Studio Casting Calls and Job Board pages share (Builder 2, 2026-11-16): the pill tab row, the search
 * box, save and Spotlight buttons, and the right-column cards (post, my applications, my posts, closing soon).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Link } from 'react-router';
import {
  APPLICATION_LABELS, deadlineLabel, listMyApplications, listMyPostings, listSavedListings, setListingFeatured, toggleSavedListing,
  type ApplicationStatus, type ListingRef,
} from '@/core/collab';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate } from '@/core/permissions';
import { Icon } from '@/design-system';
import { goldButton, Pill, SectionTitle, StudioCard, type PillTone } from '../kit';
import { shortDate } from '@/features/collab/shared';

type IconName = Parameters<typeof Icon>[0]['name'];

/** The rounded pill tabs used on the Studio list pages (as on Members and Discover). */
export function PillTabs<T extends string>({ tabs, current, onChange, label }: {
  tabs: readonly { id: T; label: string; icon: IconName; count?: number }[]; current: T; onChange: (id: T) => void; label: string;
}) {
  return (
    <div role="group" aria-label={label} className="no-scrollbar flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1.5 sm:flex-wrap sm:overflow-visible">
      {tabs.map((t) => {
        const on = t.id === current;
        return (
          <button key={t.id} type="button" aria-pressed={on} onClick={() => onChange(t.id)}
            className={clsx('inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2.5 text-[15px] transition',
              on ? 'bg-gradient-to-b from-[#e8b94f] to-[#c9952f] font-semibold text-ink' : 'text-text hover:bg-surface-2')}>
            <Icon name={t.icon} className="size-5 [stroke-width:1.45]" />{t.label}
            {t.count !== undefined && t.count > 0 && <span className={clsx('rounded-full px-1.5 text-xs', on ? 'bg-ink/20' : 'bg-surface-2 text-text/85')}>{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SearchBox({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder: string }) {
  return (
    <label className="relative min-w-0 flex-1">
      <span className="sr-only">{label}</span>
      <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-text/85" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="w-full rounded-full border border-line bg-surface py-2.5 pl-11 pr-4 text-sm placeholder:text-text/85 focus:border-tungsten focus:outline-none" />
    </label>
  );
}

export const selectClass = 'rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-tungsten focus:outline-none';

/** The viewer's saved listings, as "casting:<id>" and "job:<id>". */
export function useSavedListings(): Set<string> {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data = [] } = useQuery({ queryKey: ['saved-listings', account.id, version], queryFn: () => listSavedListings(viewer), enabled: Boolean(viewer.member) });
  return new Set(data);
}

/** The bookmark on a casting call or job card. Private to the member. */
export function SaveListingButton({ target, saved, title, className }: { target: ListingRef; saved: boolean; title: string; className?: string }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: () => toggleSavedListing(viewer, target),
    onSuccess: (r) => { if (r.ok) void qc.invalidateQueries({ queryKey: ['saved-listings'] }); },
  });
  if (!viewer.member) return null;
  return (
    <button type="button" aria-pressed={saved} aria-label={`Save ${title}`} disabled={toggle.isPending} onClick={() => toggle.mutate()}
      className={clsx('grid size-8 place-items-center rounded-md bg-ink/70 text-tungsten transition hover:bg-ink', className)}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill={saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.7} strokeLinejoin="round"><path d="M6 3h12v18l-6-4.5L6 21z" /></svg>
    </button>
  );
}

/** Staff only: put a listing in the Spotlight or take it out. */
export function SpotlightButton({ target, featured, title }: { target: ListingRef; featured: boolean; title: string }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const bump = useSession((s) => s.bumpStore);
  const change = useMutation({
    mutationFn: () => setListingFeatured(viewer, target, !featured),
    onSuccess: async (r) => { if (r.ok) { bump(); await qc.invalidateQueries(); } },
  });
  if (!canModerate(viewer)) return null;
  return (
    <button type="button" disabled={change.isPending} onClick={() => change.mutate()}
      className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs text-text transition hover:border-tungsten/60">
      <Icon name="spark" className="size-3.5 text-tungsten" />{featured ? 'Take out of Spotlight' : 'Put in Spotlight'}<span className="sr-only">: {title}</span>
    </button>
  );
}

export function DeadlinePill({ applyBy }: { applyBy: string | null }) {
  const label = deadlineLabel(applyBy);
  return label ? <Pill tone="rose">{label}</Pill> : null;
}

const STATUS_TONE: Record<ApplicationStatus, PillTone> = { submitted: 'neutral', shortlisted: 'goldSolid', hired: 'green', declined: 'neutral', withdrawn: 'neutral' };

/** The poster's call to action, or what tier posting starts at. */
export function PostCard({ can, label, note, onPost, upgrade }: { can: boolean; label: string; note: string; onPost: () => void; upgrade: string }) {
  const { viewer } = useViewer();
  if (!viewer.member) return null;
  return (
    <StudioCard as="div" className="flex flex-col gap-2 p-4">
      {can ? (
        <>
          <button type="button" className={clsx(goldButton, 'w-full py-3 text-base')} onClick={onPost}><Icon name="plus" className="size-5" />{label}</button>
          <p className="text-center text-xs text-text/85">{note}</p>
        </>
      ) : (
        <p className="text-sm text-text/85">{upgrade} <Link to="/settings#membership" className="text-tungsten hover:underline">See tiers</Link></p>
      )}
    </StudioCard>
  );
}

/** Your own applications of one kind, with where each stands. */
export function MyApplicationsCard({ kind, title }: { kind: 'casting' | 'job'; title: string }) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data = [] } = useQuery({ queryKey: ['my-applications', account.id, version], queryFn: () => listMyApplications(viewer), enabled: Boolean(viewer.member) });
  const mine = data.filter((a) => a.kind === kind);
  if (!mine.length) return null;
  const base = kind === 'casting' ? '/casting/' : '/jobs/';
  return (
    <StudioCard aria-labelledby={`my-apps-${kind}`} className="flex flex-col gap-3 p-5">
      <SectionTitle id={`my-apps-${kind}`}>{title}</SectionTitle>
      <ul className="flex flex-col divide-y divide-line">
        {mine.slice(0, 6).map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
            <Link to={`${base}${a.listingId}`} className="min-w-0 hover:text-tungsten">
              <span className="block truncate text-sm font-medium">{a.title}</span>
              <span className="block break-words text-xs text-text/85">{a.roleName ? `${a.roleName} · ` : ''}Applied {shortDate(a.createdAt)}</span>
            </Link>
            <Pill tone={STATUS_TONE[a.status]}>{APPLICATION_LABELS[a.status]}</Pill>
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

/** Your own posts of one kind, with how many people applied. */
export function MyPostingsCard({ kind, title }: { kind: 'casting' | 'job'; title: string }) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['my-postings', account.id, version], queryFn: () => listMyPostings(viewer), enabled: Boolean(viewer.member) });
  const list = (kind === 'casting' ? data?.calls : data?.jobs) ?? [];
  if (!list.length) return null;
  const base = kind === 'casting' ? '/casting/' : '/jobs/';
  return (
    <StudioCard aria-labelledby={`my-posts-${kind}`} className="flex flex-col gap-3 p-5">
      <SectionTitle id={`my-posts-${kind}`}>{title}</SectionTitle>
      <ul className="flex flex-col divide-y divide-line">
        {list.slice(0, 6).map((l) => {
          const n = data?.applicants[l.id] ?? 0;
          return (
            <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
              <Link to={`${base}${l.id}`} className="min-w-0 truncate text-sm font-medium hover:text-tungsten">{l.title}</Link>
              <span className="flex shrink-0 items-center gap-2">
                {l.status !== 'open' && <Pill tone="neutral">{l.status === 'filled' ? 'Filled' : 'Closed'}</Pill>}
                <span className="rounded-full bg-tungsten px-2 text-xs font-semibold text-ink" title={`${n} ${n === 1 ? 'applicant' : 'applicants'}`}>{n}<span className="sr-only"> {n === 1 ? 'applicant' : 'applicants'}</span></span>
              </span>
            </li>
          );
        })}
      </ul>
    </StudioCard>
  );
}

/** Listings whose apply-by date is coming up, soonest first. */
export function ClosingSoonCard<T extends { id: string; title: string; applyBy: string | null }>({ items, kind, title }: { items: T[]; kind: 'casting' | 'job'; title: string }) {
  const soon = items.filter((i) => deadlineLabel(i.applyBy)).sort((a, b) => (a.applyBy ?? '').localeCompare(b.applyBy ?? '')).slice(0, 4);
  if (!soon.length) return null;
  const base = kind === 'casting' ? '/casting/' : '/jobs/';
  return (
    <StudioCard aria-labelledby={`closing-${kind}`} className="flex flex-col gap-3 p-5">
      <SectionTitle id={`closing-${kind}`}>{title}</SectionTitle>
      <ul className="flex flex-col divide-y divide-line">
        {soon.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 py-2.5">
            <Link to={`${base}${i.id}`} className="min-w-0 truncate text-sm font-medium hover:text-tungsten">{i.title}</Link>
            <DeadlinePill applyBy={i.applyBy} />
          </li>
        ))}
      </ul>
    </StudioCard>
  );
}

