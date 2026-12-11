/**
 * The fixed choices of casting calls, jobs, films and chat reports, in the language on screen (Languages module).
 * The English names live in @/core/collab (and are what's saved); screens show them through these, by key, falling
 * back to the English name for anything not in the files (a department saved under an older name, say).
 */
import {
  APPLICATION_LABELS, AUDIENCE_LABELS, AUDITION_LABELS, EXPERIENCE_LABELS, PAY_TYPE_LABELS, PRODUCTION_LABELS, ROLE_KIND_LABELS, UNION_LABELS,
  type ApplicationStatus, type AuditionType, type CastingRoleKind, type Experience, type FilmAudience, type PayType, type ProductionType, type UnionStatus,
} from '@/core/collab';
import { GUIDE_CHAT_NOTES, GUIDE_CHAT_PERSON } from '@/core/guide';
import { reportReasonLabel } from '@/core/moderation/reports';
import { useT } from '@/core/i18n';

/** A key made from a saved English name: "Lighting & Grip" becomes "LightingGrip". */
export const labelKey = (s: string) => s.replace(/[^A-Za-z0-9]/g, '');

export type GuideNoteStatus = keyof typeof GUIDE_CHAT_NOTES;

export function useCollabLabels() {
  const { t } = useT('collab');
  return {
    t,
    union: (v: UnionStatus) => t(`Labels.union.${v}`, { defaultValue: UNION_LABELS[v] }),
    roleKind: (v: CastingRoleKind) => t(`Labels.roleKind.${v}`, { defaultValue: ROLE_KIND_LABELS[v] }),
    production: (v: ProductionType) => t(`Labels.production.${v}`, { defaultValue: PRODUCTION_LABELS[v] }),
    audition: (v: AuditionType) => t(`Labels.audition.${v}`, { defaultValue: AUDITION_LABELS[v] }),
    experience: (v: Experience) => t(`Labels.experience.${v}`, { defaultValue: EXPERIENCE_LABELS[v] }),
    payType: (v: PayType) => t(`Labels.payType.${v}`, { defaultValue: PAY_TYPE_LABELS[v] }),
    application: (v: ApplicationStatus) => t(`Labels.application.${v}`, { defaultValue: APPLICATION_LABELS[v] }),
    audience: (v: FilmAudience) => t(`Labels.audience.${v}`, { defaultValue: AUDIENCE_LABELS[v] }),
    department: (d: string) => t(`Labels.department.${labelKey(d)}`, { defaultValue: d }),
    reportReason: (id: string) => t(`Labels.reportReason.${labelKey(id)}`, { defaultValue: reportReasonLabel(id) }),
    /** Why a guide didn't answer, then where to reach a person. */
    guideNote: (status: GuideNoteStatus) => `${t(`Labels.guideNote.${status}`, { defaultValue: GUIDE_CHAT_NOTES[status] })} ${t('Labels.guideNote.person', { defaultValue: GUIDE_CHAT_PERSON })}`,
  };
}
