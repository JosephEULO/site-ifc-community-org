import { PageHeader, moduleNamespace, useT } from '@/core/public';

/** beta_hq's page. Words come from this module's own i18n folder (namespace mod_beta_hq). */
export default function Screen() {
  const { t } = useT(moduleNamespace('beta_hq'));
  return (
    <PageHeader title={t('screen.title')}>
      <p>{t('screen.intro')}</p>
    </PageHeader>
  );
}
