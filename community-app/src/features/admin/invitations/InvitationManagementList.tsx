import clsx from 'clsx';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { bulkInviteOnboarding, INVITATION_FILTERS, matchesFilter, matchesSearch, sendControlsOn, type InvitationFilter, type OnboardingSignup } from '@/core/onboardingSignups';
import { BatchSend } from './BatchSend';
import { useT } from '@/core/i18n';
import { Button } from '@/design-system';
import { Errors, inputClass } from '../AdminDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { InvitationManagementCard } from './InvitationManagementCard';
import { InvitationRow } from './InvitationRow';

const WIDE = '(min-width: 1100px)';
const BULK_MAX = 20;
const PAGE = 50;
/** True on a computer-width window (about 1100 pixels and wider): the card opens in a side panel there. */
function useWide() {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia?.(WIDE); m?.addEventListener('change', cb); return () => m?.removeEventListener('change', cb); },
    () => Boolean(window.matchMedia?.(WIDE).matches),
    () => false,
  );
}

/**
 * The Invitation Management list (admin_card_v2): filters with counts, search, Compact or Cards view, Bulk invite, and one
 * row per request. The list owns the data (one request, made by the section); opening a card asks for nothing more. On a
 * computer the open card sits in a side panel beside the list (focus moves into it, Escape closes it and focus goes back
 * to the row); narrower, it opens in place under its row. The open card is in the address (?card=<id>), so it can be
 * bookmarked or shared with another admin; only the Super Admin can open this screen.
 */
export function InvitationManagementList({ cards }: { cards: OnboardingSignup[] }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const wide = useWide();
  const [params, setParams] = useSearchParams();
  const openId = params.get('card');
  const [filter, setFilter] = useState<InvitationFilter>('all');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'compact' | 'cards'>(() => (sessionStorage.getItem('ifc-invite-view') === 'cards' ? 'cards' : 'compact'));
  const [shown, setShown] = useState(PAGE);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [askBulk, setAskBulk] = useState(false);
  const [bulk, setBulk] = useState<{ busy: boolean; errors: string[]; note: string }>({ busy: false, errors: [], note: '' });
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const heading = useRef<HTMLHeadingElement>(null);

  const counts = useMemo(() => Object.fromEntries(INVITATION_FILTERS.map((f) => [f, cards.filter((c) => matchesFilter(c, f)).length])) as Record<InvitationFilter, number>, [cards]);
  const list = useMemo(() => cards.filter((c) => matchesFilter(c, filter) && matchesSearch(c, query)), [cards, filter, query]);
  const open = cards.find((c) => c.id === openId) ?? null;
  const visible = list.slice(0, shown);
  // Review M3: a ?card= link to a card the list isn't showing (another filter, archived, or past the first page) still
  // opens it. The side panel shows it on a computer; otherwise it is shown above the list.
  const openOutside = Boolean(open) && !(wide && view === 'compact') && !visible.some((c) => c.id === open?.id);

  const setOpen = useCallback((id: string | null) => {
    setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('card', id); else n.delete('card'); return n; }, { replace: true });
  }, [setParams]);
  const openRef = useRef(openId);
  openRef.current = openId;
  // Stable, so opening one card redraws only the rows whose open state changed.
  const toggle = useCallback((id: string) => setOpen(openRef.current === id ? null : id), [setOpen]);
  const pick = useCallback((id: string, on: boolean) => setPicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; }), []);
  const close = () => { const id = openId; setOpen(null); if (id) requestAnimationFrame(() => rows.current.get(id)?.focus()); };

  // A card opened from a link (or a click) on a computer: focus moves into the side panel.
  useEffect(() => { if (open && (wide || openOutside)) heading.current?.focus(); }, [open?.id, wide]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { sessionStorage.setItem('ifc-invite-view', view); }, [view]);

  const pickedCards = cards.filter((c) => picked.has(c.id) && c.status !== 'joined' && !c.archivedAt);
  const sendBulk = async () => {
    setBulk({ busy: true, errors: [], note: '' });
    const res = await bulkInviteOnboarding(viewer, pickedCards.map((c) => c.id));
    if (!res.ok) return setBulk({ busy: false, errors: res.errors, note: '' });
    setBulk({ busy: false, errors: [], note: t('InvitationCard.bulkDone', { sent: res.value.sent.length, skipped: res.value.skipped.length + res.value.failed.length }) });
    setPicked(new Set());
    setAskBulk(false);
    await queryClient.invalidateQueries({ queryKey: ['onboarding-signups'] });
  };

  const panelIdFor = (id: string) => `invite-card-${id}`;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t('InvitationCard.filters')} className="flex flex-wrap gap-1.5">
          {INVITATION_FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setFilter(f); setShown(PAGE); }}
              className={clsx('min-h-11 rounded-full border px-3.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-tungsten', filter === f ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line bg-surface-2 hover:border-text/40')}>
              {t(`InvitationCard.filter.${f}`)} <span className="text-muted">{counts[f]}</span>
            </button>
          ))}
        </div>
        <input type="search" value={query} onChange={(e) => setQuery(e.currentTarget.value)} placeholder={t('InvitationCard.search')} aria-label={t('InvitationCard.search')} className={clsx(inputClass, 'min-h-11 max-w-64 rounded-full')} />
        <div role="group" aria-label={t('InvitationCard.view')} className="ms-auto flex overflow-hidden rounded-full border border-line">
          {(['compact', 'cards'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={clsx('min-h-11 px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tungsten', view === v ? 'bg-tungsten text-ink' : 'text-text hover:text-tungsten')}>{t(`InvitationCard.viewAs.${v}`)}</button>
          ))}
        </div>
      </div>
      {/* email_send_controls: Batch send all, with the email to send; off, nothing here. */}
      {sendControlsOn() && <BatchSend list={list} picked={pickedCards} />}
      {picked.size > 0 && (
        <div role="region" aria-label={t('InvitationCard.bulkBar')} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 py-2">
          <span className="text-sm">{t('InvitationCard.picked', { count: pickedCards.length })}</span>
          <Button type="button" size="sm" className="px-4 py-2" disabled={pickedCards.length === 0 || pickedCards.length > BULK_MAX} onClick={() => setAskBulk(true)}>{t('InvitationCard.bulkInvite')}</Button>
          <button type="button" className="min-h-11 text-sm text-muted hover:text-tungsten" onClick={() => setPicked(new Set())}>{t('InvitationCard.clearPicked')}</button>
          {pickedCards.length > BULK_MAX && <span className="text-sm text-danger">{t('InvitationCard.bulkTooMany', { max: BULK_MAX })}</span>}
        </div>
      )}
      <p role="status" className="text-sm text-success">{bulk.note}</p>
      {!askBulk && <Errors errors={bulk.errors} />}
      {openOutside && open && (
        <div id={panelIdFor(open.id)} data-testid="card-outside" className="flex flex-col gap-2">
          <p className="text-sm text-muted">{t('InvitationCard.openOutside')}</p>
          <InvitationManagementCard card={open} headingRef={heading} onClose={close} />
        </div>
      )}
      {list.length === 0 ? <p className="text-sm text-muted">{t('InvitationCard.empty')}</p> : view === 'cards' ? (
        <ul className="grid gap-3 lg:grid-cols-2">{visible.map((c) => <li key={c.id}><InvitationManagementCard card={c} /></li>)}</ul>
      ) : (
        <div className={clsx('grid gap-4', wide && open ? 'grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]' : 'grid-cols-[minmax(0,1fr)]')}>
          <ul className="flex min-w-0 flex-col gap-2">
            {visible.map((c) => (
              <li key={c.id} className="[content-visibility:auto] [contain-intrinsic-size:auto_72px]">
                <InvitationRow card={c} open={openId === c.id} panel={panelIdFor(c.id)} picked={picked.has(c.id)} onOpen={toggle} onPick={pick}
                  narrow={wide && Boolean(open)} rowRef={(el) => { if (el) rows.current.set(c.id, el); else rows.current.delete(c.id); }} />
                {!wide && openId === c.id && (
                  <div id={panelIdFor(c.id)} className="mt-2"><InvitationManagementCard card={c} headingRef={heading} onClose={close} /></div>
                )}
              </li>
            ))}
          </ul>
          {wide && open && (
            <aside id={panelIdFor(open.id)} aria-label={t('InvitationCard.panelLabel', { name: `${open.firstName} ${open.lastName}` })}
              onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) { e.preventDefault(); close(); } }}
              className="self-start lg:sticky lg:top-4">
              <InvitationManagementCard card={open} headingRef={heading} onClose={close} />
            </aside>
          )}
        </div>
      )}
      {list.length > shown && <Button type="button" variant="secondary" className="self-start px-4 py-2" onClick={() => setShown((n) => n + PAGE)}>{t('InvitationCard.showMore', { count: list.length - shown })}</Button>}
      {askBulk && (
        <ConfirmDialog title={t('InvitationCard.bulkAsk', { count: pickedCards.length })} description={t('InvitationCard.bulkWhy', { count: pickedCards.length })}
          confirm={t('InvitationCard.bulkYes', { count: pickedCards.length })} cancel={t('InvitationCard.cancel')} busy={bulk.busy}
          onClose={() => setAskBulk(false)} onConfirm={() => void sendBulk()}>
          <ul className="mt-3 max-h-40 overflow-y-auto text-sm text-muted">{pickedCards.map((c) => <li key={c.id}>{c.firstName} {c.lastName}</li>)}</ul>
          <div className="mt-2"><Errors errors={bulk.errors} /></div>
        </ConfirmDialog>
      )}
    </div>
  );
}
