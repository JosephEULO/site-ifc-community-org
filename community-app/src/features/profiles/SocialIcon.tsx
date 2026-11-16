import { LINK_KINDS, httpsHost, linkLabel, type LinkKind, type ProfileLink } from '@/core/profile/links';
import { useT } from '@/core/i18n';

/**
 * Profile links as icons (Joey, 2026-11-14: "I want the social Links to show up as icons"). Simple one-colour marks
 * drawn here (no outside icon files), in the page's text colour, so they suit both themes. A Website or Portfolio
 * link that points at a known site (say an Instagram address saved as "Website") shows that site's mark.
 */
export function iconKindFor(link: ProfileLink): LinkKind {
  if (link.kind !== 'website' && link.kind !== 'portfolio') return link.kind;
  const host = httpsHost(link.url);
  if (!host) return link.kind;
  const match = LINK_KINDS.find((k) => k.hosts?.some((h) => host === h || host.endsWith(`.${h}`)));
  return match?.id ?? link.kind;
}

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const T = { fill: 'currentColor', fontFamily: 'Inter, system-ui, sans-serif', fontWeight: 700, textAnchor: 'middle' } as const;

const MARKS: Record<LinkKind, React.ReactNode> = {
  website: <><circle cx="12" cy="12" r="9" {...S} /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" {...S} /></>,
  portfolio: <><rect x="3" y="7" width="18" height="13" rx="2" {...S} /><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7M3 12.5h18" {...S} /></>,
  imdb: <><rect x="1.5" y="6" width="21" height="12" rx="2.5" fill="currentColor" /><text x="12" y="15.4" fontSize="8" {...T} fill="var(--color-ink, #0b0b0d)">IMDb</text></>,
  instagram: <><rect x="3.5" y="3.5" width="17" height="17" rx="5" {...S} /><circle cx="12" cy="12" r="4" {...S} /><circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" /></>,
  tiktok: <path d="M13.5 3v11.2a3.3 3.3 0 1 1-3.3-3.3M13.5 3c.4 2.6 2.2 4.4 4.9 4.6" {...S} strokeWidth={2.2} />,
  youtube: <><rect x="2" y="5.5" width="20" height="13" rx="4" fill="currentColor" /><path d="M10 9.2v5.6l4.8-2.8Z" fill="var(--color-ink, #0b0b0d)" /></>,
  vimeo: <path d="M3 9.2 4.6 11c1.3-1 2-1.1 2.4.4L9.5 19c.8 2 1.8 2 3.4.4C16 16 19 12.4 20.4 8.6c1.1-3-1.3-4.6-4.3-3.3-1.5.7-2.6 2-3 3.4 1.6-.9 3-.8 2.6 1.3-.3 1.5-1.9 4-3.1 4.7-.8.5-1.3-.3-1.7-1.6-.5-1.6-1-4.9-1.6-6.4-.6-1.4-2-1.4-3.3-.5Z" fill="currentColor" />,
  x: <path d="M4 4l16 16M20 4 4 20" {...S} strokeWidth={2.2} />,
  facebook: <><circle cx="12" cy="12" r="9.5" fill="currentColor" /><path d="M13.3 21.4v-7.2h2.3l.4-2.8h-2.7V9.7c0-.8.3-1.4 1.4-1.4H16V5.9a17 17 0 0 0-2.1-.1c-2.1 0-3.5 1.3-3.5 3.6v2H8v2.8h2.4v7.2" fill="var(--color-ink, #0b0b0d)" /></>,
  // i18n-ignore: the LinkedIn mark, not wording
  linkedin: <><rect x="2.5" y="2.5" width="19" height="19" rx="3" fill="currentColor" /><text x="12" y="16.6" fontSize="11" {...T} fill="var(--color-ink, #0b0b0d)">in</text></>,
  letterboxd: <><circle cx="5.5" cy="12" r="3.3" fill="currentColor" /><circle cx="12" cy="12" r="3.3" fill="currentColor" opacity="0.75" /><circle cx="18.5" cy="12" r="3.3" fill="currentColor" opacity="0.5" /></>,
  threads: <text x="12" y="18" fontSize="18" {...T}>@</text>,
  bluesky: <path d="M12 11c-1.4-2.8-5.3-7.8-8-6.5-1.9.9-.6 6 .2 7.2 1 1.3 3 1.6 5 1-3.6.9-4.6 3.2-2.4 5.2 2.4 2.1 4.2-.6 5.2-3.2 1 2.6 2.8 5.3 5.2 3.2 2.2-2 1.2-4.3-2.4-5.2 2 .6 4 .3 5-1 .8-1.2 2.1-6.3.2-7.2-2.7-1.3-6.6 3.7-8 6.5Z" fill="currentColor" />,
};

export function SocialIcon({ kind, className }: { kind: LinkKind; className?: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>{MARKS[kind]}</svg>;
}

/** The row of link icons on a profile: each opens the link in a new tab, named for screen readers and on hover. */
export function ProfileLinkIcons({ links }: { links: ProfileLink[] }) {
  const { t } = useT('profiles');
  return (
    <ul className="mt-3 flex flex-wrap gap-2" aria-label={t('ProfileSections.names.links')}>
      {links.map((l, i) => {
        const kind = iconKindFor(l);
        const label = kind === l.kind ? linkLabel(l.kind) : `${linkLabel(kind)} (${linkLabel(l.kind)})`;
        const where = l.url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '');
        return (
          <li key={`${l.kind}-${i}`}>
            <a
              href={l.url}
              target="_blank"
              rel="noopener noreferrer nofollow ugc"
              title={t('ProfileLinkIcons.title', { label, where })}
              className="grid size-10 place-items-center rounded-full border border-line text-text/85 transition hover:border-tungsten hover:text-tungsten focus-visible:outline-2 focus-visible:outline-tungsten"
            >
              <SocialIcon kind={kind} className="size-5" />
              <span className="sr-only">{t('ProfileLinkIcons.srLink', { label, where })}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
