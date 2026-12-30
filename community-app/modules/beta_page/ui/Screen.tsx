import { PageHeader, moduleNamespace, useT } from '@/core/public';

/** beta_page's page. Words come from this module's own i18n folder (namespace mod_beta_page). */
export default function Screen() {
  const { t } = useT(moduleNamespace('beta_page'));
  return (
    <PageHeader title={t('screen.title')}>
      <p>{t('screen.intro')}</p>
    </PageHeader>
  );
}
