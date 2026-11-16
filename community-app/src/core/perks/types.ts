/** Member perks (Joey's build queue, 2026-11-16): discounts and members-only screenings the team lists for members. */

import { t } from '@/core/i18n';
export type PerkKind = 'local_business' | 'gear' | 'screening' | 'software' | 'other';
export const PERK_KINDS: { id: PerkKind; label: string; plural: string }[] = [
  { id: 'local_business', label: 'Local business', plural: 'Local businesses' },
  { id: 'gear', label: 'Gear', plural: 'Gear' },
  { id: 'screening', label: 'Screening', plural: 'Screenings' },
  { id: 'software', label: 'Software', plural: 'Software' },
  { id: 'other', label: 'Other', plural: 'Other' },
];
export const perkKindLabel = (k: PerkKind) => PERK_KINDS.find((x) => x.id === k)?.label ?? 'Perk';

export interface PerksAccess {
  on: boolean;
  /** Signed-in members while it's on; the Super Admin always. */
  visible: boolean;
  /** Moderators (while on) and the Super Admin add and edit perks. */
  staff: boolean;
  superAdmin: boolean;
}

export interface Perk {
  id: string;
  title: string;
  partner: string;
  kind: PerkKind;
  description: string;
  code: string;
  link: string;
  location: string;
  /** YYYY-MM-DD, the last day it can be used. */
  expiresOn: string | null;
  published: boolean;
  createdAt: string;
}

export type PerkDraft = Omit<Perk, 'id' | 'createdAt'>;

export const emptyPerk = (): PerkDraft => ({ title: '', partner: '', kind: 'local_business', description: '', code: '', link: '', location: '', expiresOn: null, published: true });

/** Same limits as the database (20261116234000_member_perks.sql). */
export function perkProblems(p: PerkDraft): string[] {
  const out: string[] = [];
  const len = p.title.trim().length;
  if (len < 3 || len > 120) out.push(t('core:Perks.title'));
  const n = p.partner.trim().length;
  if (n < 2 || n > 120) out.push(t('core:Perks.partner'));
  if (p.description.length > 2000) out.push(t('core:Perks.description'));
  const code = p.code.trim();
  const link = p.link.trim();
  if (!code && !link) out.push(t('core:Perks.codeOrLink'));
  if (code.length > 60) out.push(t('core:Perks.code'));
  if (link && (!/^https?:\/\/\S+$/.test(link) || link.length > 500)) out.push(t('core:Perks.link'));
  if (p.location.length > 120) out.push(t('core:Perks.location'));
  if (p.expiresOn !== null && !/^\d{4}-\d{2}-\d{2}$/.test(p.expiresOn)) out.push(t('core:Perks.expires'));
  return out;
}

/** Today in the viewer's time zone, as YYYY-MM-DD. */
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const isExpired = (p: Pick<Perk, 'expiresOn'>) => p.expiresOn !== null && p.expiresOn < todayIso();
