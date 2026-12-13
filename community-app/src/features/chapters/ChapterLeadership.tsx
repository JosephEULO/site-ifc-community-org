/**
 * Chapter leadership on a chapter's page (switch chapter_roles; owner, Dec 13, 2026): each role with who holds it and
 * until when, the open places, the leadership call while a threshold is reached and nobody holds the role (switch
 * chapter_leadership_calls), an application form with the Chapter Leadership Agreement, and a one-click step down.
 * Only the Super Admin approves (Admin > Chapters); nobody gets a role automatically.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getMembersByIds, isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import {
  DEFAULT_ROLE_TITLES, applyForChapterRole, getChapterLeadership, stepDownFromChapterRole,
  type ChapterDetail, type LeadershipRole, type LeadershipRoleState,
} from '@/core/chapters';
import { fmtDate, useT } from '@/core/i18n';
import { Button, Card, ErrorList } from '@/design-system';
import { AdminDialog, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useChaptersKey } from './useChaptersKey';

/** A title left as it started shows in the reader's language; a renamed one shows as the Super Admin wrote it. */
export function useRoleTitle() {
  const { t } = useT('chapters');
  return (role: LeadershipRole, title: string) => (title === DEFAULT_ROLE_TITLES[role] ? t(`Leadership.titles.${role}`) : title);
}

function ApplyDialog({ chapter, role, onClose, onSent }: { chapter: ChapterDetail; role: LeadershipRoleState; onClose: () => void; onSent: () => void }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const title = useRoleTitle()(role.role, role.title);
  const [why, setWhy] = useState('');
  const [availability, setAvailability] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <AdminDialog title={t('Leadership.applyTitle', { title })} description={t('Leadership.applyIntro', { months: 6 })} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await applyForChapterRole(viewer, chapter.id, { role: role.role, why, availability, agreed });
        setBusy(false);
        if (!r.ok) return setErrors(r.errors);
        onSent();
        onClose();
      }}>
        <label className={labelClass}>{t('Leadership.why')}
          <textarea className={`${inputClass} min-h-24`} value={why} maxLength={600} onChange={(e) => setWhy(e.target.value)} />
          <span className="normal-case tracking-normal text-xs font-normal text-muted">{t('Leadership.whyHint')}</span>
        </label>
        <label className={labelClass}>{t('Leadership.availability')}
          <input className={inputClass} value={availability} maxLength={200} onChange={(e) => setAvailability(e.target.value)} />
          <span className="normal-case tracking-normal text-xs font-normal text-muted">{t('Leadership.availabilityHint')}</span>
        </label>
        <section aria-labelledby="lead-agreement-h" className="flex flex-col gap-2 border border-line p-3 text-sm">
          <h3 id="lead-agreement-h" className="font-medium">{t('Leadership.agreementTitle')}</h3>
          <ul className="list-disc pl-5">
            <li>{t('Leadership.agreement1')}</li>
            <li>{t('Leadership.agreement2')}</li>
            <li>{t('Leadership.agreement3')}</li>
          </ul>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1 size-4 accent-tungsten" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>{t('Leadership.agree')}</span>
          </label>
        </section>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit" disabled={busy}>{t('Leadership.send')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

export function ChapterLeadershipPanel({ chapter }: { chapter: ChapterDetail }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const qc = useQueryClient();
  const titleOf = useRoleTitle();
  const on = isModuleOn('chapter_roles');
  const { data } = useQuery({ queryKey: ['chapters', 'leadership', chapter.id, ...key], queryFn: () => getChapterLeadership(viewer, chapter.id), enabled: on });
  const ids = [...new Set((data?.roles ?? []).flatMap((r) => r.holders.map((h) => h.profileId)))];
  const { data: people } = useQuery({ queryKey: ['chapters', 'leaders', ...ids], queryFn: () => getMembersByIds(ids), enabled: ids.length > 0 });
  const [applying, setApplying] = useState<LeadershipRoleState | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  if (!on || !data) return null;
  const me = viewer.member?.id;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['chapters'] });
  const nameOf = (id: string) => people?.find((m) => m.id === id)?.displayName ?? '';
  const calls = data.roles.filter((r) => r.call);
  return (
    <Card as="section" aria-labelledby="chapter-leadership" className="flex flex-col gap-4 p-5">
      <h2 id="chapter-leadership" className="font-display text-2xl">{t('Leadership.panelTitle')}</h2>
      {calls.map((r) => (
        <div key={r.role} role="note" className="flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <div className="min-w-0 flex-1">
            <p className="label-caps text-tungsten">{t('Leadership.callLabel', { chapter: chapter.name })}</p>
            <p className="break-words">{r.role === 'chapter' ? t('Leadership.callProducer', { title: titleOf(r.role, r.title) }) : t('Leadership.callOther', { title: titleOf(r.role, r.title) })}</p>
          </div>
          {data.canApply && !data.pending.some((p) => p.role === r.role) && (
            <Button type="button" className="px-3 py-1.5 text-xs" onClick={() => setApplying(r)}>{t('Leadership.stepIn')}</Button>
          )}
        </div>
      ))}
      <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('Leadership.panelTitle')}>
        {data.roles.map((r) => {
          const title = titleOf(r.role, r.title);
          const mine = Boolean(me && r.holders.some((h) => h.profileId === me));
          const waiting = data.pending.some((p) => p.role === r.role);
          return (
            <li key={r.role} className="flex min-w-0 flex-col gap-1 border border-line p-3">
              <h3 className="font-medium break-words">{title}</h3>
              {r.holders.length === 0 ? <p className="text-sm text-muted">{t('Leadership.open')}</p> : (
                <ul className="text-sm">
                  {r.holders.map((h) => (
                    <li key={h.profileId} className="break-words">{nameOf(h.profileId)}{h.endsAt && <span className="text-muted"> · {t('Leadership.until', { date: fmtDate(h.endsAt, { month: 'short', day: 'numeric', year: 'numeric' }) })}</span>}</li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted">{t('Leadership.places', { taken: r.holders.length, max: r.max })}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                {mine && (
                  <Button type="button" variant="ghost" className="px-3 py-1 text-xs" aria-label={t('Leadership.stepDownLabel', { title })}
                    onClick={async () => { setErrors([]); const x = await stepDownFromChapterRole(viewer, chapter.id, r.role); if (!x.ok) setErrors(x.errors); refresh(); }}>
                    {t('Leadership.stepDown')}
                  </Button>
                )}
                {!mine && waiting && <p className="text-xs text-muted">{t('Leadership.pending')}</p>}
                {!mine && !waiting && data.canApply && r.holders.length < r.max && (
                  <Button type="button" variant="secondary" className="px-3 py-1 text-xs" aria-label={t('Leadership.applyLabel', { title })} onClick={() => setApplying(r)}>
                    {t('Leadership.apply')}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {sent && <p role="status" className="text-sm">{t('Leadership.sent')}</p>}
      {errors.length > 0 && <ErrorList errors={errors} />}
      {applying && <ApplyDialog chapter={chapter} role={applying} onClose={() => setApplying(null)} onSent={() => { setSent(true); refresh(); }} />}
    </Card>
  );
}
