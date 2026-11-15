import { useParams } from 'react-router';
import { SpacePage } from '@/features/spaces/SpacePage';
import { LoungePage } from '../lounge/LoungePage';

/** The Lounge's slug (the menu's "The Lounge" goes to /spaces/lounge). */
const LOUNGE_SLUG = 'lounge';

/**
 * 'spaces/:slug' in the Studio layout: the Lounge gets Joey's Lounge mockup; every other Space keeps the usual Space page.
 */
export function StudioLounge() {
  const { slug = '' } = useParams();
  if (slug !== LOUNGE_SLUG) return <SpacePage />;
  return <LoungePage key={slug} slug={slug} />;
}
