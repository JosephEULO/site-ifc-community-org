/**
 * KC-008: pronouns as a drop-down (the owner's mockups). The listed choices store their English words; "Prefer not to say"
 * and Choose store nothing; "Let me type my own…" shows a box of at most 40 characters; a value typed before is kept and
 * shown as "type my own" with its words.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { PronounSelect } from './PronounSelect';

function Harness({ start, seen }: { start: string; seen: string[] }) {
  const [v, setV] = useState(start);
  return (
    <>
      <label htmlFor="p">Pronouns</label>
      <PronounSelect id="p" value={v} onChange={(n) => { seen.push(n); setV(n); }} selectClassName="" inputClassName="" />
      <output data-testid="value">{v}</output>
    </>
  );
}

describe('PronounSelect', () => {
  it('lists the owner’s choices in order, with "Let me type my own…" last', () => {
    render(<Harness start="" seen={[]} />);
    const options = [...(screen.getByRole('combobox', { name: 'Pronouns' }) as HTMLSelectElement).options].filter((o) => !o.disabled).map((o) => o.textContent);
    expect(options).toEqual(['Choose', 'she/her', 'he/him', 'they/them', 'she/they', 'he/they', 'Any pronouns', 'Prefer not to say', 'Let me type my own…']);
  });

  it('a listed choice stores its words; Prefer not to say stores nothing; type my own shows a 40-character box', async () => {
    const seen: string[] = [];
    render(<Harness start="" seen={seen} />);
    const user = userEvent.setup();
    const select = screen.getByRole('combobox', { name: 'Pronouns' });
    await user.selectOptions(select, 'they/them');
    expect(screen.getByTestId('value')).toHaveTextContent('they/them');
    await user.selectOptions(select, 'Prefer not to say');
    expect(screen.getByTestId('value')).toHaveTextContent('');
    expect(select).toHaveDisplayValue('Prefer not to say');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await user.selectOptions(select, 'Let me type my own…');
    const box = screen.getByRole('textbox', { name: 'Your pronouns' });
    expect(box).toHaveAttribute('maxLength', '40');
    await user.type(box, 'ze/zir');
    expect(screen.getByTestId('value')).toHaveTextContent('ze/zir');
    expect(select).toHaveDisplayValue('Let me type my own…');
  });

  it('a value typed before is kept and shown as "type my own"; a listed one shows as chosen', () => {
    const { unmount } = render(<Harness start="xe/xem" seen={[]} />);
    expect(screen.getByRole('combobox', { name: 'Pronouns' })).toHaveDisplayValue('Let me type my own…');
    expect(screen.getByRole('textbox', { name: 'Your pronouns' })).toHaveValue('xe/xem');
    unmount();
    render(<Harness start="She/Her" seen={[]} />);
    expect(screen.getByRole('combobox', { name: 'Pronouns' })).toHaveDisplayValue('she/her');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});
