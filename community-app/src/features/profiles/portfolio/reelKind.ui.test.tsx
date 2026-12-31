/** Picking what a video is, or writing it (video_types, REEL-002), in the real reel form and on the Reels tab. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { adminStore } from '@/core/api/adminStore';
import { portfolioSections } from '@/core/taxonomy';
import type { PortfolioEntry } from '@/core/types';
import { PortfolioSectionEditor } from './PortfolioEditor';
import { sectionRenderers } from './renderers';

const section = (id: string) => portfolioSections.find((s) => s.id === id)!;
const saved = vi.fn<(entries: PortfolioEntry[]) => void>();

function Form({ id, values }: { id: string; values: Record<string, string> }) {
  const [entries, setEntries] = useState<PortfolioEntry[]>([{ id: 'r1', values }]);
  return <PortfolioSectionEditor section={section(id)} entries={entries} onChange={(next) => { setEntries(next); saved(next); }} />;
}
const open = (id: string, values: Record<string, string> = {}) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Form id={id} values={values} /></MemoryRouter></QueryClientProvider>);
const menu = () => screen.getByRole<HTMLSelectElement>('combobox', { name: /^Type of video/ });
const own = () => screen.queryByRole<HTMLInputElement>('textbox', { name: /^Your own words/ });
const picked = () => menu().selectedOptions[0]!.textContent;
const last = () => saved.mock.lastCall![0][0]!.values;

describe('the type of a video', () => {
  beforeEach(() => { adminStore.setModule('video_types', true); saved.mockReset(); });
  afterEach(() => adminStore.setModule('video_types', false));

  it('has no menu while the switch is off, and keeps what was picked', async () => {
    adminStore.setModule('video_types', false);
    open('demo-reel', { title: 'Cuts', kind: 'Edit reel' });
    expect(screen.queryByRole('combobox', { name: /^Type of video/ })).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: /^Title/ }), '!');
    expect(last()).toEqual({ title: 'Cuts!', kind: 'Edit reel' });
  });

  it('starts at the section’s own name for a video saved before, and saves a pick beside the rest', async () => {
    open('demo-reel', { title: 'Cuts', length: '1:05' });
    expect(picked()).toBe('Demo reel');
    expect(screen.getAllByRole('option', { name: 'Demo reel' })).toHaveLength(1);
    expect(own()).toBeNull();
    await userEvent.selectOptions(menu(), 'Edit reel');
    expect(last()).toEqual({ title: 'Cuts', length: '1:05', kind: 'Edit reel' });
    expect(picked()).toBe('Edit reel');
    await userEvent.selectOptions(menu(), 'Demo reel');
    expect(last().kind).toBe('');
  });

  it('lets the member write their own, up to 40 characters, and go back to the menu', async () => {
    open('acting-reel');
    expect(picked()).toBe('Acting reel');
    await userEvent.selectOptions(menu(), 'Write your own…');
    expect(own()).toHaveAccessibleDescription('Up to 40 characters. Left empty, it shows “Acting reel”.');
    await userEvent.type(own()!, 'Edit reel'); // the same words as a menu line: the box stays open while they write
    expect(own()).toHaveValue('Edit reel');
    await userEvent.type(own()!, ' for documentaries about the sea');
    expect(last().kind).toBe('Edit reel for documentaries about the se');
    await userEvent.selectOptions(menu(), 'Scene');
    expect(own()).toBeNull();
    expect(last().kind).toBe('Scene');
  });

  it('keeps the member’s own words while they look at other menu lines, and saves only what is picked', async () => {
    open('demo-reel', { title: 'Cuts', kind: 'Fight scenes' });
    await userEvent.selectOptions(menu(), 'Trailer');
    expect(last().kind).toBe('Trailer');
    await userEvent.selectOptions(menu(), 'Write your own…');
    expect(own()).toHaveValue('Fight scenes');
    expect(last().kind).toBe('Fight scenes');
  });

  it('opens the box again with the words a member wrote before', () => {
    open('demo-reel', { title: 'Cuts', kind: 'Fight scenes' });
    expect(picked()).toBe('Write your own…');
    expect(own()).toHaveValue('Fight scenes');
  });

  it('is only for videos', () => {
    open('writing-samples');
    expect(screen.queryByRole('combobox', { name: /^Type of video/ })).not.toBeInTheDocument();
  });

  it('shows on the Reels tab under "Title (7:18)", and only when one was picked', () => {
    const Reels = sectionRenderers.reel;
    const sample = 'Sample reel. Add a YouTube or Vimeo link to play it here.';
    render(<Reels section={section('demo-reel')} entries={[{ id: 'a', values: { title: 'Cuts', length: '7:18', kind: 'Edit reel' } }, { id: 'b', values: { title: 'Older', length: '(2:00)' } }, { id: 'c', values: { title: 'No length' } }]} />);
    expect(screen.getAllByRole('listitem').map((li) => [...li.querySelectorAll('p')].map((p) => p.textContent))).toEqual([
      ['Cuts (7:18)', 'Edit reel', sample], ['Older (2:00)', sample], ['No length', sample],
    ]);
    expect(screen.getAllByText(/7:18/)).toHaveLength(1); // beside the title only, not on the picture too
  });
});
