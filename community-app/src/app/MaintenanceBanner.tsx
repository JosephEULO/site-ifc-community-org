/**
 * "Back soon, read-only": the bar pinned at the top of every page while the data service's maintenance write-pause is on
 * (DEV-PROD-001 Phase 0 step 4). Members can still look around; every change is refused until it ends. Only on the
 * Cloudflare backend; the status is checked on start and every five minutes, and any refusal with the code shows it too.
 */
import { useEffect } from 'react';
import { BACKEND } from '@/core/api/backend';
import { dataUrl } from '@/core/api/cloudflareClient';
import { checkMaintenance, useMaintenance } from '@/core/api/maintenance';
import { useT } from '@/core/i18n';

const EVERY_MS = 5 * 60 * 1000;

export function MaintenanceBanner() {
  const { t } = useT('app');
  const readOnly = useMaintenance((s) => s.readOnly);

  useEffect(() => {
    if (BACKEND !== 'cloudflare') return;
    void checkMaintenance(dataUrl());
    const timer = window.setInterval(() => { void checkMaintenance(dataUrl()); }, EVERY_MS);
    return () => window.clearInterval(timer);
  }, []);

  if (!readOnly) return null;
  return (
    <div role="region" aria-label={t('Maintenance.region')} className="sticky top-0 z-[46] border-b border-line bg-surface-2 text-ink">
      <p role="status" className="mx-auto max-w-[1600px] px-4 py-2 text-center text-sm">
        <strong className="font-semibold">{t('Maintenance.banner')}</strong>
        <span> · {t('Maintenance.bannerHint')}</span>
      </p>
    </div>
  );
}
