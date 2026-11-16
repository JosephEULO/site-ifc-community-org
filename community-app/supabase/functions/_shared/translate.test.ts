import { describe, expect, it, vi } from 'vitest';
import { detectLanguage, estimateTokens, isTranslatable, splitForTranslation, translateText, workersAiTranslator } from './translate';

describe('translate (shared)', () => {
  it('tells the four languages apart and gives up on short or unclear text', () => {
    expect(detectLanguage('Busco una directora de fotografía para un cortometraje, ¿alguien?')).toBe('es');
    expect(detectLanguage('Nous cherchons une équipe pour un tournage à Paris, merci !')).toBe('fr');
    expect(detectLanguage('Procuro uma equipe para uma filmagem em São Paulo, obrigado!')).toBe('pt');
    expect(detectLanguage('Looking for a gaffer for a two-day shoot in Queens, anyone free?')).toBe('en');
    expect(detectLanguage('Wow!')).toBeNull();
    expect(detectLanguage('@maya #film https://example.com')).toBeNull();
  });

  it('keeps mentions, links, hashtags, code and list markers exactly as written', () => {
    const parts = splitForTranslation('- Hola @maya-okafor, mira https://ex.com/a y #cortos\n> `npm i`');
    const kept = parts.filter((p) => !p.translate).map((p) => p.text).join('|');
    expect(kept).toContain('@maya-okafor');
    expect(kept).toContain('https://ex.com/a');
    expect(kept).toContain('#cortos');
    expect(kept).toContain('`npm i`');
    expect(kept.startsWith('- ')).toBe(true);
    expect(parts.map((p) => p.text).join('')).toBe('- Hola @maya-okafor, mira https://ex.com/a y #cortos\n> `npm i`');
  });

  it('translates only the words and puts the text back together', async () => {
    const fake = vi.fn(async (t: string) => `[${t}]`);
    const out = await translateText('Hola @maya, mira [mi reel](https://ex.com/r)\n- gracias', 'es', 'en', fake);
    expect(out).toBe('[Hola] @maya[, mira [mi reel]](https://ex.com/r)\n- [gracias]');
    expect(await translateText('Same', 'en', 'en', fake)).toBe('Same');
  });

  it('keeps plain names as written: members’ display names, and capitalised names that do not start a sentence', async () => {
    const fake = vi.fn(async (t: string) => `[${t}]`);
    const kept = (text: string, names: string[] = []) => splitForTranslation(text, names).filter((p) => !p.translate).map((p) => p.text);
    expect(kept('Gracias Luis por el plano', ['Luis Ferreira', 'Luis'])).toEqual(['Luis']);
    expect(kept('Rodamos con Maya Okafor en São Paulo el sábado.')).toEqual(['Maya Okafor', 'São Paulo']);
    // A sentence's own first word is not a name: "Gracias" is translated, "Maya Okafor" is not.
    expect(kept('Gracias Maya Okafor.')).toEqual(['Maya Okafor.']);
    expect(kept('Buen trabajo. Nos vemos pronto')).toEqual([]);
    expect(kept('Hola Amara', ['Amara'])).toEqual(['Amara']);
    expect(await translateText('Gracias Luis, nos vemos', 'es', 'en', fake, ['Luis'])).toBe('[Gracias] Luis[, nos vemos]');
    expect(splitForTranslation('Gracias Luis por el plano', ['Luis']).map((p) => p.text).join('')).toBe('Gracias Luis por el plano');
  });

  it('calls Workers AI through the binding, or the REST API, or says it is not set up', async () => {
    const run = vi.fn(async () => ({ translated_text: 'Hello' }));
    expect(await workersAiTranslator({ binding: { run } })!('Hola', 'es', 'en')).toBe('Hello');
    expect(run).toHaveBeenCalledWith('@cf/meta/m2m100-1.2b', { text: 'Hola', source_lang: 'es', target_lang: 'en' });
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ result: { translated_text: 'Bonjour' } }), { status: 200 }));
    expect(await workersAiTranslator({ accountId: 'acc', token: 'tok', fetchImpl: fetchImpl as unknown as typeof fetch })!('Hello', 'en', 'fr')).toBe('Bonjour');
    expect(workersAiTranslator({})).toBeNull();
    const down = vi.fn(async () => new Response('no', { status: 429 }));
    await expect(workersAiTranslator({ accountId: 'a', token: 't', fetchImpl: down as unknown as typeof fetch })!('x', 'en', 'fr')).rejects.toThrow('429');
  });

  it('knows what can be translated and roughly what it costs', () => {
    expect(isTranslatable('post', 'body')).toBe(true);
    expect(isTranslatable('event', 'description')).toBe(true);
    expect(isTranslatable('post', 'author_id')).toBe(false);
    expect(isTranslatable('wallet', 'body')).toBe(false);
    expect(estimateTokens('a'.repeat(350))).toBe(100);
  });
});
