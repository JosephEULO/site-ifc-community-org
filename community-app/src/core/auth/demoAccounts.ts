/** DEMO ONLY: test accounts for the prototype. Not real authentication. */
export interface DemoAccount {
  id: string;
  label: string;
  description: string;
  memberId: string | null;
}

export const demoAccounts: DemoAccount[] = [
  { id: 'visitor', label: 'Visitor', description: 'Signed out. Public previews only.', memberId: null },
  { id: 'member', label: 'Collective member', description: 'Maya Okafor, free member.', memberId: 'm-maya' },
  { id: 'applicant', label: 'Lab applicant', description: 'Theo Marsh, applied to Indie Film Lab.', memberId: 'm-theo' },
  { id: 'lab', label: 'Lab member', description: 'Rosa Delgado, approved for Indie Film Lab.', memberId: 'm-rosa' },
  { id: 'moderator', label: 'Moderator', description: 'Sam Whitlock, community moderator.', memberId: 'm-sam' },
  { id: 'admin', label: 'Super-admin', description: 'Joseph Eulo, full approval authority.', memberId: 'm-joseph' },
];
