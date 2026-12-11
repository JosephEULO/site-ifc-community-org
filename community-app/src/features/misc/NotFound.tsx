import { ButtonLink, EmptyState } from '@/design-system';
import { useT } from '@/core/i18n';

export function NotFound() {
  const { t } = useT('misc');
  return (
    <EmptyState page title={t('NotFound.title')} action={<ButtonLink to="/">{t('NotFound.back')}</ButtonLink>}>
      {t('NotFound.body')}
    </EmptyState>
  );
}
