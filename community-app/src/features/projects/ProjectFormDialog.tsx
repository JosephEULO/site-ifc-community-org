import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { createProject, getSpaces, updateProject, type ProjectInput } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import type { ProjectPreview } from '@/core/types';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

/** Create a project or challenge, or change one. Moderators and the super-admin (Joey, 2026-11-12). */
export function ProjectFormDialog({ project, kind = 'Project', onClose }: { project?: ProjectPreview; kind?: ProjectPreview['kind']; onClose: () => void }) {
  const { viewer, account } = useViewer();
  const { data: spaces } = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });
  const [input, setInput] = useState<ProjectInput>(() => project
    ? { title: project.title, kind: project.kind, stage: project.stage, summary: project.summary, lookingFor: project.lookingFor.join(', '), deadline: project.deadline ?? '', spaceId: project.spaceId ?? '', status: project.status ?? 'open' }
    : { title: '', kind, stage: '', summary: '', lookingFor: '', deadline: '', spaceId: '', status: 'open' });
  const set = <K extends keyof ProjectInput>(k: K, v: ProjectInput[K]) => setInput((i) => ({ ...i, [k]: v }));
  const save = useAdminMutation(() => {
    const payload = { ...input, spaceId: input.spaceId || undefined };
    return project ? updateProject(viewer, project.id, payload) : createProject(viewer, payload);
  }, onClose);
  const word = input.kind === 'Challenge' ? 'challenge' : 'project';

  return (
    <AdminDialog
      title={project ? `Edit ${project.title}` : 'Create a project or challenge'}
      description={project ? 'Change its details, deadline or status. Every change goes in the Audit log.' : 'It shows in Projects & Challenges. You can change its picture afterwards.'}
      onClose={onClose}
    >
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Type
            <select value={input.kind} onChange={(e) => set('kind', e.target.value as ProjectInput['kind'])} className={inputClass}>
              <option>Project</option><option>Challenge</option>
            </select>
          </label>
          <label className={labelClass}>Status
            <select value={input.status} onChange={(e) => set('status', e.target.value as ProjectInput['status'])} className={inputClass}>
              <option value="open">Open: looking for people</option><option value="closed">Closed</option>
            </select>
          </label>
        </div>
        <label className={labelClass}>Title<input value={input.title} onChange={(e) => set('title', e.target.value)} className={inputClass} required /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Stage<input value={input.stage} onChange={(e) => set('stage', e.target.value)} maxLength={40} className={inputClass} placeholder={input.kind === 'Challenge' ? 'Opens Friday' : 'Pre-production'} required /></label>
          <label className={labelClass}>Deadline (optional)<input type="date" value={input.deadline} onChange={(e) => set('deadline', e.target.value)} className={inputClass} /></label>
        </div>
        <label className={labelClass}>Summary<textarea value={input.summary} onChange={(e) => set('summary', e.target.value)} maxLength={300} rows={3} className={inputClass} required /></label>
        <label className={labelClass}>Looking for (comma separated)<input value={input.lookingFor} onChange={(e) => set('lookingFor', e.target.value)} className={inputClass} placeholder="Directors, Actors, Gaffers" /></label>
        <label className={labelClass}>Space (optional)
          <select value={input.spaceId} onChange={(e) => set('spaceId', e.target.value)} className={inputClass}>
            <option value="">The whole Collective</option>
            {spaces?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Dialog.Close asChild><Button type="button" variant="ghost">Cancel</Button></Dialog.Close>
          <Button type="submit" disabled={save.pending}>{save.pending ? 'Saving…' : project ? 'Save changes' : `Create ${word}`}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
