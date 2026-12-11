/** Joey, Nov 27: role, then location under it, each on one line, nothing cut short (short titles first, then smaller text). */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { shortRoleTitle } from '@/core/taxonomy/shortTitles';
import { FitLine } from './FitLine';

// jsdom lays nothing out: a line is 7px a character at 14px, and the line has `room` pixels.
let room = 200;
beforeEach(() => {
  const proto = HTMLElement.prototype;
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get() { return this.tagName === 'P' ? room : 0; } });
  Object.defineProperty(proto, 'scrollWidth', { configurable: true, get(this: HTMLElement) {
    const px = parseFloat(this.style.fontSize) || 14;
    return Math.max(room, Math.ceil((this.textContent ?? '').length * 7 * (px / 14)));
  } });
});
afterEach(() => {
  // The overrides sit on HTMLElement; jsdom's own getters on Element come back once they're gone.
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
  room = 200;
});

describe('FitLine', () => {
  it('keeps the full title when it fits', () => {
    render(<FitLine text="Cinematographer" short={shortRoleTitle('Cinematographer')} />);
    expect(screen.getByText('Cinematographer').tagName).toBe('P');
  });

  it('shows the short title (DoP) when the full one is too wide, with the full title on hover', () => {
    room = 70;
    render(<FitLine text="Cinematographer" short={shortRoleTitle('Cinematographer')} />);
    const abbr = screen.getByText('DoP');
    expect(abbr.tagName).toBe('ABBR');
    expect(abbr).toHaveAttribute('title', 'Cinematographer');
  });

  it('makes the text a little smaller, never cutting it, when there is no short form', () => {
    room = 150;
    render(<FitLine text="Philadelphia, Pennsylvania" />);
    const line = screen.getByText('Philadelphia, Pennsylvania');
    expect(line.textContent).toBe('Philadelphia, Pennsylvania');
    const px = parseFloat(line.style.fontSize);
    expect(px).toBeGreaterThanOrEqual(9);
    expect(px).toBeLessThan(14);
    expect(line.className).toContain('whitespace-nowrap');
  });
});

describe('FitLine at its smallest', () => {
  it('wraps rather than running past the card once 9px still does not fit, and still cuts nothing', () => {
    room = 40;
    render(<FitLine text="Philadelphia, Pennsylvania" />);
    const line = screen.getByText('Philadelphia, Pennsylvania');
    expect(line.style.fontSize).toBe('9px');
    expect(line.className).not.toContain('whitespace-nowrap');
  });
});

describe('FitLine as a link (switch member_card_links)', () => {
  it('links a short title to the full role, labelled for screen readers', () => {
    room = 70;
    render(<MemoryRouter><FitLine text="Cinematographer" short="DoP" to="/members?role=cinematographer" label="Everyone with the role Cinematographer" /></MemoryRouter>);
    const link = screen.getByRole('link', { name: 'Everyone with the role Cinematographer' });
    expect(link).toHaveAttribute('href', '/members?role=cinematographer');
    expect(link.textContent).toBe('DoP');
  });
});

describe('short titles', () => {
  it('follows Joey: Cinematographer and Director of Photography become DoP', () => {
    expect(shortRoleTitle('Cinematographer')).toBe('DoP');
    expect(shortRoleTitle('Director of Photography')).toBe('DoP');
    expect(shortRoleTitle('Assistant Director')).toBe('AD');
    expect(shortRoleTitle('Gaffer')).toBeUndefined();
  });
});
