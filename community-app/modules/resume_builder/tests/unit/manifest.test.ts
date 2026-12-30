/** resume_builder's manifest and its page (worker/render.js): only chosen fields, escaped, sized for Letter and A4. */
import { describe, expect, it } from 'vitest';
import manifest from '../../module.json';
import { DEFAULT_SECTIONS, renderResume, resumeOf, safeImage, wordsFor } from '../../worker/render.js';

describe('resume_builder manifest', () => {
  it('starts off under Members, for Talent, Creator and Studio, with its table and block', () => {
    expect(manifest.defaultOn).toBe(false);
    expect(manifest.kind).toBe('feature');
    expect(manifest.parent).toBe('members');
    expect(manifest.group).toBe('people');
    expect(manifest.level).toEqual({ pick: ['talent', 'creator', 'studio'], below: 'view' });
    expect(manifest.tables).toEqual(['resume_settings']);
    expect(manifest.migrations.block).toEqual([270, 279]);
  });
});

const profile = {
  display_name: 'Rosa <Vega>', pronouns: 'she/her', title: 'Actor', location: 'Newark, NJ',
  avatar: { url: 'https://img.example.test/rosa.webp' }, skills: ['Steadicam'],
  portfolio: {
    'acting-credits': [{ id: 'a', values: { title: 'Ferry at Dawn', role: 'Ana', year: '2026', note: 'Dir. M. Okafor' } }],
    'special-skills': [{ id: 's', values: { item: 'Stage combat' } }],
    equipment: [{ id: 'e', values: { item: 'Sony FX3' } }],
  },
};
const settings = (over = {}) => ({
  layout: 'actor', sections: DEFAULT_SECTIONS.actor, training: [{ what: 'Meisner', where: 'HB Studio', year: '2024' }],
  contact_email: '', contact_phone: '', website: '', show_location: false, show_headshot: true, paper: 'letter', ...over,
});
const words = wordsFor('en');

describe('the résumé', () => {
  it('shows only what the member chose, and no contact details or location by default', () => {
    const r = resumeOf(profile, settings(), words);
    expect(r.sections.map((s) => s.id)).toEqual(['acting-credits', 'training', 'special-skills']);
    expect(r.contact).toEqual([]);
    expect(r.headshot).toBe('https://img.example.test/rosa.webp');
    const html = renderResume(r, { paper: 'letter', words });
    expect(html).not.toContain('Newark');
    expect(html).not.toContain('Sony FX3');
    expect(html).not.toContain('Steadicam');
  });

  it('adds the contact details the member typed and the location when ticked', () => {
    const r = resumeOf(profile, settings({ contact_email: 'rosa@example.test', show_location: true }), words);
    expect(r.contact).toEqual(['Newark, NJ', 'rosa@example.test']);
  });

  it('builds the crew layout from crew sections', () => {
    const r = resumeOf(profile, settings({ layout: 'crew', sections: DEFAULT_SECTIONS.crew, training: [] }), words);
    expect(r.sections.map((s) => s.id)).toEqual(['skills', 'equipment']);
  });

  it('escapes everything from the member and drops an unsafe picture', () => {
    const html = renderResume(resumeOf(profile, settings(), words), { paper: 'letter', words });
    expect(html).toContain('Rosa &lt;Vega&gt;');
    expect(html).not.toContain('<Vega>');
    expect(safeImage('javascript:alert(1)')).toBeNull();
    expect(safeImage('https://x.test/a.png" onerror="x')).toBeNull();
  });

  it('is sized for US Letter and for A4 when printed', () => {
    const r = resumeOf(profile, settings(), words);
    expect(renderResume(r, { paper: 'letter', words })).toContain('@page{size:letter;');
    expect(renderResume(r, { paper: 'a4', words })).toContain('@page{size:A4;');
  });

  it('prints in the member’s language', () => {
    const es = wordsFor('es');
    expect(renderResume(resumeOf(profile, settings(), es), { paper: 'a4', lang: 'es', words: es })).toContain('Créditos de actuación');
  });
});

describe('paper sizes', () => {
  it('ignores a paper name that isn’t one of the two', () => {
    const r = resumeOf(profile, settings(), words);
    expect(renderResume(r, { paper: 'constructor', words })).toContain('@page{size:letter;');
    const withShot = resumeOf({ ...profile, avatar: { url: 'https://img.example.test/r.webp' } }, settings(), words);
    expect(renderResume(withShot, { paper: 'letter', words })).toContain('referrerpolicy="no-referrer"');
  });
});
