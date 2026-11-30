/** The Luminary pop-up (Joey, Nov 29-30): what it means, how it's earned, when, that it stays, and Pin for its owner. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LuminaryDialog } from './LuminaryDialog';
import { LuminaryMark } from './LuminaryMark';

describe('LuminaryDialog', () => {
  it('on your own earned badge: the date, that it’s yours to keep, and Pin', async () => {
    const onTogglePin = vi.fn();
    const user = userEvent.setup();
    render(<LuminaryDialog earnedAt="2026-11-30T02:00:00.000Z" mine pinned={false} onTogglePin={onTogglePin} onClose={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'Luminary' });
    expect(within(dialog).getByText('Top badge')).toBeInTheDocument();
    expect(within(dialog).getByText('You light the way for others.')).toBeInTheDocument();
    expect(within(dialog).getByText(/^You filled in every part of your SparkScore/)).toBeInTheDocument();
    expect(within(dialog).getByText('Reach a SparkScore of 100.')).toBeInTheDocument();
    expect(within(dialog).getByText(/^Earned .*2026$/)).toBeInTheDocument();
    expect(within(dialog).getByText('It stays even if your score dips later.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Pin Luminary to your profile' }));
    expect(onTogglePin).toHaveBeenCalledOnce();
  });

  it('pinned: offers to take it off your profile', () => {
    render(<LuminaryDialog earnedAt="2026-11-30T02:00:00.000Z" mine pinned onTogglePin={() => {}} onClose={() => {}} />);
    expect(screen.getByRole('button', { name: 'Take Luminary off your profile' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('on someone else’s profile: what it means, with no Pin', () => {
    render(<LuminaryDialog earnedAt="2026-11-30T02:00:00.000Z" mine={false} onClose={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'Luminary' });
    expect(within(dialog).getByText(/^Given for filling in every part of the SparkScore/)).toBeInTheDocument();
    expect(within(dialog).getByText('It stays even if the score dips later.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Pin|Take/ })).not.toBeInTheDocument();
  });
});

describe('LuminaryMark', () => {
  it('draws the gold laurel once earned and a grey outline before, each with its own gradient', () => {
    const { container } = render(<><LuminaryMark /><LuminaryMark /><LuminaryMark earned={false} /></>);
    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(3);
    const ids = [...container.querySelectorAll('linearGradient')].map((g) => g.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(svgs[2]!.querySelectorAll('ellipse')).toHaveLength(24);
    expect(svgs[2]!.querySelector('linearGradient')).toBeNull();
  });
});
