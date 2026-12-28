import { useState } from 'react';
import { Link } from 'react-router';
import { BUG_CATEGORIES, BUG_SEVERITIES, fileBugV2, type BugCategory, type BugSeverity, type BugV2Input } from '@/core/feedback';
import { useViewer } from '@/core/auth/useViewer';
import { Trans, useT } from '@/core/i18n';
import { Button, ButtonLink, Card, Notice } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { deviceLine, stepsWithExpected, useLastPage } from '@/features/support/reportBug';
import { AttachmentPicker, uploadAll } from './AttachmentPicker';

/**
 * The upgraded Report a Bug form (switch bug_report_v2, owner, Dec 2026): what kind of problem it is, how much it gets
 * in the way, what happened, what was expected, and up to five screenshots and files. The page, device and site
 * version are added as before. It lands with the team's other bug reports.
 */
export function BugReportV2Form() {
  const { t } = useT('feedback');
  const { viewer } = useViewer();
  const lastPath = useLastPage((s) => s.path);
  const [category, setCategory] = useState<BugCategory | ''>('');
  const [severity, setSeverity] = useState<BugSeverity | ''>('');
  const [what, setWhat] = useState('');
  const [expected, setExpected] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sent, setSent] = useState(false);
  const where = lastPath ? `${window.location.host}${lastPath}`.slice(0, 300) : '';
  const device = deviceLine(navigator.userAgent, window.screen?.width ?? 0, window.screen?.height ?? 0, __BUILD_INFO__);
  const file = useAdminMutation((input: BugV2Input) => fileBugV2(viewer, input), () => {
    setCategory(''); setSeverity(''); setWhat(''); setExpected(''); setFiles([]); setSent(true);
  });
  const send = async () => {
    if (!category || !severity) return;
    setFileErrors([]);
    setUploading(true);
    const up = await uploadAll(viewer, files, (name, error) => t('Attach.failed', { name, error })).finally(() => setUploading(false));
    if (!up.ok) return setFileErrors([up.error]);
    file.run({ category, severity, whatHappened: what.trim(), whereSeen: where, device, steps: stepsWithExpected(expected), attachments: up.value });
  };

  if (sent) {
    return (
      <Card className="flex flex-col gap-4 p-5">
        <Notice tone="success">{t('Bug.thanks')}</Notice>
        <p className="text-sm text-muted"><Trans t={t} i18nKey="Bug.follow" components={{ a: <Link to="/help" className="text-tungsten underline-offset-4 hover:underline" /> }} /></p>
        <div className="flex flex-wrap gap-2">
          {lastPath && !lastPath.includes('…') && <ButtonLink to={lastPath}>{t('Bug.back')}</ButtonLink>}
          <Button type="button" variant="secondary" onClick={() => setSent(false)}>{t('Bug.another')}</Button>
        </div>
      </Card>
    );
  }

  const busy = uploading || file.pending;
  return (
    <Card className="p-5">
      <form aria-label={t('Bug.formLabel')} className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <label className={labelClass}>{t('Bug.category')}
          <select className={inputClass} value={category} required onChange={(e) => { file.clearErrors(); setCategory(e.target.value as BugCategory); }}>
            <option value="" disabled>{t('Bug.choose')}</option>
            {BUG_CATEGORIES.map((c) => <option key={c} value={c}>{t(`Bug.categories.${c}`)}</option>)}
          </select>
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className={labelClass}>{t('Bug.severity')}</legend>
          <div className="flex flex-wrap gap-2">
            {BUG_SEVERITIES.map((s) => (
              <label key={s} className="inline-flex min-h-11 cursor-pointer items-center gap-2 border border-line px-3 py-2 text-sm has-[:checked]:border-tungsten has-[:checked]:bg-tungsten-soft">
                <input type="radio" name="severity" value={s} checked={severity === s} required onChange={() => setSeverity(s)} />
                {t(`Bug.severities.${s}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={labelClass}>{t('Bug.what')}
          <textarea className={inputClass} rows={4} maxLength={2000} value={what} required onChange={(e) => { file.clearErrors(); setWhat(e.target.value); }} />
        </label>
        <label className={labelClass}>{t('Bug.expected')}
          <textarea className={inputClass} rows={3} maxLength={1900} value={expected} onChange={(e) => setExpected(e.target.value)} />
        </label>
        <AttachmentPicker files={files} onChange={(f) => { setFileErrors([]); setFiles(f); }} onErrors={setFileErrors} disabled={busy} />
        <section aria-label={t('Bug.addedHeading')} className="flex flex-col gap-2 border border-line bg-surface-2 p-4 text-sm">
          <p className="label-caps text-muted">{t('Bug.addedHeading')}</p>
          <dl className="grid gap-1 sm:grid-cols-[7rem_1fr]">
            <dt className="text-muted">{t('Bug.page')}</dt><dd className="break-words">{lastPath ? where : t('Bug.pageUnknown')}</dd>
            <dt className="text-muted">{t('Bug.device')}</dt><dd className="break-words">{device}</dd>
          </dl>
        </section>
        <p className="text-xs text-muted">{t('Bug.privacy')}</p>
        <Errors errors={[...fileErrors, ...file.errors]} />
        <Button type="submit" className="self-start" disabled={busy || !what.trim() || !category || !severity}>{uploading ? t('Attach.uploading') : t('Bug.send')}</Button>
      </form>
    </Card>
  );
}
