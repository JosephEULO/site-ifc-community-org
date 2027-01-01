/**
 * The banner v2's link row (owner-approved, Dec 13, 2026): small rounded-square tiles, 30px. The first opens the member's
 * tifc member card; then their links, each with its brand's official mark (brandIcons.ts, Simple Icons). IMDb is its
 * wordmark; Website is a globe and Portfolio a briefcase. Tiles are neutral and take the brand's color on hover. Only plain
 * http(s) addresses are shown, and every link opens in a new tab with rel="noopener noreferrer".
 */
import clsx from 'clsx';
import type { CSSProperties } from 'react';
import { linkLabel, type LinkKind, type ProfileLink } from '@/core/profile/links';
import { safeExternalUrl } from '@/core/profileBanner';
import { useT } from '@/core/i18n';
import { iconKindFor } from '../SocialIcon';
import { BRAND_MARKS } from './brandIcons';

const TILE = 'inline-grid size-[30px] shrink-0 place-items-center rounded-lg bg-text/10 text-text no-underline transition-colors duration-150 sm:bg-white/15 sm:text-white '
  + 'hover:bg-[var(--brand)] hover:text-[var(--brand-fg)] focus-visible:bg-[var(--brand)] focus-visible:text-[var(--brand-fg)] '
  + 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current';
const brand = (hex: string, fg: string) => ({ '--brand': hex, '--brand-fg': fg } as CSSProperties);
/** Website and portfolio light up white with dark marks, like the mockup; the member card in its gold. */
const PLAIN = brand('#F8FAFC', '#0F172A');
const CARD = brand('#EAB308', '#422006');

const STROKE = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** A link the banner may show: a plain http(s) address, with the kind its mark is drawn from. */
export interface BannerLink { kind: LinkKind; shown: LinkKind; url: string }
export function bannerLinks(links: readonly ProfileLink[] | undefined): BannerLink[] {
  return (links ?? []).flatMap((l) => {
    const url = safeExternalUrl(l.url);
    return url ? [{ kind: l.kind, shown: iconKindFor({ ...l, url }), url }] : [];
  });
}

function Mark({ kind }: { kind: LinkKind }) {
  if (kind === 'imdb') return <span className="font-[Impact,'Arial_Black',sans-serif] text-[10px] font-black tracking-[-0.02em]">IMDb</span>;
  if (kind === 'website') return <svg aria-hidden viewBox="0 0 24 24" className="size-[15px]"><circle cx="12" cy="12" r="9" {...STROKE} /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" {...STROKE} /></svg>;
  if (kind === 'portfolio') return <svg aria-hidden viewBox="0 0 24 24" className="size-[15px]"><rect x="3" y="7" width="18" height="13" rx="2" {...STROKE} /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18" {...STROKE} /></svg>;
  const m = BRAND_MARKS[kind];
  return m ? <svg aria-hidden viewBox="0 0 24 24" className="size-[15px]" fill="currentColor"><path d={m.path} /></svg> : null;
}

/** The member card mark, enlarged in the middle as in the mockup. */
function CardMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[21px]" {...STROKE}>
      <rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="11" r="2" /><path d="M5.5 16c.6-1.4 1.7-2.1 3-2.1s2.4.7 3 2.1M14 10h4M14 13.5h3" />
    </svg>
  );
}

/** On a phone (iPhone.dc.html): 32px tiles in one row that scrolls sideways when they don't fit, each with a 44px hit area. */
const COMPACT = 'relative size-8 after:absolute after:-inset-1.5 after:content-[""]';

export function BannerLinks({ links, onMemberCard, className, compact = false }: { links: readonly BannerLink[]; onMemberCard: () => void; className?: string; compact?: boolean }) {
  const { t } = useT('profiles');
  return (
    <ul className={clsx('flex items-center gap-1.5', compact ? 'flex-nowrap overflow-x-auto overscroll-x-contain px-1.5 py-1.5 -mx-1.5 -my-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden' : 'flex-wrap', className)}
      aria-label={t('BannerV2.links')} data-compact={compact || undefined}>
      <li className={compact ? 'shrink-0' : undefined}>
        <button type="button" onClick={onMemberCard} className={clsx(TILE, compact && COMPACT, 'cursor-pointer border-0 p-0')} style={CARD}
          aria-label={t('BannerV2.memberCard')} title={t('BannerV2.memberCard')} aria-haspopup="dialog">
          <CardMark />
        </button>
      </li>
      {links.map((l, i) => {
        const name = linkLabel(l.shown);
        const m = BRAND_MARKS[l.shown];
        return (
          <li key={`${l.kind}-${i}`} className={compact ? 'shrink-0' : undefined}>
            <a href={l.url} target="_blank" rel="noopener noreferrer" className={clsx(TILE, compact && COMPACT)} style={m ? brand(m.hex, m.fg) : PLAIN}
              title={name} aria-label={t('BannerV2.opensNewTab', { name })} data-link-kind={l.shown}>
              <Mark kind={l.shown} />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
