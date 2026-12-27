/** The wording editor's checks (EMAILSEND-002): the same rules as the data service's emailWording.js. */
import { describe, expect, it } from 'vitest';
import { BUILT_IN_WORDING, builtInWording, drawLinks, fillWording, sameWording, validateWording, type Wording } from './wording';

const B = builtInWording('1');
const codes = (w: Partial<Wording> & { blocks?: Wording['blocks'] }) =>
  validateWording('1', { subject: w.subject ?? B.subject, blocks: { ...B.blocks, ...(w.blocks ?? {}) } })
    .map((p) => `${p.field}:${p.code}${p.placeholder ? `:${p.placeholder}` : ''}`);

describe('wording checks', () => {
  it('the built-in words pass, and only email 1 has words to edit', () => {
    expect(validateWording('1', B)).toEqual([]);
    expect(validateWording('2', B)).toEqual([{ field: 'email', code: 'not_editable' }]);
    expect(Object.keys(BUILT_IN_WORDING)).toEqual(['1']);
  });
  it('names every kind of mistake', () => {
    expect(codes({ subject: ' ' })).toEqual(['subject:missing']);
    expect(codes({ subject: 'x'.repeat(151) })).toEqual(['subject:too_long']);
    expect(codes({ subject: 'One\ntwo' })).toEqual(['subject:new_line']);
    expect(codes({ blocks: { body: 'One\ntwo' } })).toEqual([]);
    expect(codes({ blocks: { button: 'Go\u200b' } })).toEqual(['button:bad_characters']);
    expect(codes({ blocks: { body: 'See https://example.test' } })).toEqual(['body:link']);
    expect(codes({ blocks: { body: 'Visit www.example.test' } })).toEqual(['body:link']);
    expect(codes({ blocks: { body: 'Dear {{last_name}}' } })).toEqual(['body:unknown_placeholder:last_name']);
    expect(codes({ blocks: { button: 'Join, {{first_name}}' } })).toEqual(['button:unknown_placeholder:first_name']);
    expect(codes({ blocks: { body: 'Dear {first_name}' } })).toEqual(['body:broken_placeholder']);
    expect(codes({ blocks: { greeting: 'Hello,' } })).toEqual(['greeting:required_placeholder:first_name']);
    expect(codes({ blocks: { small: 'The link lasts a month.' } })).toEqual(['small:required_placeholder:link_days']);
  });
  it('fills placeholders; a missing first name takes its space with it', () => {
    expect(fillWording(B, { firstName: 'Nia' }).blocks.greeting).toBe('Hi Nia,');
    expect(fillWording(B, { firstName: '' }).blocks.greeting).toBe('Hi,');
    expect(fillWording(B).blocks.small).toMatch(/^The link works for 30 days\./);
    expect(fillWording({ subject: '{{first_name}}, welcome', blocks: {} }, { firstName: '' }).subject).toBe(', welcome');
  });
  it('knows when nothing changed (spaces at the ends do not count)', () => {
    expect(sameWording(B, { ...B, subject: ` ${B.subject} ` })).toBe(true);
    expect(sameWording(B, { ...B, blocks: { ...B.blocks, button: 'Join' } })).toBe(false);
  });
  it('link placeholders (INVITE-010) work in the body only and show their own words', () => {
    expect(codes({ blocks: { body: 'Say hello in our {{whatsapp_link}} and read our {{kindness_code_link}}.' } })).toEqual([]);
    expect(codes({ blocks: { button: '{{whatsapp_link}}' } })).toEqual(['button:unknown_placeholder:whatsapp_link']);
    expect(codes({ blocks: { body: 'Our {{\nwhatsapp_link\n}}.' } })[0]).toMatch(/^body:unknown_placeholder/);
    expect(drawLinks('Our {{whatsapp_link}} and {{ kindness_code_link }}.')).toBe('Our WhatsApp group and Kindness Code.');
    expect(drawLinks('Our {{whatsapp_link}}.', (w) => `[${w}]`)).toBe('Our [WhatsApp group].');
  });
});
