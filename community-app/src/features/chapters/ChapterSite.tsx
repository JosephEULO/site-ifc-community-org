/**
 * Chapter sites (Joey, Nov 20): nyc.theindiefilmcollective.org and the rest are this same app. On a chapter's address
 * the app opens that chapter's home, shows only the pages switched on for it, opens in its language, and lets guests
 * look around when Guest preview is on for it. Everywhere else nothing changes.
 *
 * Guests (Joey, Nov 20: "non-members and visitors ... can view the site ... but cannot leave comments or create
 * anything, also any join button should follow the Onboarding workflow that's on the public facing page"): they see
 * what a signed-out visitor already may (the database refuses them every write), and every join goes to the public
 * site's Count Me In sign-up.
 */
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { onReferralRemembered, pendingReferral } from '@/core/billing';
import { currentChapterSlug, getChapter, guestsMayPreview, onboardingUrl, type ChapterDetail } from '@/core/chapters';
import { useT } from '@/core/i18n';
import { rememberedInvite } from '@/core/onboardingSignups';
import { Button, ButtonAnchor, ButtonLink, Card, Skeleton, Still } from '@/design-system';
import { useChaptersKey } from './useChaptersKey';

export interface ChapterSite {
  /** The chapter whose site this is (from the address), or null on the community's own site. */
  slug: string | null;
  /** That chapter, once loaded; null when it's closed or not there for this viewer. */
  chapter: ChapterDetail | null;
  loading: boolean;
}

const NONE: ChapterSite = { slug: null, chapter: null, loading: false };
const Ctx = createContext<ChapterSite>(NONE);
export const useChapterSite = () => useContext(Ctx);

export function ChapterSiteProvider({ children, slug: given }: { children: ReactNode; /** Tests pass one; the app reads the address. */ slug?: string | null }) {
  const [slug] = useState(() => (given !== undefined ? given : currentChapterSlug()));
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const { data, isLoading } = useQuery({ queryKey: ['chapters', 'site', slug, ...key], queryFn: () => getChapter(viewer, slug!), enabled: Boolean(slug) });
  const value: ChapterSite = slug ? { slug, chapter: data ?? null, loading: isLoading } : NONE;
  useEffect(() => {
    if (value.chapter) document.title = `${value.chapter.name} · Indie Film Collective`;
  }, [value.chapter]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Pages a guest can always reach on a chapter's site: signing in, and the steps around it. */
const OPEN_TO_ALL = ['/sign-in', '/forgot-password', '/reset-password', '/auth/callback', '/join', '/newsletter', '/unsubscribe'];

/**
 * The public site's invite request, with the code of the member whose invite link this visitor opened in this tab, so that
 * member gets the credit (REFERRAL-CREDIT-001). Only while invite links open the main site's sign-up
 * (invite_to_front_signup): with that switch off the main site answers a code by sending the visitor back to /r/ here, and
 * they would never reach the request.
 */
export function useOnboardingUrl(slug: string | null): string {
  const code = useSyncExternalStore(onReferralRemembered, pendingReferral, () => null);
  return onboardingUrl(slug, isModuleOn('invite_to_front_signup') ? code : null);
}

/** Join for a guest: the public site's Count Me In sign-up, with the chapter they came from. */
export function GuestJoinLink({ slug, plain, children }: { slug: string | null; /** A text link instead of a button. */ plain?: boolean; children?: ReactNode }) {
  const { t } = useT('chapters');
  const label = children ?? t('guestJoin');
  const href = useOnboardingUrl(slug);
  return plain
    ? <a href={href} className="font-semibold text-tungsten hover:underline">{label}</a>
    : <ButtonAnchor href={href} className="px-4 py-2.5">{label}</ButtonAnchor>;
}

function ChapterClosed() {
  const { t } = useT('chapters');
  const { slug } = useChapterSite();
  return (
    <Card as="section" aria-labelledby="chapter-closed" className="mx-auto mt-6 flex max-w-xl flex-col gap-4 p-6 text-center">
      <h1 id="chapter-closed" className="font-display text-3xl">{t('closedTitle')}</h1>
      <p className="text-sm text-muted">{t('closedBody')}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <GuestJoinLink slug={slug} />
        <ButtonLink to="/sign-in" variant="secondary" className="px-4 py-2.5">{t('signIn')}</ButtonLink>
      </div>
    </Card>
  );
}

/** What a guest sees on a chapter's site while guest preview is off for it: the chapter, and the way in. */
function ChapterGuestLanding({ chapter }: { chapter: ChapterDetail }) {
  const { t } = useT('chapters');
  return (
    <section aria-labelledby="chapter-landing" className="mx-auto flex max-w-3xl flex-col gap-5">
      <Still still={chapter.cover} className="h-44 w-full rounded-[var(--radius-card)] sm:h-64" shade={35} />
      <div className="min-w-0">
        <p className="label-caps mb-2 text-tungsten">{t('eyebrow')}</p>
        <h1 id="chapter-landing" className="font-display text-4xl break-words sm:text-5xl">{chapter.name}</h1>
        {chapter.area && <p className="mt-1 break-words text-muted">{chapter.area}</p>}
      </div>
      {chapter.description && <p className="whitespace-pre-line break-words">{chapter.description}</p>}
      <p className="text-sm text-muted">{t('landingBody')}</p>
      <div className="flex flex-wrap gap-2">
        <GuestJoinLink slug={chapter.slug} />
        <ButtonLink to="/sign-in" variant="secondary" className="px-4 py-2.5">{t('signIn')}</ButtonLink>
      </div>
    </section>
  );
}

/** A line on every page while a guest looks around. */
function GuestBanner({ slug }: { slug: string }) {
  const { t } = useT('chapters');
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div role="note" className="mb-5 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-tungsten/40 bg-tungsten/10 px-4 py-3 text-sm">
      <span className="min-w-0 basis-full break-words sm:basis-0 sm:flex-1">{t('guestBanner')}</span>
      <GuestJoinLink slug={slug} plain />
      <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => setHidden(true)}>{t('guestBannerHide')}</Button>
    </div>
  );
}

/**
 * A line on every page for a signed-in member from elsewhere (Joey, Nov 20: "Others a visit"): they look around; the
 * database refuses their posts, comments and reactions in the chapter's Space unless they're invited.
 */
function VisitorBanner({ name }: { name: string }) {
  const { t } = useT('chapters');
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div role="note" className="mb-5 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-line bg-surface-2 px-4 py-3 text-sm">
      <span className="min-w-0 basis-full break-words sm:basis-0 sm:flex-1">{t('visitorBanner', { name })}</span>
      <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => setHidden(true)}>{t('guestBannerHide')}</Button>
    </div>
  );
}

/**
 * Around every page of a chapter's site: members (and the Super Admin) go on as usual; guests look around when Guest
 * preview is on for the chapter, and otherwise see the chapter and the way in.
 */
export function ChapterSiteGate({ children }: { children: ReactNode }) {
  const site = useChapterSite();
  const { viewer } = useViewer();
  const { pathname } = useLocation();
  if (!site.slug || OPEN_TO_ALL.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return <>{children}</>;
  if (site.loading) return <Skeleton className="h-72" />;
  if (!site.chapter) return <ChapterClosed />;
  if (viewer.member) return site.chapter.takesPart ? <>{children}</> : <><VisitorBanner name={site.chapter.name} />{children}</>;
  if (guestsMayPreview(site.chapter, isModuleOn('guest_preview'))) return <><GuestBanner slug={site.chapter.slug} />{children}</>;
  return <ChapterGuestLanding chapter={site.chapter} />;
}

/**
 * On a chapter's site, /join goes to the public site's sign-up instead of the app's. On the community's own site it does
 * too while Invite-only joining is on (Tony, Dec 29: "All the links should say request an invite"), for a visitor who
 * came by a plain Request an invite link: no invite of their own, and not sent here from Sign in. The Join page stays
 * for everyone with an invite.
 */
export function ChapterJoinRedirect({ children }: { children: ReactNode }) {
  const { t } = useT('chapters');
  const site = useChapterSite();
  const { viewer } = useViewer();
  const [params] = useSearchParams();
  const { state } = useLocation();
  const fromSignIn = Boolean(params.get('email') || (state as { oauthNoAccount?: unknown } | null)?.oauthNoAccount);
  const plainVisit = !viewer.member && !params.get('invite') && !fromSignIn && !rememberedInvite();
  const request = useOnboardingUrl(site.slug);
  const target = site.slug || (plainVisit && isModuleOn('invite_only_join')) ? request : null;
  useEffect(() => { if (target) window.location.assign(target); }, [target]);
  if (!target) return <>{children}</>;
  return <p className="text-sm text-muted">{t('takingYou')} <a href={target} className="text-tungsten hover:underline">{t('guestJoin')}</a></p>;
}
