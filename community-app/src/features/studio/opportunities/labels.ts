/**
 * The Casting Calls and Job Board words that come from core/collab's label lists, in the language on screen
 * (Languages module). The data keeps its keys; the English lists stay the fallback. Call these while rendering a
 * component that uses useT, so they follow the language.
 */
import {
  APPLICATION_LABELS, AUDITION_LABELS, daysLeft, EXPERIENCE_LABELS, PAY_TYPE_LABELS, PRODUCTION_LABELS, ROLE_KIND_LABELS, UNION_LABELS,
  type ApplicationStatus, type AuditionType, type CastingRoleKind, type Experience, type PayType, type ProductionType, type UnionStatus,
} from '@/core/collab';
import { t } from '@/core/i18n';

const NS = 'studioOpportunities:labels';

export const unionText = (k: UnionStatus) => t(`${NS}.union.${k}`, { defaultValue: UNION_LABELS[k] });
export const productionText = (k: ProductionType) => t(`${NS}.production.${k}`, { defaultValue: PRODUCTION_LABELS[k] });
export const roleKindText = (k: CastingRoleKind) => t(`${NS}.roleKind.${k}`, { defaultValue: ROLE_KIND_LABELS[k] });
export const auditionText = (k: AuditionType) => t(`${NS}.audition.${k}`, { defaultValue: AUDITION_LABELS[k] });
export const experienceText = (k: Experience) => t(`${NS}.experience.${k}`, { defaultValue: EXPERIENCE_LABELS[k] });
export const payTypeText = (k: PayType) => t(`${NS}.payType.${k}`, { defaultValue: PAY_TYPE_LABELS[k] });
export const applicationText = (k: ApplicationStatus) => t(`${NS}.application.${k}`, { defaultValue: APPLICATION_LABELS[k] });
export const jobKindText = (k: 'gig' | 'crew_call') => t(`${NS}.jobKind.${k}`);

const DEPT_KEYS: Record<string, string> = {
  Directing: 'directing', Producing: 'producing', Writing: 'writing', Production: 'production', Camera: 'camera', 'Lighting & Grip': 'lightingGrip',
  Sound: 'sound', 'Art Department': 'art', 'Hair & Makeup': 'hairMakeup', Wardrobe: 'wardrobe', 'Hair, Makeup & Wardrobe': 'hmw', 'Post-production': 'post', 'VFX & Animation': 'vfx', Acting: 'acting', Other: 'other',
};

/** A job's department in the language on screen; one a member typed that isn't on the list stays as written. */
export function deptText(d: string): string {
  const key = DEPT_KEYS[d];
  return key ? t(`${NS}.dept.${key}`) : d;
}

/** "Closes today", "1 day left", "5 days left" (two weeks or less), as core/collab's deadlineLabel counts it. */
export function deadlineText(applyBy: string | null): string | null {
  const d = daysLeft(applyBy);
  if (d === null || d < 0 || d > 14) return null;
  return d === 0 ? t(`${NS}.closesToday`) : t(`${NS}.daysLeft`, { count: d });
}
