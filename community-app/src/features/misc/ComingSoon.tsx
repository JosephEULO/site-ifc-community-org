import { Card, MockBadge, PageHeader } from '@/design-system';
import { useT } from '@/core/i18n';

export function ComingSoon({ title, body }: { title: string; body: string }) {
  const { t } = useT('misc');
  return (
    <div className="max-w-2xl">
      <PageHeader eyebrow={t('ComingSoon.eyebrow')} title={title}>{body}</PageHeader>
      <Card className="p-6">
        <MockBadge>{t('ComingSoon.badge')}</MockBadge>
        <p className="mt-3 text-sm text-muted">{t('ComingSoon.body')}</p>
      </Card>
    </div>
  );
}
