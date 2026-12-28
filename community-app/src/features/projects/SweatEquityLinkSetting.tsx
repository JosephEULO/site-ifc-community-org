/**
 * Where "Sweat equity" on a project links to (project_details, Joey 2026-11-28: pay type links the Sweat Equity
 * Agreement). The Super Admin sets it under the switch in Admin, Modules; empty means the pay type shows without a link.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { getProjectSettings, saveProjectSettings } from '@/core/projectsDir';
import { useT } from '@/core/i18n';
import { Button } from '@/design-system';
import { inputClass } from '@/features/admin/AdminDialog';

export function SweatEquityLinkSetting() {
  const { viewer } = useViewer();
  const { t } = useT('studioProjects');
  const qc = useQueryClient();
  const id = useId();
  const hint = useId();
  const { data } = useQuery({ queryKey: ['project-settings'], queryFn: getProjectSettings });
  const [url, setUrl] = useState('');
  const [state, setState] = useState<{ busy: boolean; error?: string; saved?: boolean }>({ busy: false });
  useEffect(() => { if (data) setUrl(data.sweatEquityUrl); }, [data]);
  return (
    <form className="flex basis-full flex-wrap items-end gap-2" onSubmit={async (e) => {
      e.preventDefault();
      setState({ busy: true });
      const r = await saveProjectSettings(viewer, { sweatEquityUrl: url });
      if (!r.ok) return setState({ busy: false, error: r.errors[0] });
      setState({ busy: false, saved: true });
      await qc.invalidateQueries({ queryKey: ['project-settings'] });
    }}>
      <label htmlFor={id} className="flex min-w-[16rem] flex-1 flex-col gap-1 text-sm">
        <span className="font-medium">{t('Details.settingsTitle')}</span>
        <input id={id} type="url" inputMode="url" value={url} placeholder={t('Details.urlPlaceholder')} aria-describedby={hint} className={inputClass}
          onChange={(e) => { setUrl(e.target.value); setState({ busy: false }); }} />
        <span id={hint} className="text-xs text-muted">{t('Details.settingsHint')}</span>
      </label>
      <Button type="submit" variant="secondary" disabled={state.busy}>{t('Details.settingsSave')}</Button>
      {state.saved && <p role="status" className="basis-full text-xs text-success">{t('Details.settingsSaved')}</p>}
      {state.error && <p role="alert" className="basis-full text-xs text-danger">{state.error}</p>}
    </form>
  );
}
