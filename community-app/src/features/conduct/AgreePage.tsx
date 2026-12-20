/**
 * /welcome/code-of-conduct: the Kindness Code card with its agree box, as a page (KC-001). Members normally see the same
 * card as a pop-up over the page they asked for (KindnessGate); this address stays for old links and bookmarks. Agreeing
 * goes on to ?next= (same-site only) or the home page. Already agreed, or the switch off: straight on.
 */
import { useQuery } from '@tanstack/react-query';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { modulesReady } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { CONDUCT_PATH, conductOn, getConductStatus } from '@/core/conduct';
import { Skeleton } from '@/design-system';
import { conductStatusKey, safeNext } from '../welcome/WelcomeGate';
import { KindnessAgreement, KindnessCard } from './KindnessCard';

export function AgreePage() {
  const { viewer } = useViewer();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));
  const memberId = viewer.member?.id ?? null;
  const { data } = useQuery({ queryKey: conductStatusKey(memberId), queryFn: () => getConductStatus(viewer), enabled: Boolean(memberId) && modulesReady() && conductOn() });

  if (!modulesReady()) return <Skeleton className="h-80" />;
  if (!memberId) return <Navigate to="/sign-in" replace />;
  if (!conductOn()) return <Navigate to={CONDUCT_PATH} replace />;
  if (data?.agreed) return <Navigate to={next} replace />;

  return (
    <div className="mx-auto w-full max-w-[60rem] pb-8">
      <KindnessCard titleId="conduct-agree-title" level={1} updated={Boolean(data?.previousVersion)}>
        <KindnessAgreement onAgreed={() => navigate(next, { replace: true })} />
      </KindnessCard>
    </div>
  );
}
