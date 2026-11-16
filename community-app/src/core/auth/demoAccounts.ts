/** DEMO ONLY: test accounts for the prototype. Not real authentication. Labels follow the language on screen. */
import { t } from '@/core/i18n';

export interface DemoAccount {
  id: string;
  label: string;
  description: string;
  memberId: string | null;
}

/** The demo people's names stay as they are; the rest of each line is worded from core.json (DemoAccounts). */
const DEMO: { id: string; name: string | null; memberId: string | null }[] = [
  { id: 'visitor', name: null, memberId: null },
  { id: 'member', name: 'Maya Okafor', memberId: 'm-maya' },
  { id: 'applicant', name: 'Theo Marsh', memberId: 'm-theo' },
  { id: 'lab', name: 'Rosa Delgado', memberId: 'm-rosa' },
  { id: 'moderator', name: 'Sam Whitlock', memberId: 'm-sam' },
  { id: 'admin', name: 'Joseph Eulo', memberId: 'm-joseph' },
];

export const demoAccounts: DemoAccount[] = DEMO.map(({ id, name, memberId }) => ({
  id,
  memberId,
  get label() { return t(`core:DemoAccounts.${id}.label`); },
  get description() { return t(`core:DemoAccounts.${id}.description`, { name }); },
}));
