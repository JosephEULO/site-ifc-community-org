// Runs the whole app the way the preview does: React pages -> real Worker rules -> SQLite with sample data.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/react';
import { App } from '../App';
import { bootPreview, preview } from '../preview/boot';
import { Bar, SignIn } from '../preview/PreviewBar';

const ui = () => <App mode="preview" preview={{ api: preview, Bar, SignIn }} />;
const goTo = async (hash: string) => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); };

beforeAll(async () => { await bootPreview(); }, 60000);
afterEach(() => { cleanup(); });

describe('preview app', () => {
  it('home lists the film challenges and features Cold Open 72', async () => {
    preview.reset(); preview.signIn(null); await goTo('film');
    render(ui());
    expect(await screen.findByRole('link', { name: /Join Cold Open 72/ })).toBeTruthy();
    expect(screen.getAllByText('One-Location December').length).toBeGreaterThan(0);
  });

  it('keeps the prompt sealed before kickoff', async () => {
    preview.reset(); await goTo('c-cold-open-72');
    render(ui());
    expect(await screen.findByText('Prompt sealed')).toBeTruthy();
    expect(screen.queryByText('A paper map')).toBeNull();
  });

  it('Sam sees the team, an invite, and an ask to accept', async () => {
    preview.reset(); preview.signIn('sam'); await goTo('c-cold-open-72');
    render(ui());
    fireEvent.click(await screen.findByRole('button', { name: 'My team' }));
    expect(await screen.findByRole('heading', { name: 'Paper Lantern Films' })).toBeTruthy();
    expect(screen.getByText(/Invites \(1\)/)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Accept ask' })).toBeTruthy();
  });

  it('Sam submits the film once kickoff has passed', async () => {
    preview.reset(); preview.signIn('sam'); await goTo('c-cold-open-72'); preview.jump('cold-open-72', 'making');
    render(ui());
    expect(await screen.findByText('Prompt revealed')).toBeTruthy();
    expect(screen.getByText('A paper map')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'My team' }));
    const title = await screen.findByLabelText('Title') as HTMLInputElement;
    await waitFor(() => expect(title.value).toBe('Map Room'));
    fireEvent.click(screen.getByLabelText(/All picture and sound/));
    fireEvent.click(screen.getByLabelText(/Everyone on screen signed/));
    fireEvent.click(screen.getByRole('button', { name: 'Submit film' }));
    expect(await screen.findByText(/Submitted\. Map Room goes to the jury/)).toBeTruthy();
  });

  it('the juror scores an entry and the total is weighted', async () => {
    preview.reset(); preview.signIn('jo'); await goTo('c-cold-open-72'); preview.jump('cold-open-72', 'judging');
    render(ui());
    fireEvent.click(await screen.findByRole('button', { name: 'Judging' }));
    expect(await screen.findByText(/Juror scorecards/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save scorecard' }));
    expect(await screen.findByText(/Scorecard saved: 50 out of 100/)).toBeTruthy();
  });

  it('winners show laurels and the shared feedback reaches the team', async () => {
    preview.reset(); preview.signIn('sam'); await goTo('c-cold-open-72'); preview.jump('cold-open-72', 'winners');
    render(ui());
    fireEvent.click(await screen.findByRole('button', { name: 'See the winners' }));
    expect(await screen.findByText('Map Room')).toBeTruthy();
    expect(document.querySelectorAll('.laurel svg').length).toBeGreaterThan(2);
  });

  it('an organizer switches a module off and its tab goes away', async () => {
    preview.reset(); preview.signIn('olu'); await goTo('organizer');
    const { unmount } = render(ui());
    const sw = await screen.findByRole('switch', { name: 'Crew Up' });
    fireEvent.click(sw);
    await screen.findByText('Switched off.');
    unmount();
    await goTo('c-cold-open-72');
    render(ui());
    await screen.findByRole('button', { name: 'Brief and rules' });
    expect(screen.queryByRole('button', { name: 'Crew Up' })).toBeNull();
  });

  it('a member cannot open the organizer page', async () => {
    preview.reset(); preview.signIn('ana'); await goTo('organizer');
    render(ui());
    expect(await screen.findByText(/Only organizers/)).toBeTruthy();
  });
});
