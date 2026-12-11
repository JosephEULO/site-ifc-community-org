import { afterEach, describe, expect, it } from 'vitest';
import { showLanguage } from '@/core/i18n';
import { passwordProblems } from './account';
import { TIERS } from '../membership/tiers';

describe('shared core wording in Spanish', () => {
  afterEach(async () => { await showLanguage('en'); });

  it('words password problems and tiers in Spanish, then English again', async () => {
    await showLanguage('es');
    expect(passwordProblems('abc')).toEqual(['Usa al menos 10 caracteres.', 'Usa letras y números.']);
    const community = TIERS.find((x) => x.id === 'community')!;
    expect(community.name).toBe('Miembro de la comunidad');
    expect(community.price).toBe('Gratis para siempre');
    expect(TIERS.find((x) => x.id === 'filmmaker')!.name).toBe('Filmmaker');

    await showLanguage('en');
    expect(passwordProblems('abc')).toEqual(['Use at least 10 characters.', 'Use both letters and numbers.']);
    expect(community.name).toBe('Community Member');
    expect(TIERS.find((x) => x.id === 'storyteller')!.price).toBe('$9.99/mo');
  });
});
