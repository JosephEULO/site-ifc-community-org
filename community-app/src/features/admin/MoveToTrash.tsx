import { useState } from 'react';
import { TRASH_KIND_LABEL, trashItem, type TrashKind } from '@/core/operations';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { Button } from '@/design-system';
import { Errors, inputClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { useT } from '@/core/i18n';

/**
 * "Move to trash" for the Super Admin on any post, comment, event, project, Space or member.
 * It asks once, with an optional note, and says the item can be restored for 30 days.
 * Renders nothing for anyone else (the server refuses them too).
 */
export function MoveToTrash({ kind, id, label, className, onDone }: { kind: TrashKind; id: string; label: string; className?: string; onDone?: () => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [asking, setAsking] = useState(false);
  if (!isSuperAdmin(viewer)) return null;
  if (asking) return <TrashConfirm kind={kind} id={id} label={label} onDone={() => { setAsking(false); onDone?.(); }} onCancel={() => setAsking(false)} />;
  return (
    <button type="button" onClick={() => setAsking(true)} aria-label={t('MoveToTrash.label', { label })}
      className={className ?? 'text-xs font-medium text-danger underline-offset-2 hover:underline'}>
      {t('MoveToTrash.button')}
    </button>
  );
}

/** The confirmation itself, for places (like a "…" menu) that open it from their own control. */
export function TrashConfirm({ kind, id, label, onDone, onCancel }: { kind: TrashKind; id: string; label: string; onDone?: () => void; onCancel: () => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [note, setNote] = useState('');
  const move = useAdminMutation(() => trashItem(viewer, kind, id, note.trim() || undefined), () => onDone?.());
  const what = TRASH_KIND_LABEL[kind].toLowerCase();
  return (
    <div role="group" aria-label={t('MoveToTrash.label', { label })} className="flex w-full flex-col gap-2 border border-danger/40 p-3 text-start text-sm">
      <p>{t(`TrashConfirm.body.${kind}`, { defaultValue: `This ${what} disappears for everyone now. You can restore it from Admin, Trash for 30 days.` })}</p>
      <label className="text-xs text-muted">{t('TrashConfirm.note')}
        <input className={inputClass} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </label>
      <Errors errors={move.errors} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="danger" onClick={() => move.run(undefined)} disabled={move.pending}>{t('MoveToTrash.button')}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>{t('keepIt')}</Button>
      </div>
    </div>
  );
}
