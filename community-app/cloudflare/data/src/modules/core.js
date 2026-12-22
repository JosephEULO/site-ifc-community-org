import { isAllowedOrigin } from '../origins.js';
import { anyone, member } from '../policies.js';
import { json } from '../http.js';

export const coreRoutes = [
  { method: 'GET', path: '/health', module: 'core', allow: anyone, handler: () => json({ ok: true }) },
  // The media Worker asks whether an origin is one of the app's own sites (a live chapter's site included).
  {
    method: 'GET', path: '/origins/allowed', module: 'core', allow: anyone,
    handler: async ({ env, url }) => json({ allowed: await isAllowedOrigin(env, url.searchParams.get('origin') ?? '') }),
  },
  {
    method: 'GET', path: '/me', module: 'core', allow: member,
    handler: async ({ env, actor }) => {
      const me = await env.DB.prepare('select id, display_name, platform_role from profiles where id = ?1').bind(actor.id).first();
      return json({ me: me && actor.viewAs ? { ...me, viewing_as: actor.viewAsRole ?? actor.viewAs } : me });
    },
  },
];
