import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IfcLogo } from './IfcLogo';

describe('IfcLogo', () => {
  it('shows Joey’s new logo file on dark backgrounds, at its own shape', () => {
    render(<IfcLogo />);
    const img = screen.getByRole('img', { name: 'Indie Film Collective' });
    expect(img.getAttribute('src')).toMatch(/ifc-logo-hero/);
    expect(img).toHaveAttribute('width', '760');
    expect(img).toHaveAttribute('height', '790');
  });

  it('keeps the light-background logo on light backgrounds, since the clapper logo’s words are white', () => {
    render(<IfcLogo onLight />);
    const img = screen.getByRole('img', { name: 'Indie Film Collective' });
    // Joey, Dec 2: "On the now logo, remove the brackets" -> the bracket-free copy of his light logo.
    expect(img.getAttribute('src')).toMatch(/ifc-logo-light-plain/);
    expect(img).toHaveAttribute('width', '433');
    expect(img).toHaveAttribute('height', '148');
  });
});
