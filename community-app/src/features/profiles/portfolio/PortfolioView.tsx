import { Link } from 'react-router';
import { tmdbNotice } from '@/core/profile/links';
import { portfolioSectionsFor, sectionDescriptionText, sectionText } from '@/core/taxonomy';
import { useT } from '@/core/i18n';
import type { Member } from '@/core/types';
import { Card, MockBadge } from '@/design-system';
import { sectionRenderers } from './renderers';
import { isPhotoValue, photoUploadsOn } from './PortfolioPhoto';

/**
 * A member's portfolio: sections from their current roles, primary role first.
 * Empty sections are hidden from others; the owner sees a prompt to fill them.
 */
export function PortfolioView({ member, isOwner }: { member: Member; isOwner: boolean }) {
  const { t } = useT('profiles');
  const sections = portfolioSectionsFor(member.roles);
  const filled = sections.filter((s) => (member.portfolio[s.id]?.length ?? 0) > 0);
  const shown = isOwner ? sections : filled;

  if (shown.length === 0) {
    return <p className="text-sm text-muted">{t('PortfolioView.empty')}</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      {shown.map((section) => {
        const entries = member.portfolio[section.id] ?? [];
        const Renderer = sectionRenderers[section.layout];
        // A photo section where every entry has a real photo (switch headshot_uploads) is no placeholder any more.
        const realPhotos = section.layout === 'media-grid' && photoUploadsOn() && entries.every((e) => isPhotoValue(e.values.media));
        return (
          <Card as="section" key={section.id} className="p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="min-w-0 break-words font-display text-2xl">{sectionText(section)}</h3>
              {(section.layout === 'media-grid' || section.layout === 'reel') && entries.length > 0 && !realPhotos && <MockBadge>{t('PortfolioView.placeholderMedia')}</MockBadge>}
            </div>
            {entries.length > 0 ? (
              <>
                <Renderer section={section} entries={entries} />
                {entries.some((e) => e.id.startsWith('tmdb-')) && <p className="mt-3 text-xs text-muted">{t('PortfolioView.fromTmdb')} {tmdbNotice()}</p>}
              </>
            ) : (
              <p className="text-sm text-muted">
                {sectionDescriptionText(section)}{' '}
                <Link to="/me/edit" className="text-tungsten underline-offset-4 hover:underline">{t('PortfolioView.addToPortfolio')}</Link>
              </p>
            )}
          </Card>
        );
      })}
    </div>
  );
}
