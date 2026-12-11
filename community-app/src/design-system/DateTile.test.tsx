import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DateTile } from './DateTile';

describe('event date tile (Joey, 2026-11-15)', () => {
  it('shows the short month over the day, named in full for screen readers', () => {
    render(<DateTile iso="2026-12-13T19:00:00" />);
    const tile = screen.getByRole('img', { name: 'Sunday, December 13' });
    expect(tile).toHaveTextContent('DEC13');
    expect(tile.style.backgroundColor).not.toBe('');
  });
});
