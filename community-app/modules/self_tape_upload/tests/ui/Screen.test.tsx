/** self_tape_upload's page shows its own words. */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Screen from '../../ui/Screen';

describe('self_tape_upload screen', () => {
  it('shows its title', () => {
    render(<Screen />);
    expect(screen.getByRole('heading', { name: 'Self-tape uploads' })).toBeInTheDocument();
  });
});
