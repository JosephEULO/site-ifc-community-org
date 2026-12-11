/**
 * Posting or editing a job (Job Board module, 2026-11-16): the job, what it pays and how, how many people it hires,
 * the experience it wants and its union status. Every job says what it pays; unpaid wording is refused. Up to five
 * images while Images on jobs is on (the first shows on the card). Used in every layout.
 */
import { useState } from 'react';
import {
  EXPERIENCE_LABELS, JOB_DEPARTMENTS, PAY_TYPE_LABELS, saveJob, UNION_LABELS,
  type Experience, type Job, type NewJob, type PayType, type UnionStatus,
} from '@/core/collab';
import { useViewer } from '@/core/auth/useViewer';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';
import { useCollabLabels } from './labels';
import { JobImagesField, jobImagesOn } from './JobImages';

function initial(job: Job | undefined): NewJob {
  if (job) {
    return {
      title: job.title, kind: job.kind, department: job.department, rate: job.rate, dates: job.dates, location: job.location, remote: job.remote,
      description: job.description, applyBy: job.applyBy, status: job.status, positions: job.positions ?? 1, experience: job.experience ?? null,
      payType: job.payType ?? null, unionStatus: job.unionStatus ?? null,
    };
  }
  return { title: '', kind: 'gig', department: 'Camera', rate: '', dates: '', location: '', remote: false, description: '', applyBy: null, positions: 1, experience: 'any', payType: 'day', unionStatus: null };
}

export function JobForm({ job, onClose }: { job?: Job; onClose: () => void }) {
  const { viewer } = useViewer();
  const L = useCollabLabels();
  const { t } = L;
  const [input, setInput] = useState<NewJob>(() => initial(job));
  const set = <K extends keyof NewJob>(k: K, v: NewJob[K]) => setInput((i) => ({ ...i, [k]: v }));
  const [people, setPeople] = useState(String(job?.positions ?? 1));
  // Images on jobs: the full ordered list goes with the save only when it changed, so an edit that leaves them alone keeps them.
  const imagesOn = jobImagesOn();
  const startImages = job?.images ?? [];
  const [images, setImages] = useState<{ paths: string[]; busy: boolean }>({ paths: startImages, busy: false });
  const imagesChanged = imagesOn && (images.paths.length !== startImages.length || images.paths.some((p, i) => p !== startImages[i]));
  const save = useAdminMutation(() => saveJob(viewer, job?.id ?? null, imagesChanged ? { ...input, images: images.paths } : input), onClose);
  const busy = imagesOn && images.busy;
  // A job saved under a department from before this list keeps it.
  const departments = input.department && !(JOB_DEPARTMENTS as readonly string[]).includes(input.department) ? [input.department, ...JOB_DEPARTMENTS] : JOB_DEPARTMENTS;
  return (
    <AdminDialog title={job ? t('JobForm.editTitle') : t('JobForm.postTitle')} description={t('JobForm.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (!busy) save.run(undefined); }}>
        <label className={labelClass}>{t('JobForm.title')}<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} placeholder={t('JobForm.titlePlaceholder')} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>{t('JobForm.kind')}<select value={input.kind} onChange={(e) => set('kind', e.target.value as Job['kind'])} className={inputClass}><option value="gig">{t('JobKind.gig')}</option><option value="crew_call">{t('JobKind.crew_call')}</option></select></label>
          <label className={labelClass}>{t('JobForm.department')}<select value={input.department} onChange={(e) => set('department', e.target.value)} className={inputClass}>{departments.map((d) => <option key={d} value={d}>{L.department(d)}</option>)}</select></label>
          <label className={labelClass}>{t('JobForm.rate')}<input value={input.rate} maxLength={120} onChange={(e) => set('rate', e.target.value)} className={inputClass} placeholder={t('JobForm.ratePlaceholder')} /></label>
          <label className={labelClass}>{t('JobForm.howItPays')}
            <select value={input.payType ?? ''} onChange={(e) => set('payType', (e.target.value || null) as PayType | null)} className={inputClass}>
              <option value="">{t('JobForm.notSet')}</option>
              {(Object.keys(PAY_TYPE_LABELS) as PayType[]).map((v) => <option key={v} value={v}>{L.payType(v)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('JobForm.people')}<input type="number" min={1} max={50} value={people} onChange={(e) => { setPeople(e.target.value); const n = Number.parseInt(e.target.value, 10); set('positions', Number.isNaN(n) ? 1 : n); }} className={inputClass} /></label>
          <label className={labelClass}>{t('JobForm.experience')}
            <select value={input.experience ?? ''} onChange={(e) => set('experience', (e.target.value || null) as Experience | null)} className={inputClass}>
              <option value="">{t('JobForm.notSet')}</option>
              {(Object.keys(EXPERIENCE_LABELS) as Experience[]).map((v) => <option key={v} value={v}>{L.experience(v)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('JobForm.union')}
            <select value={input.unionStatus ?? ''} onChange={(e) => set('unionStatus', (e.target.value || null) as UnionStatus | null)} className={inputClass}>
              <option value="">{t('JobForm.notSet')}</option>
              {(Object.keys(UNION_LABELS) as UnionStatus[]).map((v) => <option key={v} value={v}>{L.union(v)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('JobForm.dates')}<input value={input.dates} maxLength={120} onChange={(e) => set('dates', e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>{t('JobForm.location')}<input value={input.location} maxLength={100} onChange={(e) => set('location', e.target.value)} className={inputClass} placeholder={t('JobForm.locationPlaceholder')} /></label>
          <label className={labelClass}>{t('JobForm.applyBy')}<input type="date" value={input.applyBy ?? ''} onChange={(e) => set('applyBy', e.target.value || null)} className={inputClass} /></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={input.remote} onChange={(e) => set('remote', e.target.checked)} />{t('JobForm.remote')}</label>
        <label className={labelClass}>{t('JobForm.about')}<textarea value={input.description} rows={4} maxLength={4000} onChange={(e) => set('description', e.target.value)} className={inputClass} /></label>
        {imagesOn && <JobImagesField initial={startImages} title={input.title} onChange={(paths, uploading) => setImages({ paths, busy: uploading })} />}
        {job && (
          <label className={labelClass}>{t('JobForm.status')}<select value={input.status ?? job.status} onChange={(e) => set('status', e.target.value as Job['status'])} className={inputClass}><option value="open">{t('JobForm.open')}</option><option value="filled">{t('JobPage.filled')}</option><option value="closed">{t('JobPage.closed')}</option></select></label>
        )}
        <Errors errors={save.errors} />
        {busy && <p className="text-sm text-muted">{t('JobImages.wait')}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.pending || busy}>{job ? t('common:save') : t('JobForm.postJob')}</Button></div>
      </form>
    </AdminDialog>
  );
}
