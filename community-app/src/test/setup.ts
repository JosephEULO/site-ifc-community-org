import '@testing-library/jest-dom/vitest';
import { resetDemoDirectory } from '@/core/directory/mockDirectoryStore';
import { resetDemoSpacesDir } from '@/core/spacesDir/mockStore';
import { resetDemoProjectsDir } from '@/core/projectsDir/mockStore';
import { resetDemoPlaces } from '@/core/location/mockLocation';
import { resetDemoEventsDir } from '@/core/eventsDir/mockStore';
import { resetDemoOnboarding as resetDemoSignups } from '@/core/onboardingSignups/mockOnboarding';
import { resetDemoBadges } from '@/core/badges/mockBadges';
import { resetDemoFrontSite } from '@/core/frontSite/mockFrontSite';
import { resetDemoChapters } from '@/core/chapters/mockChapters';
import { resetDemoCrews } from '@/core/crews/mock';
import { beforeEach } from 'vitest';
import { store } from '@/core/api/store';
import { postStore } from '@/core/api/postStore';
import { eventStore } from '@/core/api/eventStore';
import { projectStore } from '@/core/api/projectStore';
import { resetTierOverrides } from '@/core/membership/tiers';
import { membershipStore } from '@/core/api/membershipStore';
import { applicationStore } from '@/core/api/applicationStore';
import { adminStore } from '@/core/api/adminStore';
import { communityStore } from '@/core/api/communityStore';
import { emailOutbox } from '@/core/email/labEmails';
import { mockUploadSettings } from '@/features/media/uploadAdapter';
import { STORE_VERSION_BASE, useSession } from '@/core/auth/session';
import { useSettingsStore } from '@/core/settings/settingsStore';
import { resetDemoOnboarding } from '@/core/api/mockApi';
import { resetDemoBilling } from '@/core/billing/mockBilling';
import { resetDemoOperations } from '@/core/operations/mockOperations';
import { resetDemoCommunity } from '@/core/community/mockCommunity';
import { resetDemoCollab } from '@/core/collab/mockCollab';
import { resetRoomFeatures } from '@/core/roomFeatures';
import { trashedStore } from '@/core/api/trashedStore';
import { useChatDock } from '@/features/support/ChatDock';
import { useLayoutStore } from '@/core/layout';
import { i18next } from '@/core/i18n';
import { resetDemoLanguages } from '@/core/languages';
import { resetDemoThemes, useThemeChoiceStore } from '@/core/themes';

// jsdom does not implement scrolling.
window.scrollTo = () => {};
// jsdom has no object URLs; the mock upload adapter only needs a string.
let blobSeq = 0;
URL.createObjectURL = () => `blob:test/${++blobSeq}`;
URL.revokeObjectURL = () => {};

// jsdom has no layout; the rich text editor (ProseMirror) asks for rectangles and hit tests.
const emptyRect = () => ({ x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect;
const emptyList = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
if (!Range.prototype.getClientRects) Range.prototype.getClientRects = emptyList;
if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = emptyRect;
if (!(Element.prototype as Partial<Element>).getClientRects) Element.prototype.getClientRects = emptyList;
const nodeProto = Node.prototype as unknown as { getClientRects?: () => DOMRectList; getBoundingClientRect?: () => DOMRect };
if (!nodeProto.getClientRects) nodeProto.getClientRects = emptyList;
if (!nodeProto.getBoundingClientRect) nodeProto.getBoundingClientRect = emptyRect;

// Every test starts from the seed data and the default demo account.
beforeEach(async () => {
  try { window.localStorage.clear(); } catch { /* ignore */ }
  // Tests read the English wording; language tests switch it themselves.
  if (i18next.language !== 'en') await i18next.changeLanguage('en');
  resetDemoLanguages();
  store.reset();
  useSettingsStore.getState().reset();
  // Most tests were written against the classic layout; calm-layout tests switch it on themselves.
  useLayoutStore.setState({ choice: 'classic', openGroups: {} });
  resetDemoOnboarding();
  resetDemoDirectory();
  resetDemoSpacesDir();
  resetDemoProjectsDir();
  resetDemoPlaces();
  resetDemoEventsDir();
  resetDemoSignups();
  resetDemoBadges();
  resetDemoFrontSite();
  resetDemoChapters();
  resetDemoCrews();
  delete document.documentElement.dataset.theme;
  // Member themes (THEMES-001): no theme chosen, and none of its colours left on <html>.
  useThemeChoiceStore.getState().reset();
  resetDemoThemes();
  delete document.documentElement.dataset.palette;
  document.documentElement.removeAttribute('style');
  postStore.reset();
  eventStore.reset();
  projectStore.reset();
  resetTierOverrides();
  resetDemoBilling();
  resetDemoOperations();
  trashedStore.reset();
  useChatDock.setState({ open: false, tab: 'lounge', chatId: null, conversationId: null });
  membershipStore.reset();
  applicationStore.reset();
  adminStore.reset();
  communityStore.reset();
  resetDemoCommunity();
  resetDemoCollab();
  resetRoomFeatures();
  emailOutbox.reset();
  mockUploadSettings.failNext = false;
  useSession.setState({ accountId: 'member', joinedMemberId: null, storeVersion: STORE_VERSION_BASE });
});
