/** casting_alerts's page shows its own words. */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Screen from '../../ui/Screen';

describe('casting_alerts screen', () => {
  it('shows its title', () => {
    render(<Screen />);
    expect(screen.getByRole('heading', { name: 'Casting alerts' })).toBeInTheDocument();
  });
});
