// Data-service routes for template_module. Mounted automatically by `pnpm gen:modules` (cloudflare/data/src/
// moduleRoutes.generated.js). Every route names this module and an access rule (router.js refuses one that doesn't); the
// switch is checked before the handler runs (moduleGate.js: a missing row reads OFF). Use the data service only through
// its public door.
import { json, member, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'template_module';

export const routes = [
  {
    method: 'GET', path: '/m/template-module/status', module: ID, allow: member,
    handler: async ({ env, actor }) => {
      // The member level in force (the owner's setting, else module.json's).
      const refused = await requireLevel(env, actor, ID);
      if (refused) return refused;
      return json({ ok: true });
    },
  },
];
