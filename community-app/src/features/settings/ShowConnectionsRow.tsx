/**
 * "Show my connections" (kit feature profile_banner_blend, off to start; owner, Dec 31, 2026). While the blended banner is
 * on, signed-in members see who a member is connected with; this hides yours, on your banner and on everyone else's. It is
 * kept in the module's own table and saved by itself, apart from the other settings.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useViewer } from '@/core/auth/useViewer';
import { connectionsOn } from '@/core/connections';
import { useT } from '@/core/i18n';
import { bannerBlendOn, getShowConnections, setShowConnections } from '@/core/profileBanner/blend';
import { Switch } from '@/design-system';
import { Row } from './SettingsParts';

export function ShowConnectionsRow() {
  const { t } = useT('mod_profile_banner_blend');
  const { viewer, account } = useViewer();
  const qc = useQueryClient();
  const on = bannerBlendOn() && connectionsOn();
  const key = ['show-connections', account.id];
  const { data: shown } = useQuery({ queryKey: key, queryFn: () => getShowConnections(viewer), enabled: on });
  const save = useMutation({
    mutationFn: async (next: boolean) => {
      const r = await setShowConnections(viewer, next);
      if (!r.ok) throw new Error('refused');
      return r.value;
    },
    onSuccess: async (value) => {
      qc.setQueryData(key, value);
      await qc.invalidateQueries({ queryKey: ['connections', 'banner'] });
    },
  });
  // Not known (the data service couldn't say): no switch, rather than one that shows the wrong thing.
  if (!on || shown === undefined || shown === null) return null;
  const value = save.isPending ? save.variables : shown;
  return (
    <Row label={t('settings.title')} hint={value ? t('settings.on') : t('settings.off')}>
      <Switch label={t('settings.title')} checked={value} onChange={(v) => { if (!save.isPending) save.mutate(v); }} />
      {save.isError && <p role="alert" className="mt-1 text-xs text-danger">{t('settings.failed')}</p>}
    </Row>
  );
}
