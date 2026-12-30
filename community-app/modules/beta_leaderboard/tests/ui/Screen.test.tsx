/** beta_leaderboard's page shows its own words. */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Screen from '../../ui/Screen';

describe('beta_leaderboard screen', () => {
  it('shows its title', () => {
    render(<Screen />);
    expect(screen.getByRole('heading', { name: 'Pilot HQ: Leaderboard' })).toBeInTheDocument();
  });
});
