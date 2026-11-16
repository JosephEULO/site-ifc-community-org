import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { listTrash, purgeItem, restoreItem, TRASH_KIND_LABEL, type TrashEntry } from '@/core/operations';
import { longDate } from './adminFormat';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, EmptyState, Pill, Skeleton } from '@/design-system';
import { Errors } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { useT } from '@/core/i18n';

/** Admin, Trash (Super Admin): what was moved to the trash in the last 30 days, to restore or delete for good. */
export function TrashPanel() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const headingId = useId();
  const { data, isLoading } = useQuery({ queryKey: ['trash', version], queryFn: () => listTrash(viewer) });
  const restore = useAdminMutation((id: string) => restoreItem(viewer, id));
  const purge = useAdminMutation((id: string) => purgeItem(viewer, id), () => setConfirm(null));
  const [confirm, setConfirm] = useState<string | null>(null);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div>
        <h2 id={headingId} className="font-display text-3xl">{t('TrashPanel.title')}</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          {t('TrashPanel.intro')}
        </p>
      </div>
      <Errors errors={[...restore.errors, ...purge.errors]} />
      {isLoading ? <Skeleton className="h-24" /> : !data?.length ? (
        <EmptyState title={t('TrashPanel.emptyTitle')}>{t('TrashPanel.emptyBody')}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3" aria-label={t('TrashPanel.listLabel')}>
          {data.map((item: TrashEntry) => (
            <li key={item.id}>
              <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2"><Pill>{t(`trashKinds.${item.kind}`, { defaultValue: TRASH_KIND_LABEL[item.kind] })}</Pill><span className="truncate font-medium">{item.label}</span></p>
                  <p className="mt-1 text-xs text-muted">
                    {item.trashedByName ? t('TrashPanel.movedBy', { date: longDate(item.trashedAt), name: item.trashedByName }) : t('TrashPanel.moved', { date: longDate(item.trashedAt) })}
                    {' '}{t('TrashPanel.removedOn', { date: longDate(item.purgeAfter) })}
                    {item.note ? ` ${t('TrashPanel.note', { note: item.note })}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => restore.run(item.id)} disabled={restore.pending} aria-label={t('TrashPanel.restoreLabel', { label: item.label })}>{t('TrashPanel.restore')}</Button>
                  {confirm === item.id ? (
                    <>
                      <Button variant="danger" onClick={() => purge.run(item.id)} disabled={purge.pending}>{t('TrashPanel.confirmPurge')}</Button>
                      <Button variant="ghost" onClick={() => setConfirm(null)}>{t('keepIt')}</Button>
                    </>
                  ) : (
                    <Button variant="ghost" onClick={() => setConfirm(item.id)} aria-label={t('TrashPanel.purgeLabel', { label: item.label })}>{t('TrashPanel.purge')}</Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
