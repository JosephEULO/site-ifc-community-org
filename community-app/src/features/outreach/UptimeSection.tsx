import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { saveServiceSettings, serviceSettings } from '@/core/outreach';
import { Button } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { useT } from '@/core/i18n';

/**
 * Admin, Health: the UptimeRobot status page (Services builder, Joey 2026-11-16). UptimeRobot checks the site every
 * 5 minutes and emails the Super Admin when it's down; this keeps its status page one click away.
 */
export function UptimeSection() {
  const { t } = useT('outreach');
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const id = useId();
  const { data } = useQuery({ queryKey: ['service-settings', version], queryFn: () => serviceSettings(viewer) });
  const [draft, setDraft] = useState<string | null>(null);
  const save = useAdminMutation((url: string) => saveServiceSettings(viewer, { uptimeStatusUrl: url }), () => setDraft(null));
  if (!data) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="font-display text-2xl">{t('Uptime.title')}</h3>
      <p className="max-w-2xl text-sm text-muted">{t('Uptime.intro')}</p>
      {draft === null ? (
        <div className="flex flex-wrap items-center gap-3">
          {data.uptimeStatusUrl
            ? <a className="text-sm text-tungsten underline underline-offset-4 break-all" href={data.uptimeStatusUrl} target="_blank" rel="noopener noreferrer">{t('Uptime.open')}</a>
            : <p className="text-sm text-muted">{t('Uptime.none')}</p>}
          <Button variant="secondary" onClick={() => setDraft(data.uptimeStatusUrl ?? '')}>{data.uptimeStatusUrl ? t('Uptime.change') : t('Uptime.add')}</Button>
        </div>
      ) : (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.run(draft); }}>
          <label className={`${labelClass} min-w-0 flex-1 basis-64`}>{t('Uptime.label')}
            <input className={inputClass} type="url" inputMode="url" placeholder={'https://stats.uptimerobot.com/…' /* i18n-ignore: an example address */} value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>
          <Button type="submit" disabled={save.pending}>{t('common:save')}</Button>
          <Button type="button" variant="ghost" onClick={() => { setDraft(null); save.clearErrors(); }}>{t('common:cancel')}</Button>
        </form>
      )}
      <Errors errors={save.errors} />
    </section>
  );
}
