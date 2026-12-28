import * as Dialog from '@radix-ui/react-dialog';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { createSpace, type NewSpaceInput } from '@/core/api';
import { isRoomFeature, SPACE_MODULES } from '@/core/api/adminStore';
import { useViewer } from '@/core/auth/useViewer';
import type { Member } from '@/core/types';
import { Button } from '@/design-system';
import { RichTextField } from '@/features/richtext';
import { AdminDialog, Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';
import { useT } from '@/core/i18n';

const choices: NewSpaceInput['visibility'][] = ['public', 'members', 'private'];

export function CreateSpaceDialog({ allMembers, onClose }: { allMembers: Member[]; onClose: () => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const descId = useId();
  const [input, setInput] = useState<NewSpaceInput>({ name: '', tagline: '', description: '', visibility: 'members', moderatorIds: [], modules: {} });
  const set = <K extends keyof NewSpaceInput>(k: K, v: NewSpaceInput[K]) => setInput((i) => ({ ...i, [k]: v }));
  const save = useAdminMutation(() => createSpace(viewer, input), (space) => { onClose(); navigate(`/spaces/${space.slug}`); });

  return (
    <AdminDialog title={t('CreateSpaceDialog.title')} description={t('CreateSpaceDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>{t('SpaceForm.name')}<input value={input.name} onChange={(e) => set('name', e.target.value)} className={inputClass} required /></label>
        <label className={labelClass}>{t('SpaceForm.tagline')}<input value={input.tagline} onChange={(e) => set('tagline', e.target.value)} className={inputClass} placeholder={t('CreateSpaceDialog.taglinePlaceholder')} required /></label>
        <div className={labelClass}><span id={descId}>{t('SpaceForm.description')}</span><RichTextField labelId={descId} value={input.description} onChange={(v) => set('description', v)} maxLength={600} variant="full" size="sm" /></div>
        <label className={labelClass}>
          {t('SpaceForm.whoCanJoin')}
          <select value={input.visibility} onChange={(e) => set('visibility', e.target.value as NewSpaceInput['visibility'])} className={inputClass}>
            {choices.map((v) => <option key={v} value={v}>{t(`visibility.${v}`)}</option>)}
          </select>
        </label>
        <p className="-mt-2 text-xs text-muted">{t(`visibilityExplainer.${input.visibility}`)} {t('CreateSpaceDialog.noApplication')}</p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('CreateSpaceDialog.switches')}</legend>
          {/* The Room features start off and are switched on in Admin > Modules > Per Room. */}
          {SPACE_MODULES.filter((m) => !isRoomFeature(m.id)).map((m) => (
            <label key={m.id} className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-tungsten)]" checked={input.modules[m.id] !== false} onChange={(e) => set('modules', { ...input.modules, [m.id]: e.target.checked })} />
              <span><span className="font-medium">{t(`spaceModules.${m.id}.label`, { defaultValue: m.label })}</span> <span className="text-muted">{t(`spaceModules.${m.id}.description`, { defaultValue: m.description })}</span></span>
            </label>
          ))}
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('SpaceForm.moderators')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {allMembers.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-[var(--color-tungsten)]" checked={input.moderatorIds.includes(m.id)}
                  onChange={(e) => set('moderatorIds', e.target.checked ? [...input.moderatorIds, m.id] : input.moderatorIds.filter((x) => x !== m.id))} />
                {m.displayName}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted">{t('CreateSpaceDialog.moderatorsJoin')}</p>
        </fieldset>
        <Errors errors={save.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Dialog.Close asChild><Button type="button" variant="ghost">{t('common:cancel')}</Button></Dialog.Close>
          <Button type="submit" disabled={save.pending}>{save.pending ? t('CreateSpaceDialog.creating') : t('CreateSpaceDialog.submit')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
