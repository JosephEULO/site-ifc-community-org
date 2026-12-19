/** example_hello's call to the data service (worker/routes.js), through the app's public door. */
import { call } from '@/core/public';

/** The latest greeting, or null when there is none or the call was refused. */
export async function getGreeting(): Promise<string | null> {
  const r = await call<{ greeting: string | null }>('/m/example-hello/greeting');
  return r.ok ? r.value.greeting : null;
}
