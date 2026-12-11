import { anyone, member } from '../policies.js';
import { json } from '../http.js';

export const coreRoutes = [
  { method: 'GET', path: '/health', module: 'core', allow: anyone, handler: () => json({ ok: true }) },
  {
    method: 'GET', path: '/me', module: 'core', allow: member,
    handler: async ({ env, actor }) => {
      const me = await env.DB.prepare('select id, display_name, platform_role from profiles where id = ?1').bind(actor.id).first();
      return json({ me: me && actor.viewAs ? { ...me, viewing_as: actor.viewAs } : me });
    },
  },
];
