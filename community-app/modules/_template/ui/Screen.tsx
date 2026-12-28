import { PageHeader, moduleNamespace, useT } from '@/core/public';

/** template_module's page. Words come from this module's own i18n folder (namespace mod_template_module). */
export default function Screen() {
  const { t } = useT(moduleNamespace('template_module'));
  return (
    <PageHeader title={t('screen.title')}>
      <p>{t('screen.intro')}</p>
    </PageHeader>
  );
}
