/**
 * Words for community lists that live in core/community as English constants (availability, travel, union,
 * experience, resource categories, Discover's built-in section titles). Translated when shown (Languages module).
 */
import { t } from '@/core/i18n';
import {
  AVAILABILITY_LABEL, DEFAULT_DISCOVERY, EXPERIENCE_LABEL, RESOURCE_CATEGORIES, TRAVEL_LABEL, UNION_LABEL,
  type Availability, type DiscoverySection, type Experience, type Travel, type UnionStatus,
} from '@/core/community';

export const availabilityText = (a: Availability) => t(`community:labels.availability.${a}`, { defaultValue: AVAILABILITY_LABEL[a] });
export const travelText = (x: Travel) => t(`community:labels.travel.${x}`, { defaultValue: TRAVEL_LABEL[x] });
export const unionText = (u: UnionStatus) => t(`community:labels.union.${u}`, { defaultValue: UNION_LABEL[u] });
export const experienceText = (x: Experience) => t(`community:labels.experience.${x}`, { defaultValue: EXPERIENCE_LABEL[x] });

/** A resource category's name; one the staff added later shows as typed. */
export function resourceCategoryText(id: string): string {
  const label = RESOURCE_CATEGORIES.find((c) => c.id === id)?.label;
  if (!label) return t('community:labels.resource');
  return t(`community:labels.resourceCategories.${id}`, { defaultValue: label });
}

/** A Discover section's title: translated while it is the built-in title, otherwise as the Super Admin renamed it. */
export function discoverySectionTitle(s: Pick<DiscoverySection, 'id' | 'title'>): string {
  const built = DEFAULT_DISCOVERY.find((d) => d.id === s.id);
  if (!built || built.title !== s.title) return s.title;
  return t(`community:labels.discoverySections.${s.id}`, { defaultValue: s.title });
}

/** A post's kind as a word ("Question", "Poll"). */
export const postKindText = (kind: string) => t(`community:labels.postKinds.${kind}`, { defaultValue: `${kind[0]!.toUpperCase()}${kind.slice(1)}` });
