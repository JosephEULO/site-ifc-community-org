/**
 * Chapter vs chapter on a challenge's page (switch chapter_challenges_vs, off to start): the leaderboard by chapter (chapter
 * names and counts; an entrant's name only when they chose to show it), the entrant's choice on the entry form, and the
 * Super Admin's switch that makes a challenge inter-chapter.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import type { Challenge } from '@/core/challenges';
import { getChapterBoard, setInterChapter } from '@/core/chapters';
import { fmtList, fmtNumber, useT } from '@/core/i18n';
import { isSuperAdmin } from '@/core/permissions';
import { Button, ErrorList } from '@/design-system';

export const versusOn = (c: Pick<Challenge, 'interChapter'>) => isModuleOn('chapter_challenges_vs') && Boolean(c.interChapter);

export function ChapterBoard({ challenge: c }: { challenge: Challenge }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const on = versusOn(c);
  const { data = [] } = useQuery({ queryKey: ['challenges', 'chapter-board', c.id, viewer.member?.id ?? null], queryFn: () => getChapterBoard(viewer, c.id), enabled: on });
  if (!on) return null;
  return (
    <section aria-labelledby="ch-chapter-board" className="flex flex-col gap-3">
      <h2 id="ch-chapter-board" className="font-display text-2xl">{t('Versus.boardTitle')}</h2>
      {data.length === 0 ? <p className="text-sm text-muted">{t('Versus.boardEmpty')}</p> : (
        <ol className="flex flex-col divide-y divide-line border border-line" aria-label={t('Versus.boardTitle')}>
          {data.map((r, i) => (
            <li key={r.chapterId} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <span className="w-6 text-muted">{fmtNumber(i + 1)}</span>
              <span className="min-w-0 flex-1 break-words font-medium">{r.chapterName}</span>
              <span>{t('Versus.entries', { count: r.entries, n: fmtNumber(r.entries) })}</span>
              {r.shownNames.length > 0 && <span className="basis-full break-words pl-9 text-xs text-muted">{fmtList(r.shownNames)}</span>}
            </li>
          ))}
        </ol>
      )}
      <p className="text-xs text-muted">{t('Versus.boardNote')}</p>
    </section>
  );
}

/** On the entry form: whether the entrant's name shows on the leaderboard. Undefined until they touch it (keeps their choice). */
export function ShowOnBoardBox({ challenge: c, value, onChange }: { challenge: Challenge; value: boolean | undefined; onChange: (v: boolean) => void }) {
  const { t } = useT('chapters');
  if (!versusOn(c)) return null;
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" checked={value ?? false} onChange={(e) => onChange(e.target.checked)} className="mt-1" />
      <span>{t('Versus.showName')}</span>
    </label>
  );
}

/** The Super Admin's switch on a challenge (staff bar), while the module is on. */
export function InterChapterToggle({ challenge: c, onChanged }: { challenge: Challenge; onChanged: () => void }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [errors, setErrors] = useState<string[]>([]);
  if (!isModuleOn('chapter_challenges_vs') || !isSuperAdmin(viewer)) return null;
  return (
    <>
      <Button type="button" variant="ghost" className="px-3 py-1.5" aria-pressed={Boolean(c.interChapter)} onClick={async () => {
        const r = await setInterChapter(viewer, c.id, !c.interChapter);
        setErrors(r.ok ? [] : r.errors);
        void qc.invalidateQueries({ queryKey: ['challenges'] });
        onChanged();
      }}>{c.interChapter ? t('Versus.turnOff') : t('Versus.turnOn')}</Button>
      {errors.length > 0 && <ErrorList errors={errors} />}
    </>
  );
}
