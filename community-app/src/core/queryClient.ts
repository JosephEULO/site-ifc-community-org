/**
 * The app's one query client (code check H1, Nov 16: "the blink").
 *
 * About 140 queries put storeVersion in their key so screens re-read after a write. Each bump made a brand-new key, so
 * those queries started empty: skeletons replaced lists, the Live now bar unmounted and the page jumped. Now the
 * version part of a key is left out of the key's identity, so a bump keeps the same query and its data, and a bump
 * asks every query to refetch in place (the old keys did that too, with a blank screen in between). Keys still change
 * for anything else in them, like the account, so one person's data never shows for another.
 */
import { hashKey, QueryClient, type QueryKey } from '@tanstack/react-query';
import { isStoreVersion, useSession } from './auth/session';

/** The key without its store-version part, for the query's identity. */
export function withoutStoreVersion(key: QueryKey): QueryKey {
  return key.filter((part) => !isStoreVersion(part));
}

export function createAppQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, refetchOnWindowFocus: false, queryKeyHashFn: (key) => hashKey(withoutStoreVersion(key)) },
    },
  });
  // A store bump means "something changed": refresh what's on screen, keeping what's there until the new data lands.
  useSession.subscribe((state, prev) => {
    if (state.storeVersion !== prev.storeVersion) void client.invalidateQueries();
  });
  return client;
}
