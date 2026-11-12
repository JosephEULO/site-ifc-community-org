import { useQuery } from '@tanstack/react-query';
import { getHomeImages } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';

/** The site's pictures (Home banner, Lab card, Lab page banner), which only the super-admin can change. */
export function useSiteImages() {
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['home-images', version], queryFn: async () => getHomeImages() });
  return data ?? getHomeImages();
}
