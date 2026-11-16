/**
 * Posting or editing a job (Job Board module, 2026-11-16): the job, what it pays and how, how many people it hires,
 * the experience it wants and its union status. Every job says what it pays; unpaid wording is refused. Used in every
 * layout.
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
  const [input, setInput] = useState<NewJob>(() => initial(job));
  const set = <K extends keyof NewJob>(k: K, v: NewJob[K]) => setInput((i) => ({ ...i, [k]: v }));
  const [people, setPeople] = useState(String(job?.positions ?? 1));
  const save = useAdminMutation(() => saveJob(viewer, job?.id ?? null, input), onClose);
  // A job saved under a department from before this list keeps it.
  const departments = input.department && !(JOB_DEPARTMENTS as readonly string[]).includes(input.department) ? [input.department, ...JOB_DEPARTMENTS] : JOB_DEPARTMENTS;
  return (
    <AdminDialog title={job ? 'Edit job' : 'Post a job'} description="Every job lists its pay. Any member can apply; applications come to you only." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>Title<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} placeholder="Gaffer for a two-day short" /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Kind<select value={input.kind} onChange={(e) => set('kind', e.target.value as Job['kind'])} className={inputClass}><option value="gig">Paid gig</option><option value="crew_call">Crew call</option></select></label>
          <label className={labelClass}>Department<select value={input.department} onChange={(e) => set('department', e.target.value)} className={inputClass}>{departments.map((d) => <option key={d}>{d}</option>)}</select></label>
          <label className={labelClass}>Rate<input value={input.rate} maxLength={120} onChange={(e) => set('rate', e.target.value)} className={inputClass} placeholder="$350 a day" /></label>
          <label className={labelClass}>How it pays
            <select value={input.payType ?? ''} onChange={(e) => set('payType', (e.target.value || null) as PayType | null)} className={inputClass}>
              <option value="">Not set</option>
              {Object.entries(PAY_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className={labelClass}>People needed<input type="number" min={1} max={50} value={people} onChange={(e) => { setPeople(e.target.value); const n = Number.parseInt(e.target.value, 10); set('positions', Number.isNaN(n) ? 1 : n); }} className={inputClass} /></label>
          <label className={labelClass}>Experience
            <select value={input.experience ?? ''} onChange={(e) => set('experience', (e.target.value || null) as Experience | null)} className={inputClass}>
              <option value="">Not set</option>
              {Object.entries(EXPERIENCE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className={labelClass}>Union status
            <select value={input.unionStatus ?? ''} onChange={(e) => set('unionStatus', (e.target.value || null) as UnionStatus | null)} className={inputClass}>
              <option value="">Not set</option>
              {Object.entries(UNION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className={labelClass}>Dates<input value={input.dates} maxLength={120} onChange={(e) => set('dates', e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>Location<input value={input.location} maxLength={100} onChange={(e) => set('location', e.target.value)} className={inputClass} placeholder="Newark, NJ" /></label>
          <label className={labelClass}>Apply by<input type="date" value={input.applyBy ?? ''} onChange={(e) => set('applyBy', e.target.value || null)} className={inputClass} /></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={input.remote} onChange={(e) => set('remote', e.target.checked)} />Can be done remotely</label>
        <label className={labelClass}>About the job<textarea value={input.description} rows={4} maxLength={4000} onChange={(e) => set('description', e.target.value)} className={inputClass} /></label>
        {job && (
          <label className={labelClass}>Status<select value={input.status ?? job.status} onChange={(e) => set('status', e.target.value as Job['status'])} className={inputClass}><option value="open">Open</option><option value="filled">Filled</option><option value="closed">Closed</option></select></label>
        )}
        <Errors errors={save.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={save.pending}>{job ? 'Save' : 'Post job'}</Button></div>
      </form>
    </AdminDialog>
  );
}
