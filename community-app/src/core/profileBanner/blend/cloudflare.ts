/** The blended banner's calls to the data service (community-app/modules/profile_banner_blend/worker/routes.js). */
import { call } from '../../api/cloudflareClient';
import { still, type PictureJson } from '../../api/supabaseApi';
import type { FilmLaurel } from '../../collab/types';
import type * as Mock from './mock';
import { NO_BLEND } from './types';

interface Wire {
  connections: { count: number; faces: { id: string; handle: string; displayName: string; avatar: PictureJson | null }[] } | null;
  laurels: FilmLaurel[]; showConnections?: boolean;
}

/** A refusal (switched off, no database update yet, not here) shows no line and no laurels; the banner itself stays. */
export const getBannerBlend: typeof Mock.getBannerBlend = async (claimed, memberId) => {
  if (!claimed.member) return NO_BLEND;
  const r = await call<Wire>(`/m/profile-banner-blend/members/${encodeURIComponent(memberId)}`);
  if (!r.ok || !r.value) return NO_BLEND;
  const c = r.value.connections;
  return {
    connections: c ? { count: c.count, faces: c.faces.map((f) => ({ ...f, avatar: still(f.avatar, f.displayName) })) } : null,
    laurels: r.value.laurels ?? [],
    ...(r.value.showConnections !== undefined ? { showConnections: r.value.showConnections } : {}),
  };
};

export const getShowConnections: typeof Mock.getShowConnections = async () => {
  const r = await call<{ showConnections: boolean }>('/m/profile-banner-blend/settings');
  return r.ok ? r.value.showConnections : null;
};

export const setShowConnections: typeof Mock.setShowConnections = async (_claimed, show) => {
  const r = await call<{ showConnections: boolean }>('/m/profile-banner-blend/settings', { method: 'PUT', body: { showConnections: show } });
  return r.ok ? { ok: true, value: r.value.showConnections } : { ok: false, errors: r.error.errors };
};

export const resetDemoBlend: typeof Mock.resetDemoBlend = () => {};
