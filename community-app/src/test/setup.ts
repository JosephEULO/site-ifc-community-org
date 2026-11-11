import '@testing-library/jest-dom/vitest';
import { beforeEach } from 'vitest';
import { store } from '@/core/api/store';
import { postStore } from '@/core/api/postStore';
import { membershipStore } from '@/core/api/membershipStore';
import { applicationStore } from '@/core/api/applicationStore';
import { adminStore } from '@/core/api/adminStore';
import { mockUploadSettings } from '@/features/media/uploadAdapter';
import { useSession } from '@/core/auth/session';
import { useSettingsStore } from '@/core/settings/settingsStore';

// jsdom does not implement scrolling.
window.scrollTo = () => {};
// jsdom has no object URLs; the mock upload adapter only needs a string.
let blobSeq = 0;
URL.createObjectURL = () => `blob:test/${++blobSeq}`;
URL.revokeObjectURL = () => {};

// Every test starts from the seed data and the default demo account.
beforeEach(() => {
  try { window.localStorage.clear(); } catch { /* ignore */ }
  store.reset();
  useSettingsStore.getState().reset();
  delete document.documentElement.dataset.theme;
  postStore.reset();
  membershipStore.reset();
  applicationStore.reset();
  adminStore.reset();
  mockUploadSettings.failNext = false;
  useSession.setState({ accountId: 'member', joinedMemberId: null, storeVersion: 0 });
});
