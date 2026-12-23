import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useLocation, useNavigate } from 'react-router';
import { pathSkipsTour, tourOn } from '@/core/tour';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Icon } from '@/design-system';
import { useSaveTour, useTour } from './TourHost';

/**
 * Profile menu: "Take the tour" (TOUR-002; owner, Dec 23, 2026: "The tour should always be available In users profile
 * menus"). There for every member while the guided_tour switch is on, whether they finished, skipped or turned off the
 * tour that starts by itself. It starts at the first stop. The tour is never drawn on a few pages (policies and the like),
 * so from those it goes Home first.
 */
export function TourMenuItem({ className, iconClassName }: { className: string; iconClassName: string }) {
  const { t } = useT('tour');
  const { viewer } = useViewer();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const save = useSaveTour();
  const show = useTour((s) => s.show);
  if (!tourOn() || !viewer.member) return null;
  const start = () => {
    if (pathSkipsTour(pathname)) navigate('/');
    // The menu gives focus back to its button as it closes; the tour opens just after, so its first heading keeps focus.
    window.setTimeout(() => { show(0); void save({ restart: true }); }, 50);
  };
  return <Dropdown.Item className={className} onSelect={start}><Icon name="play" className={iconClassName} />{t('take')}</Dropdown.Item>;
}
