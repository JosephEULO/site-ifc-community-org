/**
 * Indie Film Lab application rules, shared by the form and the mock API (and the Phase 2 server).
 *
 * DRAFT: the questions, interest options and the re-apply policy below are placeholders written
 * for the prototype. They need Joseph's sign-off before launch (spec 02, "Open decisions").
 */
import { z } from 'zod';
import { normalizeRichText, richTextLength } from '../richtext';
import type { LabAnswers } from '../types';

export const LAB_QUESTIONS_ARE_DRAFT = true;

/**
 * DRAFT policy: a declined applicant cannot re-apply from the app in the prototype.
 * A request for more information always lets the applicant update and resubmit.
 */
export const ALLOW_REAPPLY_AFTER_DECLINE = false;

export const LAB_INTERESTS = [
  'Workshops',
  'Monthly challenges',
  'Rough Cuts screenings',
  'Collaborating on projects',
  'Member resources',
] as const;

export interface LabQuestion {
  id: keyof LabAnswers;
  label: string;
  hint?: string;
  type: 'longText' | 'url' | 'choices' | 'agreement';
  required: boolean;
  max?: number;
}

export const LONG_MIN = 40;
export const LONG_MAX = 1500;

export const labQuestions: LabQuestion[] = [
  { id: 'background', type: 'longText', required: true, max: LONG_MAX, label: 'Tell us about your filmmaking so far.', hint: 'Projects, roles, training, or simply what got you started. Every level is welcome.' },
  { id: 'goals', type: 'longText', required: true, max: LONG_MAX, label: 'What do you want to make or learn in the Lab over the next six months?' },
  { id: 'workLink', type: 'url', required: false, label: 'A link to your work (optional)', hint: 'A reel, short, portfolio or social page. Starts with https://' },
  { id: 'feedback', type: 'longText', required: true, max: LONG_MAX, label: 'How do you like to give and receive feedback on creative work?', hint: 'Indie Film Lab runs on honest, kind notes, especially at Rough Cuts screenings.' },
  { id: 'interests', type: 'choices', required: true, label: 'Which parts of the Lab interest you most?', hint: 'Pick at least one.' },
  { id: 'agreement', type: 'agreement', required: true, label: 'I will treat fellow Lab members with respect and keep shared work and feedback inside the Lab.' },
];

const longText = (what: string) =>
  z.string()
    .refine((v) => richTextLength(v) >= LONG_MIN, `Write at least ${LONG_MIN} characters about ${what}.`)
    .refine((v) => richTextLength(v) <= LONG_MAX && v.length <= LONG_MAX * 3, `Keep this under ${LONG_MAX} characters.`);

export const labAnswersSchema = z.object({
  background: longText('your filmmaking'),
  goals: longText('your goals'),
  workLink: z.string().trim().max(300).refine((v) => v === '' || /^https:\/\/[^\s/]+\.[^\s]+$/.test(v), 'Enter a full link that starts with https://'),
  feedback: longText('how you handle feedback'),
  interests: z.array(z.enum(LAB_INTERESTS)).min(1, 'Pick at least one part of the Lab.'),
  agreement: z.literal(true, 'Please agree before you submit.'),
});

export const emptyLabAnswers = (): LabAnswers => ({ background: '', goals: '', workLink: '', feedback: '', interests: [], agreement: false });

/** Field-by-field errors, empty when the answers are valid. */
export function validateLabAnswers(answers: LabAnswers): Partial<Record<keyof LabAnswers, string>> {
  const result = labAnswersSchema.safeParse(answers);
  if (result.success) return {};
  const errors: Partial<Record<keyof LabAnswers, string>> = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0] as keyof LabAnswers | undefined;
    if (key && !errors[key]) errors[key] = issue.message;
  }
  return errors;
}

/** Trimmed copy of the answers, as stored. */
export function normalizeLabAnswers(a: LabAnswers): LabAnswers {
  return { ...a, background: normalizeRichText(a.background), goals: normalizeRichText(a.goals), workLink: a.workLink.trim(), feedback: normalizeRichText(a.feedback), interests: [...new Set(a.interests)] };
}

export const MAX_REVIEW_NOTE = 1000;
