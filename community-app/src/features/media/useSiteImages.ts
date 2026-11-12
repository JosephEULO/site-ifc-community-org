import { useQuery } from '@tanstack/react-query';
import { getHomeImages, getSiteHeroes } from '@/core/api';
import { useSession } from '@/core/auth/session';

/** The site's pictures (Home banner, Lab card, Lab page banner), which only the super-admin can change. */
export function useSiteImages() {
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['home-images', version], queryFn: async () => getHomeImages() });
  return data ?? getHomeImages();
}

/** Slides on the site's banners (Home, Indie Film Lab page). */
export function useSiteHeroes() {
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['site-heroes', version], queryFn: async () => getSiteHeroes() });
  return data ?? getSiteHeroes();
}
