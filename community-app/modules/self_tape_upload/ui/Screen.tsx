import { PageHeader, moduleNamespace, useT } from '@/core/public';

/** self_tape_upload's page. Words come from this module's own i18n folder (namespace mod_self_tape_upload). */
export default function Screen() {
  const { t } = useT(moduleNamespace('self_tape_upload'));
  return (
    <PageHeader title={t('screen.title')}>
      <p>{t('screen.intro')}</p>
    </PageHeader>
  );
}
