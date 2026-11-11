import * as Dialog from '@radix-ui/react-dialog';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { createSpace, type NewSpaceInput } from '@/core/api/mockApi';
import { SPACE_MODULES } from '@/core/api/adminStore';
import { useViewer } from '@/core/auth/useViewer';
import type { Member } from '@/core/types';
import { Button } from '@/design-system';
import { RichTextField } from '@/features/richtext';
import { visibilityExplainer, visibilityLabel } from '../spaces/SpacesPage';
import { AdminDialog, Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';

const choices: NewSpaceInput['visibility'][] = ['public', 'members', 'private'];

export function CreateSpaceDialog({ allMembers, onClose }: { allMembers: Member[]; onClose: () => void }) {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const descId = useId();
  const [input, setInput] = useState<NewSpaceInput>({ name: '', tagline: '', description: '', visibility: 'members', moderatorIds: [], modules: {} });
  const set = <K extends keyof NewSpaceInput>(k: K, v: NewSpaceInput[K]) => setInput((i) => ({ ...i, [k]: v }));
  const save = useAdminMutation(() => createSpace(viewer, input), (space) => { onClose(); navigate(`/spaces/${space.slug}`); });

  return (
    <AdminDialog title="Create a Space" description="It appears in Spaces straight away. Every member is still in The Lounge; this adds a new place to gather." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>Name<input value={input.name} onChange={(e) => set('name', e.target.value)} className={inputClass} required /></label>
        <label className={labelClass}>Tagline<input value={input.tagline} onChange={(e) => set('tagline', e.target.value)} className={inputClass} placeholder="One line on what it's for" required /></label>
        <div className={labelClass}><span id={descId}>Description</span><RichTextField labelId={descId} value={input.description} onChange={(v) => set('description', v)} maxLength={600} variant="full" size="sm" /></div>
        <label className={labelClass}>
          Who can join
          <select value={input.visibility} onChange={(e) => set('visibility', e.target.value as NewSpaceInput['visibility'])} className={inputClass}>
            {choices.map((v) => <option key={v} value={v}>{visibilityLabel[v].text}</option>)}
          </select>
        </label>
        <p className="-mt-2 text-xs text-muted">{visibilityExplainer[input.visibility]} Application-only Spaces aren't offered: Indie Film Lab is the only one.</p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Switches</legend>
          {SPACE_MODULES.map((m) => (
            <label key={m.id} className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-tungsten)]" checked={input.modules[m.id] !== false} onChange={(e) => set('modules', { ...input.modules, [m.id]: e.target.checked })} />
              <span><span className="font-medium">{m.label}</span> <span className="text-muted">{m.description}</span></span>
            </label>
          ))}
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Moderators</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {allMembers.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-[var(--color-tungsten)]" checked={input.moderatorIds.includes(m.id)}
                  onChange={(e) => set('moderatorIds', e.target.checked ? [...input.moderatorIds, m.id] : input.moderatorIds.filter((x) => x !== m.id))} />
                {m.displayName}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted">Moderators join the Space automatically.</p>
        </fieldset>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Dialog.Close asChild><Button type="button" variant="ghost">Cancel</Button></Dialog.Close>
          <Button type="submit" disabled={save.pending}>{save.pending ? 'Creating…' : 'Create Space'}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
