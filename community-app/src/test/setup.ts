import '@testing-library/jest-dom/vitest';
import { beforeEach } from 'vitest';
import { store } from '@/core/api/store';
import { useSession } from '@/core/auth/session';

// jsdom does not implement scrolling.
window.scrollTo = () => {};

// Every test starts from the seed data and the default demo account.
beforeEach(() => {
  try { window.localStorage.clear(); } catch { /* ignore */ }
  store.reset();
  useSession.setState({ accountId: 'member', joinedMemberId: null, storeVersion: 0 });
});
