/**
 * Admin, Front site (Joey, Nov 18: "an admin control panel for this, add toggles for each section"): one switch for
 * each section of the public front site, www.theindiefilmcollective.org. The front site reads these without signing
 * in (file 70). Above them, the front page's header (FrontSiteHeader, file 71). Super Admin only (Joey: "Admin panel should only be available to super Admins"): Admin itself is the
 * Super Admin's, and this panel shows nothing to anyone else; the database also takes changes from the Super Admin
 * only. The hero and the footer are always shown.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { FRONT_SITE_SECTIONS, getFrontSiteSections, saveFrontSiteSections, type FrontSiteSection } from '@/core/frontSite';
import { useT } from '@/core/i18n';
import { Card, Skeleton, Switch } from '@/design-system';
import { Errors } from './AdminDialog';
import { FrontSiteHeader } from './FrontSiteHeader';

export function FrontSitePanel() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const on = isModuleOn('front_site');
  const superAdmin = isSuperAdmin(viewer);
  const { data } = useQuery({ queryKey: ['front-site-sections'], queryFn: getFrontSiteSections, enabled: on && superAdmin });
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  if (!superAdmin) return null;
  if (!on) {
    return <p className="text-sm">{t('FrontSite.off')} <Link to="/admin?tab=modules" className="text-tungsten hover:underline">{t('FrontSite.openModules')}</Link></p>;
  }
  if (!data) return <Skeleton className="h-64" />;

  const flip = async (k: FrontSiteSection, value: boolean) => {
    setErrors([]);
    setPending(true);
    const res = await saveFrontSiteSections(viewer, { ...data, [k]: value });
    setPending(false);
    if (!res.ok) return setErrors(res.errors);
    queryClient.setQueryData(['front-site-sections'], res.value);
  };

  return (
    <div className="flex flex-col gap-6">
    <FrontSiteHeader />
    <Card as="section" aria-labelledby="front-site-h" className="p-6">
      <h2 id="front-site-h" className="font-display text-3xl">{t('FrontSite.title')}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">{t('FrontSite.intro')}</p>
      <ul className="mt-4 divide-y divide-line">
        {FRONT_SITE_SECTIONS.map((k) => (
          <li key={k} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-4">
            <div className="min-w-0 flex-1 break-words">
              <p className="font-medium">{t(`FrontSite.sections.${k}.label`)}</p>
              <p id={`front-${k}`} className="mt-0.5 text-sm text-muted">{t(`FrontSite.sections.${k}.description`)}</p>
            </div>
            <Switch checked={data[k]} label={t(`FrontSite.sections.${k}.label`)} describedBy={`front-${k}`} disabled={pending} onChange={(v) => void flip(k, v)} />
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">{t('FrontSite.always')}</p>
      <Errors errors={errors} />
    </Card>
    </div>
  );
}
