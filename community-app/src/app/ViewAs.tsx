/**
 * View as a member level (Joey, Nov 28, 2026: "as a Super Admin, to be able to view the site as a Free Member, Emerging
 * Member, Talent Member, and Studio Member", then "Yes, all five"), behind the view_as switch (starts off).
 *   ViewAsMenuItems - one box that opens Visitor and the five levels, and Stop viewing as, last in the menu under your photo (Studio's UserMenu, the live
 *                     site's AccountMenu, the preview's account switcher). Super Admins only, while the switch is on.
 *   ViewAsBanner    - the gold bar pinned at the top of every page while viewing, with Exit.
 *   ViewAsSync      - ends View as on sign-out, for an account that isn't a Super Admin, or when the switch is off; and
 *                     reports each start and end to the audit log (core/api/viewAsAudit, audit M4).
 * These read the REAL role (useRealViewer, isRealSuperAdmin): the rest of the site sees a plain member (core/viewAs).
 */
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { IS_LIVE, isModuleOn, modulesReady } from '@/core/api';
import { useLiveSession } from '@/core/auth/liveSession';
import { useSession } from '@/core/auth/session';
import { useRealViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { tierName } from '@/core/membership/tiers';
import { isRealSuperAdmin } from '@/core/permissions';
import { Icon } from '@/design-system';
import { isViewAsRole, isViewAsTier, stopViewAs, useViewAsStore, VIEW_AS_ROLES, VIEW_AS_TIERS, type ViewAsTier } from '@/core/viewAs';
import { BACKEND } from '@/core/api/backend';
import { installViewAsAudit } from '@/core/api/viewAsAudit';

/** True for a signed-in Super Admin (their real role) while the view_as switch is on. */
export function useViewAsAvailable(): boolean {
  const { viewer } = useRealViewer();
  useSession((s) => s.storeVersion); // follow the switch when it's flipped or read from the database
  return isRealSuperAdmin(viewer) && isModuleOn('view_as');
}

/** Start and end View as. Every page's data is fetched again, under the new level. */
export function useViewAsControls() {
  const { viewer } = useRealViewer();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const refresh = () => {
    useSession.getState().bumpStore();
    void queryClient.invalidateQueries();
  };
  return {
    enter: (tier: ViewAsTier) => {
      const me = viewer.member;
      if (!me || !isRealSuperAdmin(viewer)) return;
      useViewAsStore.getState().start(me.id, tier);
      // Admin isn't open to a member: leave it for Home rather than land on "no access".
      if (pathname === '/admin' || pathname.startsWith('/admin/')) navigate('/');
      refresh();
    },
    exit: () => {
      stopViewAs();
      refresh();
    },
  };
}

/** A level's name: Visitor, the tier's own name, or a role (Moderator, Sponsor, Space Admin). */
function levelName(t: (key: string, opts?: Record<string, unknown>) => string, id: ViewAsTier): string {
  if (id === 'visitor') return t('ViewAs.visitor');
  if (isViewAsRole(id)) return t(`ViewAs.role_${id}`);
  return tierName(id);
}

/** The levels (Visitor and the tiers), then the roles under their own heading (SA-001). */
const VIEW_AS_LEVEL_IDS = VIEW_AS_TIERS.filter((id) => !isViewAsRole(id));

const radioClass = 'flex cursor-pointer items-center rounded-lg px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface-2 data-[state=checked]:bg-tungsten-soft data-[state=checked]:font-semibold data-[state=checked]:text-tungsten';
const boxClass = 'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm font-medium outline-none data-[highlighted]:border-tungsten aria-expanded:border-tungsten';

/**
 * The View as section of an account menu (Radix dropdown), or nothing for anyone but a Super Admin with the switch on.
 * One box that opens the list of levels (Joey, Dec 3: "can we make this a drop down list? Put it at the bottom of the
 * menu?"); each menu places it last, below Log out. The box shows the level being viewed, or "Choose a view".
 */
export function ViewAsMenuItems({ itemClassName, separatorClassName }: { itemClassName: string; separatorClassName: string }) {
  const { t } = useT('app');
  const available = useViewAsAvailable();
  const tier = useViewAsStore((s) => s.tier);
  const { enter, exit } = useViewAsControls();
  const [open, setOpen] = useState(false);
  const labelId = useId();
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  // The list opens at the bottom of a menu that scrolls: bring all of it into view (VIEWAS-002).
  useLayoutEffect(() => { if (open) listRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [open]);
  if (!available) return null;
  return (
    <>
      <Dropdown.Separator className={separatorClassName} />
      <Dropdown.Group aria-labelledby={labelId} className="px-1 pb-1">
        <Dropdown.Label id={labelId} className="px-2 pb-1.5 pt-1 text-xs font-semibold uppercase tracking-[0.16em] text-tungsten">{t('ViewAs.menuLabel')}</Dropdown.Label>
        <Dropdown.Item
          className={boxClass}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onSelect={(e) => { e.preventDefault(); setOpen((o) => !o); }}
        >
          <span>{tier ? levelName(t, tier) : t('ViewAs.choose')}</span>
          <Icon name="chevron" className={`size-4 text-muted transition ${open ? 'rotate-180' : ''}`} />
        </Dropdown.Item>
        {open && (
          <div ref={listRef} id={listId} className="mt-1.5 scroll-mb-4 rounded-lg border border-line p-1">
            <Dropdown.RadioGroup value={tier ?? ''} onValueChange={(v) => { if (isViewAsTier(v)) { setOpen(false); enter(v); } }}>
              {VIEW_AS_LEVEL_IDS.map((id) => (
                <Dropdown.RadioItem key={id} value={id} className={radioClass}>{levelName(t, id)}</Dropdown.RadioItem>
              ))}
              <Dropdown.Label className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted">{t('ViewAs.rolesLabel')}</Dropdown.Label>
              {VIEW_AS_ROLES.map((id) => (
                <Dropdown.RadioItem key={id} value={id} className={radioClass}>{levelName(t, id)}</Dropdown.RadioItem>
              ))}
            </Dropdown.RadioGroup>
            {tier && (
              <Dropdown.Item className={itemClassName} onSelect={() => { setOpen(false); exit(); }}>{t('ViewAs.stop', { level: levelName(t, tier) })}</Dropdown.Item>
            )}
          </div>
        )}
      </Dropdown.Group>
    </>
  );
}

/**
 * The gold bar at the top of every page while a Super Admin views the site as a level. It stays pinned while the page
 * scrolls; its height is kept in --view-as-h so the sticky header and side menu sit just below it.
 */
export function ViewAsBanner() {
  const { t } = useT('app');
  const tier = useViewAsStore((s) => s.tier);
  const who = useViewAsStore((s) => s.memberId);
  const { viewer } = useRealViewer();
  const { exit } = useViewAsControls();
  const ref = useRef<HTMLDivElement>(null);
  const shown = Boolean(tier && viewer.member && viewer.member.id === who);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!shown || !el) { root.style.removeProperty('--view-as-h'); return; }
    const measure = () => root.style.setProperty('--view-as-h', `${el.offsetHeight}px`);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => { observer?.disconnect(); root.style.removeProperty('--view-as-h'); };
  }, [shown]);

  if (!shown || !tier) return null;
  const level = levelName(t, tier);
  return (
    // data-theme="dark" keeps the brand gold (#fcc01a) with near-black ink text in every theme (about 12:1).
    <div ref={ref} data-theme="dark" role="region" aria-label={t('ViewAs.region')} className="sticky top-0 z-[45] border-b border-ink/20 bg-tungsten text-ink">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 py-2 text-sm">
        <p role="status" className="min-w-0 text-center">
          <strong className="font-semibold">{t('ViewAs.banner', { level })}</strong>
          <span className="hidden sm:inline"> · {t('ViewAs.bannerHint')}</span>
        </p>
        <button
          type="button"
          onClick={exit}
          aria-label={t('ViewAs.exitLabel')}
          className="shrink-0 rounded-md border border-ink bg-ink px-3 py-1 text-sm font-semibold text-tungsten transition hover:bg-ink/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {t('ViewAs.exit')}
        </button>
      </div>
    </div>
  );
}

/**
 * Ends View as when it no longer applies: signed out, someone else signed in, the account isn't a Super Admin, or the
 * view_as switch is off. On the live site it waits for the sign-in and the switches to be read first, so a reload
 * keeps the level.
 */
export function ViewAsSync() {
  const { viewer } = useRealViewer();
  const ready = useLiveSession((s) => s.ready);
  const version = useSession((s) => s.storeVersion);
  const tier = useViewAsStore((s) => s.tier);
  const who = useViewAsStore((s) => s.memberId);
  const queryClient = useQueryClient();
  // Audit M4: each start and end of View as goes into the audit log (the data service; Cloudflare only).
  useEffect(() => (BACKEND === 'cloudflare' ? installViewAsAudit() : undefined), []);
  useEffect(() => {
    if (!tier) return;
    if (IS_LIVE && !ready) return;
    const me = viewer.member;
    const switchOff = modulesReady() && !isModuleOn('view_as');
    if (!me || me.id !== who || !isRealSuperAdmin(viewer) || switchOff) {
      stopViewAs();
      void queryClient.invalidateQueries();
    }
  }, [tier, who, viewer, ready, version, queryClient]);
  return null;
}
