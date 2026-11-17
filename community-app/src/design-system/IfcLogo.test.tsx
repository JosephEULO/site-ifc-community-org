import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IfcLogo } from './IfcLogo';

describe('IfcLogo', () => {
  it('shows Joey’s clapper logo on dark backgrounds, at its own tall shape', () => {
    render(<IfcLogo />);
    const img = screen.getByRole('img', { name: 'Indie Film Collective' });
    expect(img.getAttribute('src')).toMatch(/ifc-logo-clapper/);
    expect(img).toHaveAttribute('width', '950');
    expect(img).toHaveAttribute('height', '1164');
  });

  it('keeps the light-background logo on light backgrounds, since the clapper logo’s words are white', () => {
    render(<IfcLogo onLight />);
    expect(screen.getByRole('img', { name: 'Indie Film Collective' }).getAttribute('src')).toMatch(/ifc-logo-light/);
  });
});
