/**
 * Owner rule (Dec 13, 2026): the word "crew" appears nowhere in the chapter leadership wording members see. This covers the
 * new chapter leadership strings (en): the Leadership block, the notifications for calls and roles, and the two switches'
 * labels and descriptions, plus the Chapter Leadership Agreement. Existing features that use the word (Indie crews, crew
 * calls on the job board) are outside this rule and aren't checked here.
 */
import { describe, expect, it } from 'vitest';
import chapters from '@/locales/en/chapters.json';
import notifications from '@/locales/en/notifications.json';
import admin from '@/locales/en/admin.json';
import agreement from '../../../docs/chapters/leadership-agreement.md?raw';

const strings = (x: unknown): string[] => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);

describe('chapter leadership wording', () => {
  const text = [
    ...strings(chapters.Leadership),
    ...Object.entries(notifications.Text).filter(([k]) => k.startsWith('chapterCall') || k.startsWith('chapterRole')).map(([, v]) => String(v)),
    ...strings(admin.modules.chapter_roles), ...strings(admin.modules.chapter_leadership_calls),
    agreement,
  ];

  it('has no "crew" anywhere', () => {
    expect(text.length).toBeGreaterThan(40);
    expect(text.filter((s) => /crew/i.test(s))).toEqual([]);
  });

  it('uses the owner’s names: Chapter leadership, the Chapter Leadership Agreement, the call copy', () => {
    expect(chapters.Leadership.panelTitle).toBe('Chapter leadership');
    expect(chapters.Leadership.agreementTitle).toBe('Chapter Leadership Agreement');
    expect(chapters.Leadership.callLabel).toBe('{{chapter}} · Chapter leadership');
    expect(chapters.Leadership.callProducer.replace('{{title}}', 'Chapter Producer')).toBe('This chapter is looking for a Chapter Producer — step in?');
  });
});
