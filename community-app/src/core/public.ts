/**
 * The app's public door for kit modules (KIT-001). A file in community-app/modules/<id>/ may use the app only through
 * this file (`import { ... } from '@/core/public'`); scripts/modules/check-imports.mjs fails the build on any other import
 * of the app's code. Keep it small and stable: adding to it is a change every module may come to rely on, so each export
 * here is reviewed like an API. Never re-export a store or a private helper "just for one module".
 */
import { adminStore, type CommunityModuleId } from './api/adminStore';

// Words, in the member's language. A module's own words are the namespace `mod_<id>` (its i18n/<lang>.json).
export { useT, t, fmtDate, fmtDateTime, fmtNumber } from './i18n';
/** The translation namespace of a module's own words (its i18n folder). */
export const moduleNamespace = (id: string) => `mod_${id}`;

// Who is looking.
export { useViewer } from './auth/useViewer';
export { isSignedIn, isSuperAdmin, canModerate } from './permissions';

// Switches and member levels.
/** Whether a switch is on in the app (its parent and menu group too). The data service checks it again on every call. */
export const isSwitchOn = (id: string): boolean => adminStore.isModuleOn(id as CommunityModuleId);
export { useLevel, levelAllows, levelAccess, type LevelAccess } from './membership/levels';
export type { LevelId, LevelRule, ModuleRoute, ModuleUi } from './modules/kitTypes';

// The data service (the same session, View as and error handling as the rest of the app).
export { call, read, type DataError } from './api/cloudflareClient';
/** A file as the body of a PUT, with upload progress (self-tapes), and the data service's address (for a play link). */
export { sendFile, dataUrl } from './api/cloudflareClient';

// The design system's building blocks.
export { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton } from '@/design-system';
