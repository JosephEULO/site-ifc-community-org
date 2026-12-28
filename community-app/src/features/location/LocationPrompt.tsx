/**
 * The ask (Joey, Nov 16: location is required): a member who hasn't said where they're based sees this line at the top
 * of every page, each visit, until they do. It never blocks the page. "Not now" hides it until their next visit. It
 * stays away while the member is in a required welcome gate or the guided tour (useSetupQuiet).
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { isModuleOn } from '@/core/api';
import { useT } from '@/core/i18n';
import { isPlaceNeeded } from '@/core/location';
import { Button } from '@/design-system';
import { useSetupQuiet } from '@/features/welcome/useSetupQuiet';
import { LocationDialog } from './LocationDialog';

const LATER = 'ifc-location-not-now';

export function LocationPrompt() {
  const { t } = useT('location');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const me = viewer.member?.id;
  const { data: needed } = useQuery({ queryKey: ['place-needed', account.id, version], queryFn: () => isPlaceNeeded(viewer), enabled: Boolean(me) && isModuleOn('member_location') });
  const [later, setLater] = useState(() => { try { return sessionStorage.getItem(LATER) === me; } catch { return false; } });
  const [open, setOpen] = useState(false);
  // Not during the welcome gates or the tour: the required profile step asks for the place itself (WELCOME-001).
  const quiet = useSetupQuiet();
  if (quiet) return null;
  if (!me || !needed || later) return open ? <LocationDialog memberId={me!} onClose={() => setOpen(false)} /> : null;
  return (
    <>
      <section aria-label={t('LocationPrompt.label')} className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-tungsten/60 bg-tungsten/10 px-4 py-3 text-sm">
        <p className="min-w-0 flex-1 basis-60">{t('LocationPrompt.body')}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" className="px-4 py-2" onClick={() => setOpen(true)}>{t('LocationPrompt.add')}</Button>
          <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => { try { sessionStorage.setItem(LATER, me); } catch { /* ignore */ } setLater(true); }}>{t('LocationPrompt.notNow')}</Button>
        </div>
      </section>
      {open && <LocationDialog memberId={me} onClose={() => setOpen(false)} />}
    </>
  );
}
