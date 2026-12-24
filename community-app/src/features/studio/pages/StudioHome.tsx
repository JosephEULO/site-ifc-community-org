import { useState } from 'react';
import { CardArranger } from '@/features/cardLayout/CardArranger';
import { MyEngagementCard } from '../../engagement/EngagementCard';
import { MyBadgesCard } from '../../badges/MyBadgesCard';
import { MemberScoreCard } from '../../memberScore/MemberScoreCard';
import { ComposerDialog } from '@/features/media/Composer';
import { FeaturedMembers, YourSpaces } from '../home/FeaturedMembers';
import { CommunityGlance } from '../home/CommunityGlance';
import { FeaturedProjects } from '../home/FeaturedProjects';
import { GettingStarted } from '../home/GettingStarted';
import { HomeAdmin } from '../home/HomeAdmin';
import { HomeFeed } from '../home/HomeFeed';
import { HomeHero } from '../home/HomeHero';
import { LabCard, MembersOnline, UpcomingEvents } from '../home/HomeRail';
import { useT } from '@/core/i18n';
import { useOneColumn } from '@/core/useMediaQuery';
import { ChapterCards } from '@/features/chapters/ChapterCards';

/**
 * Studio Home (Joey's mockup, 2026-11-15). Desktop: the hero and tiles over the feed and a middle column, with a
 * far-right column running the full height beside them. Narrower screens: the right column joins the middle one,
 * and on phones everything stacks (hero, feed, then the side cards).
 */
export function StudioHome() {
  // One composer for the page: "Share an Update" in the hero and the post box both open it.
  const [composing, setComposing] = useState(false);
  const compose = () => setComposing(true);
  const { t } = useT('studio');
  const oneColumn = useOneColumn();
  return (
    /* Members drag the side cards where they want them; the order is saved to their account (Joey, 2026-11-15).
       "Arrange cards" sits beside the Admin button. */
    <CardArranger
      page="home"
      columnLabels={{ middle: t('Home.center'), right: t('Home.right') }}
      cards={{
        'featured-projects': { label: t('Home.cards.featured-projects'), node: <FeaturedProjects /> },
        'community-glance': { label: t('Home.cards.community-glance'), node: <CommunityGlance /> },
        'featured-members': { label: t('Home.cards.featured-members'), node: <FeaturedMembers /> },
        'your-spaces': { label: t('Home.cards.your-spaces'), node: <YourSpaces /> },
        'members-online': { label: t('Home.cards.members-online'), node: <MembersOnline /> },
        'upcoming-events': { label: t('Home.cards.upcoming-events'), node: <UpcomingEvents /> },
        'lab-card': { label: t('Home.cards.lab-card'), node: <LabCard /> },
      }}
    >
      {({ columns, toolbar }) => (
        // Starts right beside the menu and runs the page's width, like The Lounge (Joey, Nov 27: the gap beside the
        // menu was too big; Home was centred in 1260px, so wide screens got empty space on its left).
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_285px] xl:grid-cols-[minmax(0,1fr)_285px_310px]">
          <div className="flex min-w-0 flex-col gap-4 lg:col-span-2 xl:col-start-1 xl:row-start-1">
            <HomeHero onShare={compose} />
            <HomeAdmin actions={toolbar} />
            {/* Chapter cards (Joey, Nov 20): one per open chapter, each opening the chapter's own site. */}
            <ChapterCards />
            {/* On a phone or an upright tablet the side cards come after the whole feed, so the score is one line up here that taps open. */}
            {oneColumn && <MemberScoreCard compact />}
            <GettingStarted />
            <MyBadgesCard />
            {oneColumn && <MyEngagementCard />}
          </div>
          <div className="min-w-0 lg:col-start-1 lg:row-start-2">
            <HomeFeed onCompose={compose} />
          </div>
          {/* Below xl the middle and right cards share one column; at xl they split into two ("contents"). */}
          <div className="flex flex-col gap-5 lg:col-start-2 lg:row-start-2 xl:contents">
            <div className="flex flex-col gap-5 xl:col-start-2 xl:row-start-2 xl:self-start">
              {columns.middle}
            </div>
            <aside aria-label={t('Home.happening')} className="flex flex-col gap-5 xl:col-start-3 xl:row-span-2 xl:row-start-1 xl:self-start">
              {/* The member's own private score (Joey, Nov 17), outside the arranged cards so it never lands in a shared layout. */}
              {!oneColumn && <><MemberScoreCard /><MyEngagementCard /></>}
              {columns.right}
            </aside>
          </div>
          <ComposerDialog open={composing} onOpenChange={setComposing} />
        </div>
      )}
    </CardArranger>
  );
}
