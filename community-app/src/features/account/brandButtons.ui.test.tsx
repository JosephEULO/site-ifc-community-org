/**
 * SIGNIN-BRAND-001 (Tony, Dec 29, 2026): the sign-in and join pages show each company's official button, with its own
 * mark and words, full width and tall enough to tap, in the order Google, Facebook, Apple, then the passkey.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { render, screen } from '@testing-library/react';
import { AppleMark, FacebookMark, GoogleMark, PasskeyMark } from './BrandMarks';

// Run from community-app (vitest's root), as the other file-reading tests are.
const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');

const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf('}', at));
};

describe('official sign-in buttons', () => {
  it('are at least 48px tall and full width (Apple asks for 44pt taps)', () => {
    const base = rule('.signin-brand');
    expect(base).toMatch(/min-height: 48px/);
    expect(base).toMatch(/width: 100%/);
  });

  it('use each company’s published colours', () => {
    expect(rule('.signin-brand-google')).toMatch(/background: #131314; border-color: #8e918f; color: #e3e3e3/);
    expect(rule("[data-theme='light'] .signin-brand-google")).toMatch(/background: #ffffff; border-color: #747775; color: #1f1f1f/);
    expect(rule('.signin-brand-apple')).toMatch(/background: #ffffff; border-color: #ffffff; color: #000000/);
    expect(rule("[data-theme='light'] .signin-brand-apple")).toMatch(/background: #000000; border-color: #000000; color: #ffffff/);
    expect(rule('.signin-brand-facebook')).toMatch(/background: #1877f2/);
  });

  it('keeps Google’s four colours and draws the other marks in the button’s text colour', () => {
    const { container } = render(<div><GoogleMark /><AppleMark /><FacebookMark /><PasskeyMark /></div>);
    const [g, a, f] = container.querySelectorAll('svg');
    expect([...g!.querySelectorAll('path')].map((p) => p.getAttribute('fill'))).toEqual(['#EA4335', '#4285F4', '#FBBC05', '#34A853']);
    expect(a!.querySelector('path')!.getAttribute('fill')).toBe('currentColor');
    expect(f!.querySelector('path')!.getAttribute('fill')).toBe('currentColor');
    container.querySelectorAll('svg').forEach((s) => expect(s).toHaveAttribute('aria-hidden', 'true'));
    expect(screen.queryByRole('img')).toBeNull();
  });
});
