import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { saveServiceSettings, serviceSettings } from '@/core/outreach';
import { Button } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

/**
 * Admin, Health: the UptimeRobot status page (Services builder, Joey 2026-11-16). UptimeRobot checks the site every
 * 5 minutes and emails the Super Admin when it's down; this keeps its status page one click away.
 */
export function UptimeSection() {
  const { viewer } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const id = useId();
  const { data } = useQuery({ queryKey: ['service-settings', version], queryFn: () => serviceSettings(viewer) });
  const [draft, setDraft] = useState<string | null>(null);
  const save = useAdminMutation((url: string) => saveServiceSettings(viewer, { uptimeStatusUrl: url }), () => setDraft(null));
  if (!data) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="font-display text-2xl">Uptime</h3>
      <p className="max-w-2xl text-sm text-muted">UptimeRobot checks the site, uploads and database every 5 minutes and emails you if one stops answering.</p>
      {draft === null ? (
        <div className="flex flex-wrap items-center gap-3">
          {data.uptimeStatusUrl
            ? <a className="text-sm text-tungsten underline underline-offset-4 break-all" href={data.uptimeStatusUrl} target="_blank" rel="noopener noreferrer">Open the uptime status page</a>
            : <p className="text-sm text-muted">No status page saved yet. Paste its address from UptimeRobot, Status Pages.</p>}
          <Button variant="secondary" onClick={() => setDraft(data.uptimeStatusUrl ?? '')}>{data.uptimeStatusUrl ? 'Change' : 'Add the status page'}</Button>
        </div>
      ) : (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.run(draft); }}>
          <label className={`${labelClass} min-w-[16rem] flex-1`}>Uptime status page
            <input className={inputClass} type="url" inputMode="url" placeholder="https://stats.uptimerobot.com/…" value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>
          <Button type="submit" disabled={save.pending}>Save</Button>
          <Button type="button" variant="ghost" onClick={() => { setDraft(null); save.clearErrors(); }}>Cancel</Button>
        </form>
      )}
      <Errors errors={save.errors} />
    </section>
  );
}
