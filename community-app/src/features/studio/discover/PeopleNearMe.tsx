/**
 * Discover's People Near Me (owner, Dec 23, 2026: "Add People Near Me as a Menu Option"): members in your city, then the
 * rest of your state, from the place each one put on their profile and chose to show. Never a device's location.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { membersNear } from '@/core/community';
import { useT } from '@/core/i18n';
import { EmptyState, Skeleton } from '@/design-system';
import { goldButton } from '../kit';
import { PeopleToConnect } from './DiscoverV2';

export function PeopleNearMe() {
  const { viewer, account } = useViewer();
  const { t } = useT('studioDiscover');
  const place = viewer.member?.location.trim() ?? '';
  const { data = [], isLoading } = useQuery({ queryKey: ['near', 'wide', account.id, place], queryFn: () => membersNear(viewer, undefined, true), enabled: Boolean(place) });
  if (!place) {
    return <EmptyState title={t('Near.noPlace')} action={<Link to="/me/edit" className={goldButton}>{t('Near.addPlace')}</Link>}>{t('Near.noPlaceBody')}</EmptyState>;
  }
  if (isLoading) return <Skeleton className="h-60" />;
  if (data.length === 0) {
    return <EmptyState title={t('Near.none')} action={<Link to="/members?tab=location" className={goldButton}>{t('Near.browse')}</Link>}>{t('Near.noneBody', { place })}</EmptyState>;
  }
  return <PeopleToConnect members={data} title={t('Page.tabs.near')} showPlace />;
}
