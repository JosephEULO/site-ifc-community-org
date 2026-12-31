/**
 * What the blended member banner adds (kit feature profile_banner_blend, off to start; BANNER-001): who a member is
 * connected with, and their festival laurels. The data service decides both (cloudflare/data/src/modules/bannerBlend.js).
 */
import type { FilmLaurel } from '../../collab/types';
import type { MockStill } from '../../types';

export interface BannerFace { id: string; handle: string; displayName: string; avatar: MockStill }
export interface BannerConnections { count: number; faces: BannerFace[] }
export interface BannerBlend {
  /** Null while there is nothing this reader may see: hidden by the member, a block, or Connections switched off. */
  connections: BannerConnections | null;
  laurels: FilmLaurel[];
  /** On your own banner only: whether others see your connections. */
  showConnections?: boolean;
}
export const NO_BLEND: BannerBlend = { connections: null, laurels: [] };
/** As many faces as the widest banner draws, and as many on a phone. */
export const BANNER_FACES = { wide: 8, phone: 6 } as const;
