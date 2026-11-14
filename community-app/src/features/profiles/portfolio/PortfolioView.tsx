import { Link } from 'react-router';
import { TMDB_NOTICE } from '@/core/profile/links';
import { portfolioSectionsFor } from '@/core/taxonomy';
import type { Member } from '@/core/types';
import { Card, MockBadge } from '@/design-system';
import { sectionRenderers } from './renderers';

/**
 * A member's portfolio: sections from their current roles, primary role first.
 * Empty sections are hidden from others; the owner sees a prompt to fill them.
 */
export function PortfolioView({ member, isOwner }: { member: Member; isOwner: boolean }) {
  const sections = portfolioSectionsFor(member.roles);
  const filled = sections.filter((s) => (member.portfolio[s.id]?.length ?? 0) > 0);
  const shown = isOwner ? sections : filled;

  if (shown.length === 0) {
    return <p className="text-sm text-muted">No portfolio items shared yet.</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      {shown.map((section) => {
        const entries = member.portfolio[section.id] ?? [];
        const Renderer = sectionRenderers[section.layout];
        return (
          <Card as="section" key={section.id} className="p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-display text-2xl">{section.label}</h3>
              {(section.layout === 'media-grid' || section.layout === 'reel') && entries.length > 0 && <MockBadge>Placeholder media</MockBadge>}
            </div>
            {entries.length > 0 ? (
              <>
                <Renderer section={section} entries={entries} />
                {entries.some((e) => e.id.startsWith('tmdb-')) && <p className="mt-3 text-xs text-muted">Some credits came from TMDB. {TMDB_NOTICE}</p>}
              </>
            ) : (
              <p className="text-sm text-muted">
                {section.description}{' '}
                <Link to="/me/edit" className="text-tungsten underline-offset-4 hover:underline">Add to your portfolio</Link>
              </p>
            )}
          </Card>
        );
      })}
    </div>
  );
}
