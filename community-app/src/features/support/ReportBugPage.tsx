import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { fileBugReport, type BugInput } from '@/core/operations';
import { isModuleOn, modulesReady, uploadAdapterFor } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { Trans, useT } from '@/core/i18n';
import { Button, ButtonLink, Card, EmptyState, Icon, Notice, PageHeader, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { ModuleGate } from '@/features/misc/ModuleGate';
import { deviceLine, stepsWithExpected, useLastPage } from './reportBug';
import { bugReportV2On } from '@/core/feedback';
import { BugReportV2Form } from '@/features/feedback/BugReportV2Form';
import { feedbackCardOn } from '@/core/feedback/card';
import { OpenFeedbackCardButton, useOpenCardOnArrival } from '@/features/feedback/FeedbackCard';

/**
 * Report a Bug (Joey, 2026-11-28): opened from the menu. Signed-in members say what went wrong and, if they like, what
 * they expected; the page they came from, their browser and device and the site version are added for them. It files
 * the same bug report as the Help page, so it lands in the Support inbox and Admin, Support, under Bug reports.
 * Switch report_bug starts off; the Super Admin sees it while it's off, to try it.
 */
export function ReportBugPage() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const superAdmin = isSuperAdmin(viewer);
  if (!modulesReady()) return <Skeleton className="h-80" />;
  const on = isModuleOn('report_bug');
  if (!on && !superAdmin) return <ModuleGate id="report_bug">{null}</ModuleGate>;
  if (!viewer.member) {
    return <EmptyState page title={t('ReportBug.signInTitle')} action={<ButtonLink to="/sign-in" variant="secondary">{t('HelpPage.signIn')}</ButtonLink>}>{t('ReportBug.signInBody')}</EmptyState>;
  }
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      {!on && (
        <div role="note" className="flex items-center gap-2 border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <Icon name="lock" className="size-4 shrink-0 text-tungsten" /><span className="min-w-0 break-words">{t('ReportBug.offNote')}</span>
        </div>
      )}
      <PageHeader eyebrow={t('ReportBug.eyebrow')} title={t('ReportBug.title')}>{t('ReportBug.intro')}</PageHeader>
      {feedbackCardOn() ? <ReportBugCard /> : bugReportV2On() ? <BugReportV2Form /> : <ReportBugForm />}
    </div>
  );
}

/** Send Feedback card on (FEEDBACK-001): the card opens on Bug as the page loads; the button opens it again. */
function ReportBugCard() {
  const { t } = useT('feedback');
  useOpenCardOnArrival('bug', true);
  return (
    <Card className="flex flex-col gap-3 p-5">
      <p className="text-sm text-muted">{t('Card.bugIntro')}</p>
      <OpenFeedbackCardButton type="bug" variant="primary" className="self-start">{t('Card.reportBug')}</OpenFeedbackCardButton>
    </Card>
  );
}

function ReportBugForm() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const lastPath = useLastPage((s) => s.path);
  const [what, setWhat] = useState('');
  const [expected, setExpected] = useState('');
  const [sent, setSent] = useState(false);
  const shotsOn = isModuleOn('bug_screenshots');
  const [shots, setShots] = useState<File[]>([]);
  const [shotErrors, setShotErrors] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  // Opened straight from an address: the page isn't known, so nothing is sent as where it was seen (code check L1).
  const where = lastPath ? `${window.location.host}${lastPath}`.slice(0, 300) : '';
  const device = deviceLine(navigator.userAgent, window.screen?.width ?? 0, window.screen?.height ?? 0, __BUILD_INFO__);
  const file = useAdminMutation((input: BugInput) => fileBugReport(viewer, input), () => { setWhat(''); setExpected(''); setShots([]); setSent(true); });
  /** Screenshots go up first (as private post images in the member's own folder), then the report names them. */
  const send = async () => {
    setShotErrors([]);
    const paths: string[] = [];
    if (shotsOn && shots.length) {
      setUploading(true);
      try {
        const adapter = uploadAdapterFor({ purpose: 'post' });
        for (const f of shots) {
          const up = await adapter.upload(f, {});
          paths.push(up.path ?? up.url);
        }
      } catch (e) {
        setShotErrors([t('ReportBug.shotFailed', { error: e instanceof Error ? e.message : String(e) })]);
        return;
      } finally {
        setUploading(false);
      }
    }
    file.run({ whatHappened: what.trim(), whereSeen: where, device, steps: stepsWithExpected(expected), ...(paths.length ? { screenshots: paths } : {}) });
  };

  if (sent) {
    return (
      <Card className="flex flex-col gap-4 p-5">
        <Notice tone="success">{t('ReportBug.thanks')}</Notice>
        <p className="text-sm text-muted"><Trans t={t} i18nKey="ReportBug.follow" components={{ a: <Link to="/help" className="text-tungsten underline-offset-4 hover:underline" /> }} /></p>
        <div className="flex flex-wrap gap-2">
          {lastPath && !lastPath.includes('…') && <ButtonLink to={lastPath}>{t('ReportBug.back')}</ButtonLink>}
          <Button type="button" variant="secondary" onClick={() => setSent(false)}>{t('ReportBug.another')}</Button>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <form aria-label={t('ReportBug.title')} className="flex flex-col gap-4" onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}>
        <label className={labelClass}>{t('ReportBug.what')}
          <textarea className={inputClass} rows={4} maxLength={2000} value={what} onChange={(e) => { file.clearErrors(); setWhat(e.target.value); }} required />
        </label>
        <label className={labelClass}>{t('ReportBug.expected')}
          <textarea className={inputClass} rows={3} maxLength={1900} value={expected} onChange={(e) => setExpected(e.target.value)} />
        </label>
        {shotsOn && <ScreenshotPicker files={shots} onChange={(f) => { setShotErrors([]); setShots(f); }} onErrors={setShotErrors} disabled={uploading || file.pending} />}
        <section aria-label={t('ReportBug.addedHeading')} className="flex flex-col gap-2 border border-line bg-surface-2 p-4 text-sm">
          <p className="label-caps text-muted">{t('ReportBug.addedHeading')}</p>
          <dl className="grid gap-1 sm:grid-cols-[7rem_1fr]">
            <dt className="text-muted">{t('ReportBug.page')}</dt><dd className="break-words">{lastPath ? where : t('ReportBug.pageUnknown')}</dd>
            <dt className="text-muted">{t('ReportBug.device')}</dt><dd className="break-words">{device}</dd>
          </dl>
        </section>
        <p className="text-xs text-muted">{t('ReportBug.privacy')}</p>
        <Errors errors={[...shotErrors, ...file.errors]} />
        <Button type="submit" className="self-start" disabled={uploading || file.pending || !what.trim()}>{uploading ? t('ReportBug.uploading') : t('ReportBug.send')}</Button>
      </form>
    </Card>
  );
}

const SHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MAX_SHOTS = 3;
const MAX_SHOT_BYTES = 5 * 1024 * 1024;

/** Up to 3 screenshots (switch bug_screenshots), each with a preview and a remove button. Checked here; the media
 *  service and the data service check again. */
function ScreenshotPicker({ files, onChange, onErrors, disabled }: { files: File[]; onChange: (f: File[]) => void; onErrors: (e: string[]) => void; disabled: boolean }) {
  const { t } = useT('support');
  const input = useRef<HTMLInputElement>(null);
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);
  const add = (picked: FileList | null) => {
    const errors: string[] = [];
    const next = [...files];
    for (const f of Array.from(picked ?? [])) {
      if (!SHOT_TYPES.includes(f.type)) errors.push(t('ReportBug.shotType', { name: f.name }));
      else if (f.size > MAX_SHOT_BYTES) errors.push(t('ReportBug.shotSize', { name: f.name }));
      else if (next.length >= MAX_SHOTS) { errors.push(t('ReportBug.shotCount')); break; }
      else next.push(f);
    }
    onChange(next);
    onErrors(errors);
    if (input.current) input.current.value = '';
  };
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className={labelClass}>{t('ReportBug.shots')}</legend>
      <p className="text-xs text-muted">{t('ReportBug.shotsHint')}</p>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="relative">
              {previews[i] && <img src={previews[i]} alt={t('ReportBug.shotAlt', { n: i + 1 })} className="size-24 border border-line object-cover" />}
              <button type="button" aria-label={t('ReportBug.removeShot', { n: i + 1 })} onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute -right-2 -top-2 inline-flex size-6 items-center justify-center rounded-full border border-line bg-surface text-sm leading-none text-text hover:border-tungsten">×</button>
            </li>
          ))}
        </ul>
      )}
      {files.length < MAX_SHOTS && (
        <label className="inline-flex w-fit cursor-pointer items-center gap-2 border border-line px-3 py-2 text-sm hover:border-tungsten">
          <Icon name="image" className="size-4" />{t('ReportBug.addShot')}
          <input ref={input} type="file" accept={SHOT_TYPES.join(',')} multiple className="sr-only" onChange={(e) => add(e.target.files)} />
        </label>
      )}
    </fieldset>
  );
}
