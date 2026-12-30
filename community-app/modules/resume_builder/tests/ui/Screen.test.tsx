/** resume_builder's page: the preview, saving the choices, the data service's refusal and the share link. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Screen from '../../ui/Screen';
import type { Mine, ResumeApi, Settings } from '../../client/api';

vi.mock('@/core/public', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/public')>();
  return { ...real, useViewer: () => ({ viewer: { member: true, signedIn: true } }), isSignedIn: () => true, useLevel: () => 'full' };
});

const settings: Settings = { layout: 'actor', sections: ['acting-credits'], training: [], contact_email: '', contact_phone: '', website: '', show_location: false, show_headshot: true, paper: 'letter', sharing: false };
const mine: Mine = { settings, html: '<p>Rosa Vega résumé</p>', share_url: null, sections: ['acting-credits', 'filmography', 'production-credits', 'training', 'special-skills', 'skills', 'equipment'] };
const fake = (over: Partial<ResumeApi> = {}): ResumeApi => ({ mine: async () => mine, save: async (s) => ({ ok: true, mine: { ...mine, settings: s } }), share: async () => 'https://api.example.test/m/resume-builder/shared/abc', ...over });
const show = (api: ResumeApi) => render(<MemoryRouter><Screen api={api} /></MemoryRouter>);

describe('resume_builder screen', () => {
  it('shows the résumé the data service built, in a frame to print', async () => {
    show(fake());
    expect(await screen.findByTitle('Your résumé, as it prints')).toHaveAttribute('srcdoc', '<p>Rosa Vega résumé</p>');
    expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeInTheDocument();
  });

  it('switching to the crew layout picks the crew sections; saving sends the choices', async () => {
    const save = vi.fn(async (s: Settings) => ({ ok: true as const, mine: { ...mine, settings: s } }));
    show(fake({ save }));
    fireEvent.click(await screen.findByLabelText('Crew'));
    fireEvent.click(screen.getByLabelText('A4'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and update' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.');
    expect(save.mock.calls[0]![0]).toMatchObject({ layout: 'crew', paper: 'a4', sections: ['production-credits', 'filmography', 'training', 'skills', 'equipment'] });
  });

  it('shows the data service’s refusal', async () => {
    show(fake({ save: async () => ({ ok: false, errors: ['Websites start with https://.'] }) }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save and update' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Websites start with https://.');
  });

  it('turns a share link on and off', async () => {
    const share = vi.fn(async (on: boolean) => (on ? 'https://api.example.test/m/resume-builder/shared/abc' : null));
    show(fake({ share }));
    fireEvent.click(await screen.findByRole('button', { name: 'Share a link' }));
    expect(await screen.findByRole('link', { name: 'https://api.example.test/m/resume-builder/shared/abc' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }));
    expect(await screen.findByRole('button', { name: 'Share a link' })).toBeInTheDocument();
  });
});
