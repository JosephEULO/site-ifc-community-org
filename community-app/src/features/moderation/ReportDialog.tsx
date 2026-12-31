import { useId, useState } from 'react';
import { reportContent } from '@/core/api';
import { reportProject } from '@/core/projectsDir';
import { useViewer } from '@/core/auth/useViewer';
import { t as tr, useT } from '@/core/i18n';
import type { WriteResult } from '@/core/profile/schema';
import { MAX_REPORT_NOTE, REPORT_REASONS, reportProblems, type ReportReason } from '@/core/moderation/reports';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass } from '@/features/admin/AdminDialog';

/** The checks' messages (core/moderation/reports) in the member's language; anything else is shown as it came. */
function translateProblem(p: string): string {
  if (p === 'Pick a reason.') return tr('moderation:ReportDialog.pickReason');
  if (p.startsWith('Keep the note under')) return tr('moderation:ReportDialog.tooLong', { max: MAX_REPORT_NOTE });
  if (p.startsWith('Say what’s wrong')) return tr('moderation:ReportDialog.sayWhat');
  return p;
}

/**
 * Report a post, comment or project to the moderators (milestone 3; projects since Nov 16). One reason from a fixed
 * list and an optional note (needed for "Something else"). The reporter isn't named in the moderation queue. A reported
 * project is hidden from everyone but its owner and moderators until a moderator looks at it. Something else that can be
 * reported (a profile photo, PHOTOS-001) brings its own words and its own way to send, as `custom`.
 */
export interface CustomReport { title: string; description: string; thanks: string; send: (reason: ReportReason, note: string) => Promise<WriteResult<unknown>> }
export function ReportDialog({ postId, commentId, projectId, custom, authorName, onClose, onDone }: { postId?: string; commentId?: string; projectId?: string; custom?: CustomReport; authorName: string; onClose: () => void; onDone?: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('moderation');
  const what = projectId ? 'project' : commentId ? 'comment' : 'post';
  const noteId = useId();
  const hintId = useId();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <AdminDialog title={t('ReportDialog.thanks')} description={custom?.thanks ?? t(`ReportDialog.thanksHelp.${what}`)} onClose={onClose}>
        <div className="mt-6 flex justify-end"><Button type="button" onClick={onDone ?? onClose}>{t('common:done')}</Button></div>
      </AdminDialog>
    );
  }

  return (
    <AdminDialog title={custom?.title ?? t(`ReportDialog.title.${what}`)} description={custom?.description ?? t(`ReportDialog.description.${what}`, { name: authorName })} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        const problems = reportProblems(reason, note).map(translateProblem);
        if (problems.length) return setErrors(problems);
        setSending(true);
        const result = custom ? await custom.send(reason!, note) : projectId ? await reportProject(viewer, projectId, reason!, note) : await reportContent(viewer, { postId: postId!, commentId, reason: reason!, note });
        setSending(false);
        if (!result.ok) return setErrors(result.errors);
        setSent(true);
      }}>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('ReportDialog.reason')}</legend>
          {REPORT_REASONS.map((r) => (
            <label key={r.id} className="flex cursor-pointer items-start gap-3 border border-line px-3 py-2.5 text-sm has-[:checked]:border-tungsten has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-tungsten">
              <input type="radio" name="report-reason" value={r.id} checked={reason === r.id} onChange={() => { setReason(r.id); setErrors([]); }} className="mt-1 accent-[var(--color-tungsten)]" />
              <span><span className="block font-medium text-text">{t(`Reasons.${r.id}.label`)}</span><span className="block text-xs text-muted">{t(`Reasons.${r.id}.hint`)}</span></span>
            </label>
          ))}
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={noteId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{reason === 'other' ? t('ReportDialog.noteRequired') : t('ReportDialog.noteOptional')}</label>
          <textarea id={noteId} aria-describedby={hintId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAX_REPORT_NOTE} rows={3} className={inputClass} />
          <p id={hintId} className="text-xs text-muted">{t('ReportDialog.characters', { n: note.trim().length, max: MAX_REPORT_NOTE })}</p>
        </div>
        <Errors errors={errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit" disabled={sending}>{sending ? t('ReportDialog.sending') : t('ReportDialog.send')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
