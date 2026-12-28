import { useState } from 'react';
import { hintsOn, tourOn } from '@/core/tour';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Switch } from '@/design-system';
import { Errors } from '@/features/admin/AdminDialog';
import { Row, Section } from '@/features/settings/SettingsParts';
import { useSaveTour, useTour, useTourState } from './TourHost';

/** Settings: "Show the guided tour" and "Show link descriptions" (switches guided_tour and link_hints; on by default). */
export function TourSettingsSection() {
  const { t } = useT('tour');
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion);
  const { data } = useTourState();
  const save = useSaveTour();
  const close = useTour((s) => s.close);
  const [errors, setErrors] = useState<string[]>([]);
  const tour = tourOn();
  const hints = hintsOn();
  if (!viewer.member || (!tour && !hints)) return null;
  const set = async (patch: { showTour?: boolean; showHints?: boolean }) => {
    setErrors([]);
    if (patch.showTour === false) close();
    const r = await save(patch);
    if (!r.ok) setErrors(r.errors);
  };
  return (
    <Section anchor="tour" title={t('Settings.title')} description={t('Settings.description')}>
      {tour && (
        <Row label={t('Settings.showTour')} hint={t('Settings.showTourHint')}>
          <Switch checked={data?.showTour ?? true} onChange={(v) => void set({ showTour: v })} label={t('Settings.showTour')} />
        </Row>
      )}
      {hints && (
        <Row label={t('Settings.showHints')} hint={t('Settings.showHintsHint')}>
          <Switch checked={data?.showHints ?? true} onChange={(v) => void set({ showHints: v })} label={t('Settings.showHints')} />
        </Row>
      )}
      <Errors errors={errors} />
    </Section>
  );
}

/** Help: "Replay the tour" (switch guided_tour). Starts again at the first stop. */
export function ReplayTourButton({ className }: { className?: string }) {
  const { t } = useT('tour');
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion);
  const save = useSaveTour();
  const show = useTour((s) => s.show);
  if (!tourOn() || !viewer.member) return null;
  return (
    <button type="button" className={className ?? 'text-tungsten underline underline-offset-2 hover:no-underline'}
      onClick={() => { show(0); void save({ restart: true }); }}>{t('replay')}</button>
  );
}
