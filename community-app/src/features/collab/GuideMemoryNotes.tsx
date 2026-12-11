/**
 * Guide memory (Joey, Dec 3, 2026): the short notes an AI guide keeps about you from your own chats with it, shown on that
 * chat so you always know what it remembers, with a way to clear one or all. Shown while the switch is off too (with no
 * line about it), so notes kept earlier can still be seen and cleared. Nothing shows when the switch is off and there
 * are no notes.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { forgetGuideMemory, guideMemory } from '@/core/guide';
import { useViewer } from '@/core/auth/useViewer';
import { Button } from '@/design-system';
import { useT } from '@/core/i18n';
import { Errors } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

export function GuideMemoryNotes({ guideProfileId, guideName }: { guideProfileId: string; guideName: string }) {
  const { t } = useT('collab');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const key = ['guide-memory', guideProfileId, viewer.member?.id ?? null];
  const { data } = useQuery({ queryKey: key, queryFn: () => guideMemory(viewer, guideProfileId), enabled: Boolean(viewer.member) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['guide-memory', guideProfileId] });
  const forget = useAdminMutation((target: { id: number } | { guideProfileId: string }) => forgetGuideMemory(viewer, target), refresh);
  if (!data || (!data.on && data.notes.length === 0)) return null;
  const n = data.notes.length;
  return (
    <section aria-labelledby={headingId} className="border-b border-line px-4 py-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="font-semibold">{t('GuideMemory.title', { name: guideName })}</h2>
        {n > 0 && (
          <button type="button" className="text-muted hover:text-tungsten" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
            {open ? t('GuideMemory.hide') : t('GuideMemory.show', { count: n })}
          </button>
        )}
      </div>
      {n === 0 && <p className="mt-1 text-muted">{t('GuideMemory.none', { name: guideName })}</p>}
      {n > 0 && open && (
        <>
          <p className="mt-1 text-muted">{t('GuideMemory.about')}</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {data.notes.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-2 bg-surface-2 px-2 py-1.5">
                <span className="min-w-0 break-words">{m.note}</span>
                <button type="button" className="shrink-0 text-muted hover:text-tungsten" disabled={forget.pending} onClick={() => forget.run({ id: m.id })}>
                  {t('GuideMemory.clear')}{' '}<span className="sr-only">{m.note}</span>
                </button>
              </li>
            ))}
          </ul>
          <Button type="button" variant="ghost" className="mt-2 px-2 py-1 text-xs" disabled={forget.pending} onClick={() => forget.run({ guideProfileId })}>{t('GuideMemory.clearAll')}</Button>
        </>
      )}
      <Errors errors={forget.errors} />
    </section>
  );
}
