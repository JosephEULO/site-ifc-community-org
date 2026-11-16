import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { currentLanguage, fmtAgo, fmtDate, fmtNumber, i18next, showLanguage, t } from '@/core/i18n';
import { chooseLanguage, readVisitorLanguage, getMyLanguage } from '@/core/languages';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { LanguagePicker } from './LanguagePicker';
import { LanguageSettingsSection } from './LanguageSettingsSection';
import { TranslationBar } from './TranslationBar';
import { useMemberText } from './useMemberText';
import { foreignDemoPosts } from '@/core/demo/foreignPosts';
import { mockTranslateSettings } from '@/core/translate/mockTranslate';

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe('choosing the language', () => {
  it('member choice, then this browser, then the browser language, then English; module off means English', () => {
    const offered = ['en', 'es', 'fr', 'pt'];
    expect(chooseLanguage({ module: true, offered, member: 'fr', visitor: 'es', browser: ['pt-BR'] })).toBe('fr');
    expect(chooseLanguage({ module: true, offered, member: null, visitor: 'es', browser: ['pt-BR'] })).toBe('es');
    expect(chooseLanguage({ module: true, offered, browser: ['de-DE', 'pt-BR'] })).toBe('pt');
    expect(chooseLanguage({ module: true, offered, browser: ['de-DE'] })).toBe('en');
    expect(chooseLanguage({ module: true, offered: ['en', 'es'], member: 'fr', browser: ['fr'] })).toBe('en');
    expect(chooseLanguage({ module: false, offered, member: 'fr' })).toBe('en');
  });

  it('switches every word, the page language and the date and number formats; missing words fall back to English', async () => {
    await act(() => showLanguage('fr'));
    expect(currentLanguage()).toBe('fr');
    expect(document.documentElement.lang).toBe('fr');
    expect(document.documentElement.dir).toBe('ltr');
    expect(t('common:save')).toBe('Enregistrer');
    expect(fmtNumber(1234.5)).toMatch(/1\s234,5/);
    expect(fmtDate('2026-11-16T12:00:00Z', { month: 'long', day: 'numeric' })).toBe('16 novembre');
    expect(fmtAgo(new Date(Date.now() - 5 * 60000).toISOString())).toMatch(/il y a 5\smin/);
    i18next.addResource('en', 'common', 'onlyEnglish', 'Only in English');
    expect(t('common:onlyEnglish')).toBe('Only in English');
    await act(() => showLanguage('xx'));
    expect(currentLanguage()).toBe('en');
    expect(fmtAgo(new Date(Date.now() - 5 * 60000).toISOString())).toBe('5m ago');
  });
});

describe('the picker', () => {
  it('lists each language by its own name, switches the site and saves a visitor’s choice in the browser', async () => {
    useSession.setState({ accountId: 'visitor' });
    const user = userEvent.setup();
    wrap(<LanguagePicker />);
    const select = await screen.findByRole('combobox', { name: /Language/ });
    expect([...(select as HTMLSelectElement).options].map((o) => o.text)).toEqual(['English', 'Español', 'Français', 'Português']);
    await user.selectOptions(select, 'es');
    await waitFor(() => expect(currentLanguage()).toBe('es'));
    expect(await screen.findByRole('combobox', { name: /Idioma/ })).toBeInTheDocument();
    expect(readVisitorLanguage()).toBe('es');
  });

  it('saves a member’s choice to their account, and their translation switch in Settings', async () => {
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    wrap(<LanguageSettingsSection />);
    await user.selectOptions(await screen.findByRole('combobox', { name: /Language/ }), 'pt');
    await waitFor(() => expect(currentLanguage()).toBe('pt'));
    const viewer = buildViewer('m-maya');
    await waitFor(async () => expect((await getMyLanguage(viewer))?.language).toBe('pt'));
    await user.click(await screen.findByRole('switch', { name: 'Traduzir publicações automaticamente' }));
    await waitFor(async () => expect((await getMyLanguage(viewer))?.autoTranslate).toBe(false));
  });

  it('is gone when the Languages module is off', async () => {
    useSession.setState({ accountId: 'admin' });
    adminStore.replaceModules({ languages: false });
    const { container } = wrap(<LanguagePicker />);
    await new Promise((r) => setTimeout(r, 80));
    expect(container).toBeEmptyDOMElement();
  });
});

function Shown({ id, text, lang }: { id: string; text: string; lang?: string }) {
  const tr = useMemberText('post', id, 'body', text, lang);
  return <div><p data-testid="text">{tr.text}</p><TranslationBar tr={tr} /></div>;
}

describe('translating what members write', () => {
  const spanish = foreignDemoPosts().find((p) => p.id === 'p-es-1')!;

  it('shows a Spanish post in English with “Translated from Spanish · See original”, and toggles back', async () => {
    const user = userEvent.setup();
    wrap(<Shown id={spanish.id} text={spanish.body} />);
    await screen.findByText(/Translated from Spanish/);
    expect(screen.getByTestId('text').textContent).toMatch(/looking for a cinematographer/);
    await user.click(screen.getByRole('button', { name: 'See original' }));
    expect(screen.getByTestId('text').textContent).toMatch(/Buscamos un director de fotografía/);
    await user.click(screen.getByRole('button', { name: 'See translation' }));
    expect(screen.getByTestId('text').textContent).toMatch(/looking for a cinematographer/);
  });

  it('leaves text in the reader’s own language alone', async () => {
    wrap(<Shown id="p-en" text="Looking for a gaffer for a two-day shoot in Queens, anyone free?" />);
    await new Promise((r) => setTimeout(r, 250));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/Translated/)).toBeNull();
  });

  it('shows the original with a Translate button when the service can’t translate it', async () => {
    mockTranslateSettings.unknown = 'unavailable';
    wrap(<Shown id="p-unknown" text="Bonjour à tous, nous cherchons une monteuse pour un court métrage. Merci beaucoup !" />);
    expect(await screen.findByRole('button', { name: 'Translate' })).toBeInTheDocument();
    expect(screen.getByTestId('text').textContent).toMatch(/Bonjour/);
    mockTranslateSettings.unknown = 'off';
  });
});
