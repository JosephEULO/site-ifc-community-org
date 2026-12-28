// example_hello's one data-service route (test-only sample, KIT-001). Mounted by `pnpm gen:modules`; as a sample it
// answers only while the Worker has KIT_SAMPLES = "on" (the tests). Uses the data service only through its public door.
import { json, member, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'example_hello';

export const routes = [
  {
    method: 'GET', path: '/m/example-hello/greeting', module: ID, allow: member,
    handler: async ({ env, actor }) => {
      // The switch was checked before this ran (moduleGate.js); this checks the member level in force.
      const refused = await requireLevel(env, actor, ID);
      if (refused) return refused;
      const row = await env.DB.prepare('select words from example_hello_greetings order by id desc limit 1').first();
      return json({ greeting: row?.words ?? null });
    },
  },
];
