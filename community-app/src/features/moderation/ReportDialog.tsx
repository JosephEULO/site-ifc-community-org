import { useId, useState } from 'react';
import { reportContent } from '@/core/api';
import { reportProject } from '@/core/projectsDir';
import { useViewer } from '@/core/auth/useViewer';
import { MAX_REPORT_NOTE, REPORT_REASONS, reportProblems, type ReportReason } from '@/core/moderation/reports';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass } from '@/features/admin/AdminDialog';

/**
 * Report a post, comment or project to the moderators (milestone 3; projects since Nov 16). One reason from a fixed
 * list and an optional note (needed for "Something else"). The reporter isn't named in the moderation queue. A reported
 * project is hidden from everyone but its owner and moderators until a moderator looks at it.
 */
export function ReportDialog({ postId, commentId, projectId, authorName, onClose, onDone }: { postId?: string; commentId?: string; projectId?: string; authorName: string; onClose: () => void; onDone?: () => void }) {
  const { viewer } = useViewer();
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
      <AdminDialog title="Thanks for telling us" description={projectId
        ? 'A moderator will look at this project. Until then, only its owner and moderators can see it. You’ll get a notification when they have.'
        : `A moderator will look at this ${what}. You’ll get a notification when they have.`} onClose={onClose}>
        <div className="mt-6 flex justify-end"><Button type="button" onClick={onDone ?? onClose}>Done</Button></div>
      </AdminDialog>
    );
  }

  return (
    <AdminDialog title={`Report this ${what}`} description={`What’s wrong with ${authorName}’s ${what}? Moderators see your reason and note, not your name.`} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        const problems = reportProblems(reason, note);
        if (problems.length) return setErrors(problems);
        setSending(true);
        const result = projectId ? await reportProject(viewer, projectId, reason!, note) : await reportContent(viewer, { postId: postId!, commentId, reason: reason!, note });
        setSending(false);
        if (!result.ok) return setErrors(result.errors);
        setSent(true);
      }}>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Reason</legend>
          {REPORT_REASONS.map((r) => (
            <label key={r.id} className="flex cursor-pointer items-start gap-3 border border-line px-3 py-2.5 text-sm has-[:checked]:border-tungsten has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-tungsten">
              <input type="radio" name="report-reason" value={r.id} checked={reason === r.id} onChange={() => { setReason(r.id); setErrors([]); }} className="mt-1 accent-[var(--color-tungsten)]" />
              <span><span className="block font-medium text-text">{r.label}</span><span className="block text-xs text-muted">{r.hint}</span></span>
            </label>
          ))}
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={noteId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Anything moderators should know{reason === 'other' ? '' : ' (optional)'}</label>
          <textarea id={noteId} aria-describedby={hintId} value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAX_REPORT_NOTE} rows={3} className={inputClass} />
          <p id={hintId} className="text-xs text-muted">{note.trim().length}/{MAX_REPORT_NOTE} characters</p>
        </div>
        <Errors errors={errors} />
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={sending}>{sending ? 'Sending…' : 'Send report'}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
