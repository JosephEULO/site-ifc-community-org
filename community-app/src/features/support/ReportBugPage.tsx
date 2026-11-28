import { useState } from 'react';
import { Link } from 'react-router';
import { fileBugReport, type BugInput } from '@/core/operations';
import { isModuleOn, modulesReady } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { Trans, useT } from '@/core/i18n';
import { Button, ButtonLink, Card, EmptyState, Icon, Notice, PageHeader, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { ModuleGate } from '@/features/misc/ModuleGate';
import { deviceLine, stepsWithExpected, useLastPage } from './reportBug';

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
      <ReportBugForm />
    </div>
  );
}

function ReportBugForm() {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const lastPath = useLastPage((s) => s.path);
  const [what, setWhat] = useState('');
  const [expected, setExpected] = useState('');
  const [sent, setSent] = useState(false);
  // Opened straight from an address: the page isn't known, so nothing is sent as where it was seen (code check L1).
  const where = lastPath ? `${window.location.host}${lastPath}`.slice(0, 300) : '';
  const device = deviceLine(navigator.userAgent, window.screen?.width ?? 0, window.screen?.height ?? 0, __BUILD_INFO__);
  const file = useAdminMutation((input: BugInput) => fileBugReport(viewer, input), () => { setWhat(''); setExpected(''); setSent(true); });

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
        file.run({ whatHappened: what.trim(), whereSeen: where, device, steps: stepsWithExpected(expected) });
      }}>
        <label className={labelClass}>{t('ReportBug.what')}
          <textarea className={inputClass} rows={4} maxLength={2000} value={what} onChange={(e) => { file.clearErrors(); setWhat(e.target.value); }} required />
        </label>
        <label className={labelClass}>{t('ReportBug.expected')}
          <textarea className={inputClass} rows={3} maxLength={1900} value={expected} onChange={(e) => setExpected(e.target.value)} />
        </label>
        <section aria-label={t('ReportBug.addedHeading')} className="flex flex-col gap-2 border border-line bg-surface-2 p-4 text-sm">
          <p className="label-caps text-muted">{t('ReportBug.addedHeading')}</p>
          <dl className="grid gap-1 sm:grid-cols-[7rem_1fr]">
            <dt className="text-muted">{t('ReportBug.page')}</dt><dd className="break-words">{lastPath ? where : t('ReportBug.pageUnknown')}</dd>
            <dt className="text-muted">{t('ReportBug.device')}</dt><dd className="break-words">{device}</dd>
          </dl>
        </section>
        <p className="text-xs text-muted">{t('ReportBug.privacy')}</p>
        <Errors errors={file.errors} />
        <Button type="submit" className="self-start" disabled={file.pending || !what.trim()}>{t('ReportBug.send')}</Button>
      </form>
    </Card>
  );
}
