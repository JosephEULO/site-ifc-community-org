/**
 * Who's online with VITE_BACKEND=cloudflare (piece 4 of App-Switch-Map.md): the presence Durable Object on the data
 * service, at VITE_DATA_URL/presence, signed in with the data service's own session. The rest of the community module
 * moves in a later piece. If the Durable Object can't be reached, nobody is shown as online (there's no Supabase channel
 * to fall back to once the app runs on Cloudflare) instead of showing sample dots.
 */
import { dataUrl, sessionToken } from '../api/cloudflareClient';
import type * as Mock from './mockCommunity';
import { watchOnlineCloudflare, type PresenceDeps } from './presenceSocket';

/** The presence address on the data service, as a WebSocket address; empty when VITE_DATA_URL isn't set. */
export const dataPresenceUrl = (base = dataUrl()) => (/^https?:\/\//.test(base) ? `${base.replace(/^http/, 'ws')}/presence` : '');

export function watchOnlineOnDataService(deps: Partial<PresenceDeps> = {}): typeof Mock.watchOnline {
  return (viewerId, showOnline, onChange) => {
    const url = dataPresenceUrl();
    const nobody = () => { onChange(new Set()); return () => {}; };
    if (!url) return nobody();
    return watchOnlineCloudflare(url, viewerId, showOnline, onChange, { token: async () => sessionToken(), fallback: nobody, ...deps });
  };
}
