import { describe, expect, it } from 'vitest';
import { CONFIRM_WORDS_EN, NEWSLETTER_TEXT_EN, renderConfirmEmail, renderNewsletter } from './brevo';
import { confirmWords, newsletterWords } from './newsletterWords';

describe('newsletter in the reader’s language (file 60)', () => {
  it('uses the member’s language, with dates in that language, and English for anything unknown', () => {
    const es = newsletterWords('es');
    const mail = renderNewsletter({ subject: 'Noticias', body: 'Hola', unsubscribeUrl: 'https://x.test/u', kind: 'member', intro: true, text: es.text, locale: es.locale, lang: es.lang,
      cards: [{ kind: 'event', id: 'e1', title: 'Proyección', date: '2026-12-05T23:00:00Z', where: 'Brooklyn', summary: '', url: '/events/e1' } as never] });
    expect(mail.html).toContain('<html lang="es">');
    expect(mail.html).toContain('Recibes esto porque eres miembro del Indie Film Collective.');
    expect(mail.html).toContain('Próximamente');
    expect(mail.html).toMatch(/sáb|vie/);
    expect(mail.text).toContain('Darte de baja: https://x.test/u');
    expect(newsletterWords('de').text).toBe(NEWSLETTER_TEXT_EN);
    expect(newsletterWords(null).lang).toBe('en');
    expect(newsletterWords('pt-BR').text.posts).toBe('Da comunidade');
  });

  it('every language has every word', () => {
    for (const l of ['es', 'fr', 'pt']) {
      expect(Object.keys(newsletterWords(l).text).sort()).toEqual(Object.keys(NEWSLETTER_TEXT_EN).sort());
      expect(Object.keys(confirmWords(l).words).sort()).toEqual(Object.keys(CONFIRM_WORDS_EN).sort());
    }
  });

  it('sends a visitor’s confirm email in the language the site showed them, English otherwise', () => {
    const fr = confirmWords('fr');
    const mail = renderConfirmEmail('https://x.test/c?token=a', fr.words, fr.lang);
    expect(mail.subject).toBe('Confirmez votre inscription à la newsletter de l’Indie Film Collective');
    expect(mail.html).toContain('<html lang="fr">');
    expect(mail.text).toContain('https://x.test/c?token=a');
    expect(renderConfirmEmail('https://x.test/c').subject).toBe('Confirm your sign-up for the Indie Film Collective newsletter');
  });
});
