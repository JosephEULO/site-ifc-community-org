import { PageHeader, moduleNamespace, useT } from '@/core/public';

/** casting_alerts's page. Words come from this module's own i18n folder (namespace mod_casting_alerts). */
export default function Screen() {
  const { t } = useT(moduleNamespace('casting_alerts'));
  return (
    <PageHeader title={t('screen.title')}>
      <p>{t('screen.intro')}</p>
    </PageHeader>
  );
}
