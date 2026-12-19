/** Emails in the recipient's language (data.lang): Spanish, French and Portuguese, with English for anything else. */
import { describe, expect, it } from 'vitest';
import { renderEmail, type EmailTemplate } from './email';
import { emailLang, EMAIL_LANGS, emailWords } from './emailWords';

const SITE = 'https://community.example.test';
const ALL: EmailTemplate[] = ['lab_received', 'lab_info_requested', 'lab_approved', 'lab_declined', 'trial_ending', 'payment_failed', 'member_invite', 'bug_report', 'support_person', 'health_alert', 'weekly_digest', 'guide_welcome', 'guide_checkin', 'guide_note'];

describe('email languages', () => {
  it('a Spanish member gets the Lab approval in Spanish, with links and dates intact', () => {
    const e = renderEmail('lab_approved', { firstName: 'Lucía', lang: 'es', message: 'Bienvenida.' }, { siteUrl: SITE });
    expect(e.subject).toBe('Ya estás dentro: te damos la bienvenida a Indie Film Lab');
    expect(e.text).toMatch(/^Hola, Lucía:/);
    expect(e.text).toContain(`Pasa: ${SITE}/lab`);
    expect(e.text).toContain('Bienvenida.');
    expect(e.text).toContain('Joseph Eulo\nIndie Film Lab');
    expect(e.text).toContain('no se pueden desactivar');
    expect(e.html).toContain(`<a href="${SITE}/lab">`);
    const trial = renderEmail('trial_ending', { firstName: 'Lucía', lang: 'es-MX', tier: 'talent', trialEnd: '2026-11-20T15:00:00Z' }, { siteUrl: SITE });
    expect(trial.text).toContain('Tu prueba gratuita de Collective+ Talent termina el viernes, 20 de noviembre.');
  });

  it('guide emails keep their AI label in every language', () => {
    for (const lang of EMAIL_LANGS) {
      const w = emailWords(lang);
      const e = renderEmail('guide_note', { lang, guideName: 'Reel Guide', message: 'Hola.' }, { siteUrl: SITE });
      expect(e.text).toContain(`Reel Guide${w.guide.aiTag}`);
      expect(e.text).toContain(w.guideFooter);
      expect(w.guideFooter).toMatch(/\b(AI|IA)\b/);
      const plain = renderEmail('guide_note', { lang, guideName: 'Reel Guide', guideAiTag: false, message: 'Hola.' }, { siteUrl: SITE });
      expect(plain.text).not.toContain(w.guide.aiTag);
    }
    expect(renderEmail('guide_welcome', { lang: 'fr', message: 'Bonjour.' }, { siteUrl: SITE }).text).toContain('Guide de la communauté (IA)');
  });

  it('unknown or missing languages are English, and every template renders in every language', () => {
    expect(emailLang('de')).toBe('en');
    expect(emailLang(null)).toBe('en');
    expect(emailLang('PT_br')).toBe('pt');
    const en = renderEmail('lab_received', { firstName: 'Theo' }, { siteUrl: SITE });
    expect(renderEmail('lab_received', { firstName: 'Theo', lang: 'de' }, { siteUrl: SITE })).toEqual(en);
    for (const lang of EMAIL_LANGS) for (const t of ALL) {
      const e = renderEmail(t, { lang, firstName: 'Sam' }, { siteUrl: SITE });
      expect(e.subject.length).toBeGreaterThan(5);
      expect(e.text).not.toMatch(/undefined|null/);
      if (lang !== 'en') expect(e.subject).not.toBe(renderEmail(t, { firstName: 'Sam' }, { siteUrl: SITE }).subject);
    }
  });
});
