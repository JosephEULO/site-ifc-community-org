import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { listTrash, purgeItem, restoreItem, TRASH_KIND_LABEL, type TrashEntry } from '@/core/operations';
import { shortDate } from '@/core/billing';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, EmptyState, Pill, Skeleton } from '@/design-system';
import { Errors } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';

/** Admin, Trash (Super Admin): what was moved to the trash in the last 30 days, to restore or delete for good. */
export function TrashPanel() {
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
        <h2 id={headingId} className="font-display text-3xl">Trash</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Anything moved to the trash disappears for everyone at once. It can be restored for 30 days, then it’s removed for good by the daily upkeep.
          Indie Film Lab, The Lounge and super-admin accounts can’t be trashed.
        </p>
      </div>
      <Errors errors={[...restore.errors, ...purge.errors]} />
      {isLoading ? <Skeleton className="h-24" /> : !data?.length ? (
        <EmptyState title="The trash is empty">Use “Move to trash” on a post, comment, event, project, Space or member to remove it.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="In the trash">
          {data.map((t: TrashEntry) => (
            <li key={t.id}>
              <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2"><Pill>{TRASH_KIND_LABEL[t.kind]}</Pill><span className="truncate font-medium">{t.label}</span></p>
                  <p className="mt-1 text-xs text-muted">
                    Moved {shortDate(t.trashedAt)}{t.trashedByName ? ` by ${t.trashedByName}` : ''}. Removed for good on {shortDate(t.purgeAfter)}.
                    {t.note ? ` Note: ${t.note}` : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => restore.run(t.id)} disabled={restore.pending} aria-label={`Restore ${t.label}`}>Restore</Button>
                  {confirm === t.id ? (
                    <>
                      <Button variant="danger" onClick={() => purge.run(t.id)} disabled={purge.pending}>Yes, delete for good</Button>
                      <Button variant="ghost" onClick={() => setConfirm(null)}>Keep it</Button>
                    </>
                  ) : (
                    <Button variant="ghost" onClick={() => setConfirm(t.id)} aria-label={`Delete ${t.label} for good`}>Delete for good</Button>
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
