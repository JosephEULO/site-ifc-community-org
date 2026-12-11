import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { fiscalApplicationProblems, getFiscalSettings, submitFiscalApplication, type NewFiscalApplication } from '@/core/fiscal';
import { Button, ButtonLink, Card, EmptyState, ErrorList, fieldLabelClass, inputClass, PageHeader, Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';
import { FiscalGate } from './FiscalParts';
import { useFiscal } from './useFiscal';

/** The application form (Joey, 2026-11-16). Staff review every application. */
export function FiscalApplyPage() {
  const { t } = useT('fiscal');
  const { viewer, key, access, loading, refresh } = useFiscal();
  const navigate = useNavigate();
  const settings = useQuery({ queryKey: ['fiscal', 'settings', ...key], queryFn: () => getFiscalSettings(viewer), enabled: Boolean(access?.visible) });
  const [form, setForm] = useState<NewFiscalApplication>({ projectTitle: '', logline: '', description: '', budgetUsd: 0, timeline: '', copyrightConfirmed: false, charitableUseConfirmed: false, feeTermsAccepted: false });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const setField = <K extends keyof NewFiscalApplication>(k: K, v: NewFiscalApplication[K]) => setForm((f) => ({ ...f, [k]: v }));
  if (loading) return <Skeleton className="h-96" />;
  if (access?.visible && !viewer.member) return <EmptyState page title={t('FiscalApplyPage.signInTitle')} action={<ButtonLink to="/sign-in">{t('FiscalApplyPage.signIn')}</ButtonLink>}>{t('FiscalApplyPage.signInBody')}</EmptyState>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problems = fiscalApplicationProblems(form);
    if (problems.length) { setErrors(problems); return; }
    setBusy(true);
    const r = await submitFiscalApplication(viewer, form);
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return; }
    void refresh();
    navigate('/fiscal-sponsorship', { state: { applied: true } });
  };
  const box = `${inputClass} mt-1 normal-case tracking-normal`;
  return (
    <FiscalGate access={access}>
      <PageHeader eyebrow={t('FiscalPage.title')} title={t('FiscalPage.apply')}>{t('FiscalApplyPage.intro')}</PageHeader>
      <form onSubmit={(e) => void submit(e)} noValidate className="flex max-w-2xl flex-col gap-5">
        <label className={fieldLabelClass}>{t('FiscalApplyPage.projectTitle')}<input value={form.projectTitle} onChange={(e) => setField('projectTitle', e.target.value)} maxLength={120} required className={box} /></label>
        <label className={fieldLabelClass}>{t('FiscalApplyPage.logline')}<textarea value={form.logline} onChange={(e) => setField('logline', e.target.value)} rows={2} maxLength={300} required className={box} /></label>
        <label className={fieldLabelClass}>{t('FiscalApplyPage.about')}<textarea value={form.description} onChange={(e) => setField('description', e.target.value)} rows={5} maxLength={4000} className={box} placeholder={t('FiscalApplyPage.aboutPlaceholder')} /></label>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className={fieldLabelClass}>{t('FiscalApplyPage.budget')}<input type="number" inputMode="numeric" min={1} step={1} value={form.budgetUsd || ''} onChange={(e) => setField('budgetUsd', Math.round(Number(e.target.value) || 0))} required className={box} /></label>
          <label className={fieldLabelClass}>{t('FiscalApplyPage.timeline')}<input value={form.timeline} onChange={(e) => setField('timeline', e.target.value)} maxLength={500} className={box} placeholder={t('FiscalApplyPage.timelinePlaceholder')} /></label>
        </div>
        {settings.data && (
          <Card className="flex flex-col gap-2 p-4">
            <h2 className="font-display text-lg">{t('FeeTerms.heading')}</h2>
            <p className="whitespace-pre-wrap text-sm text-text/85">{settings.data.feeTerms}</p>
          </Card>
        )}
        <fieldset className="flex flex-col gap-3 text-sm">
          <legend className={fieldLabelClass}>{t('FiscalApplyPage.confirm')}</legend>
          <label className="flex items-start gap-2"><input type="checkbox" checked={form.copyrightConfirmed} onChange={(e) => setField('copyrightConfirmed', e.target.checked)} className="mt-1" />{t('FiscalApplyPage.copyright')}</label>
          <label className="flex items-start gap-2"><input type="checkbox" checked={form.charitableUseConfirmed} onChange={(e) => setField('charitableUseConfirmed', e.target.checked)} className="mt-1" />{t('FiscalApplyPage.charitable')}</label>
          <label className="flex items-start gap-2"><input type="checkbox" checked={form.feeTermsAccepted} onChange={(e) => setField('feeTermsAccepted', e.target.checked)} className="mt-1" />{t('FiscalApplyPage.feeTerms')}</label>
        </fieldset>
        <ErrorList errors={errors} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy}>{t('FiscalApplyPage.send')}</Button>
          <ButtonLink to="/fiscal-sponsorship" variant="secondary">{t('common:cancel')}</ButtonLink>
        </div>
      </form>
    </FiscalGate>
  );
}
