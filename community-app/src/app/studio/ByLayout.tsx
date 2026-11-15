import { useLayout } from '@/core/layout';

/** Shows the Studio version of a page in the Studio layout, and the usual page in Calm and Classic. */
export function ByLayout({ studio, children }: { studio: React.ReactNode; children: React.ReactNode }) {
  return <>{useLayout() === 'studio' ? studio : children}</>;
}
