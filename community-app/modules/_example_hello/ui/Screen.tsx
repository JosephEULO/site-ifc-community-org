import { useEffect, useState } from 'react';
import { PageHeader, Skeleton, moduleNamespace, useT } from '@/core/public';
import { getGreeting } from '../client/api';

/** example_hello's page: the latest greeting from its own table. */
export default function Screen({ load = getGreeting }: { load?: () => Promise<string | null> }) {
  const { t } = useT(moduleNamespace('example_hello'));
  const [greeting, setGreeting] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    load().then((g) => { if (live) setGreeting(g); }, () => { if (live) setGreeting(null); });
    return () => { live = false; };
  }, [load]);
  return (
    <PageHeader title={t('screen.title')}>
      <p>{t('screen.intro')}</p>
      {greeting === undefined && <Skeleton className="h-6 w-64" />}
      {greeting === null && <p role="alert">{t('screen.failed')}</p>}
      {greeting && <p data-testid="greeting">{greeting}</p>}
    </PageHeader>
  );
}
