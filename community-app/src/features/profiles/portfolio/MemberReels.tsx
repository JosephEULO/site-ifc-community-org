/**
 * One pop-up card for all of a member's reels (switch reel_popup): a click on any reel inside opens the card on it, and
 * the card swipes through all of the member's reels (Joseph, Dec 31, 2026), whichever section they sit in.
 */
import { isModuleOn } from '@/core/api';
import { useT } from '@/core/i18n';
import { reelKindText, sectionText, type PortfolioSectionDef } from '@/core/taxonomy';
import type { Member } from '@/core/types';
import { ReelGallery } from '@/features/richtext';
import { ReelTitle } from './ReelTitle';

/** `sections` are the ones this profile shows its reader, in its order; nothing outside them reaches the card. */
export function MemberReels({ member, sections, children }: { member: Member; sections: readonly PortfolioSectionDef[]; children: React.ReactNode }) {
  const { t } = useT('profiles');
  const reels = sections.filter((s) => s.layout === 'reel').flatMap((section) => (member.portfolio[section.id] ?? []).map(({ id, still, values }) => {
    const title = values.title || t('Reel.reel');
    // The words Featured Work puts under a reel: its title and length, then its type, or its section's name when it has none.
    const kind = (isModuleOn('video_types') && reelKindText(values)) || sectionText(section);
    return { id, url: values.video, title, heading: <ReelTitle title={title} length={values.length} />, kind, still };
  }));
  return <ReelGallery reels={reels}>{children}</ReelGallery>;
}
