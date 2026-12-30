import { PageHeader, moduleNamespace, useT } from '@/core/public';

/** beta_admin's page. Words come from this module's own i18n folder (namespace mod_beta_admin). */
export default function Screen() {
  const { t } = useT(moduleNamespace('beta_admin'));
  return (
    <PageHeader title={t('screen.title')}>
      <p>{t('screen.intro')}</p>
    </PageHeader>
  );
}
