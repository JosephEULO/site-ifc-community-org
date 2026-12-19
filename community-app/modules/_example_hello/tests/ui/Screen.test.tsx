/** example_hello's page: its own words, the greeting once loaded, and a plain message when it can't load. */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Screen from '../../ui/Screen';

describe('example_hello screen', () => {
  it('shows its title and the greeting', async () => {
    render(<Screen load={async () => 'Hello from the module kit'} />);
    expect(screen.getByRole('heading', { name: 'Hello from the module kit' })).toBeInTheDocument();
    expect(await screen.findByTestId('greeting')).toHaveTextContent('Hello from the module kit');
  });

  it('says so when the greeting can’t load', async () => {
    render(<Screen load={async () => null} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The greeting couldn’t be loaded.');
  });

});
