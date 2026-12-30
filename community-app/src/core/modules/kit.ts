/**
 * The kit modules (community-app/modules/<id>/module.json, KIT-001), as the rest of the app reads them. The generated list
 * keeps each id as a literal (so CommunityModuleId includes them); everything else reads them through KIT_MANIFESTS.
 */
import { MANIFEST_MODULES } from './manifests.generated';
import type { KitManifest } from './kitTypes';

export type KitModuleId = (typeof MANIFEST_MODULES)[number]['id'];
export const KIT_MANIFESTS = MANIFEST_MODULES as readonly KitManifest[] as readonly (KitManifest & { id: KitModuleId })[];
/** Kit modules in this build: a test-only sample only while the tests run. */
export const KIT_IN_BUILD = KIT_MANIFESTS.filter((m) => !m.sample || import.meta.env.MODE === 'test');
/** The member-level rule a kit module's module.json gives (the owner can change it: module_access). */
export const kitManifest = (id: string) => KIT_MANIFESTS.find((m) => m.id === id) ?? null;
