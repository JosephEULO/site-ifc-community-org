import { useState } from 'react';
import { CardArranger } from '@/features/cardLayout/CardArranger';
import { ComposerDialog } from '@/features/media/Composer';
import { FeaturedMembers, YourSpaces } from '../home/FeaturedMembers';
import { CommunityGlance } from '../home/CommunityGlance';
import { FeaturedProjects } from '../home/FeaturedProjects';
import { HomeAdmin } from '../home/HomeAdmin';
import { HomeFeed } from '../home/HomeFeed';
import { HomeHero } from '../home/HomeHero';
import { LabCard, MembersOnline, UpcomingEvents } from '../home/HomeRail';

/**
 * Studio Home (Joey's mockup, 2026-11-15). Desktop: the hero and tiles over the feed and a middle column, with a
 * far-right column running the full height beside them. Narrower screens: the right column joins the middle one,
 * and on phones everything stacks (hero, feed, then the side cards).
 */
export function StudioHome() {
  // One composer for the page: "Share an Update" in the hero and the post box both open it.
  const [composing, setComposing] = useState(false);
  const compose = () => setComposing(true);
  return (
    /* Members drag the side cards where they want them; the order is saved to their account (Joey, 2026-11-15).
       "Arrange cards" sits beside the Admin button. */
    <CardArranger
      page="home"
      columnLabels={{ middle: 'Center column', right: 'Right column' }}
      cards={{
        'featured-projects': { label: 'Featured projects', node: <FeaturedProjects /> },
        'community-glance': { label: 'Community at a Glance', node: <CommunityGlance /> },
        'featured-members': { label: 'Featured members', node: <FeaturedMembers /> },
        'your-spaces': { label: 'Your Spaces', node: <YourSpaces /> },
        'members-online': { label: 'Members online', node: <MembersOnline /> },
        'upcoming-events': { label: 'Upcoming events', node: <UpcomingEvents /> },
        'lab-card': { label: 'Indie Film Lab', node: <LabCard /> },
      }}
    >
      {({ columns, toolbar }) => (
        <div className="mx-auto grid max-w-[1260px] gap-5 lg:grid-cols-[minmax(0,1fr)_285px] xl:grid-cols-[minmax(0,1fr)_285px_310px]">
          <div className="flex min-w-0 flex-col gap-4 lg:col-span-2 xl:col-start-1 xl:row-start-1">
            <HomeHero onShare={compose} />
            <HomeAdmin actions={toolbar} />
          </div>
          <div className="min-w-0 lg:col-start-1 lg:row-start-2">
            <HomeFeed onCompose={compose} />
          </div>
          {/* Below xl the middle and right cards share one column; at xl they split into two ("contents"). */}
          <div className="flex flex-col gap-5 lg:col-start-2 lg:row-start-2 xl:contents">
            <div className="flex flex-col gap-5 xl:col-start-2 xl:row-start-2 xl:self-start">
              {columns.middle}
            </div>
            <aside aria-label="Happening now" className="flex flex-col gap-5 xl:col-start-3 xl:row-span-2 xl:row-start-1 xl:self-start">
              {columns.right}
            </aside>
          </div>
          <ComposerDialog open={composing} onOpenChange={setComposing} />
        </div>
      )}
    </CardArranger>
  );
}
