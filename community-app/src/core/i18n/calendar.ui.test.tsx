/**
 * One calendar for everyone (LANG-016): a date reads as the same month and year in every language, in the digits the site
 * uses. A bare language code ('fa', 'th') would bring the Iranian or Buddhist calendar, so screens take currentLocale().
 * And the policies and the Kindness Code, English for now, read left to right on a right-to-left page.
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { ConductBody } from '@/features/conduct/ConductText';
import { SuspensionNotice } from '@/features/account/SuspensionNotice';
import { monthText } from '@/features/projects/ProjectDetails';
import { TermsOfServicePage } from '@/features/legal/LegalPage';
import { adminStore } from '@/core/api/adminStore';
import { DEFAULT_LANGUAGE, fmtDate, LANGUAGE_CODES, showLanguage } from '.';

const OTHER_DIGITS = /[\u0660-\u0669\u06f0-\u06f9\u0e50-\u0e59\u0966-\u096f]/;
const sources = import.meta.glob(['/src/**/*.ts', '/src/**/*.tsx', '!/src/**/*.test.ts', '!/src/**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

afterEach(async () => { adminStore.replaceModules({}); await showLanguage(DEFAULT_LANGUAGE); });

describe('one calendar in every language', () => {
  it.each([...LANGUAGE_CODES])('%s: a shoot month and a suspension’s end are in 2027', async (code) => {
    await showLanguage(code);
    const month = monthText('2027-01');
    expect(month).toBe(fmtDate('2027-01-15T12:00:00Z', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
    expect(month).toContain('2027');
    expect(month).not.toMatch(OTHER_DIGITS);
    wrap(<SuspensionNotice reason={null} until="2027-01-14T12:00:00Z" />);
    const notice = screen.getByTestId('suspension-notice');
    expect(notice).toHaveTextContent(fmtDate('2027-01-14T12:00:00Z', { year: 'numeric', month: 'long', day: 'numeric' }));
    expect(notice).toHaveTextContent('2027');
    expect(notice.textContent).not.toMatch(OTHER_DIGITS);
  });

  it('no screen asks for a date or number by the bare language code', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(300);
    const bare = /(toLocale(Date|Time)?String|Intl\.(DateTimeFormat|NumberFormat|RelativeTimeFormat))\(\s*(i18n|i18next)\.(language|resolvedLanguage)|locale = (i18n|i18next)\.(language|resolvedLanguage)/;
    expect(Object.entries(sources).filter(([, text]) => bare.test(text)).map(([file]) => file)).toEqual([]);
  });
});

describe('English texts on a right-to-left page', () => {
  it.each(['ar', 'fa'])('%s: the Terms and the Kindness Code read left to right, the page around them stays right to left', async (code) => {
    adminStore.setModule('legal_policies', true);
    await showLanguage(code);
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    const { container, unmount } = wrap(<TermsOfServicePage />);
    expect(container.querySelector('div[lang="en"]')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('dir', 'ltr');
    expect(container.querySelector('nav')!.closest('[dir]')).toBe(document.documentElement);
    unmount();
    const conduct = wrap(<ConductBody />);
    expect(conduct.container.querySelector('div[lang="en"]')).toHaveAttribute('dir', 'ltr');
  });
});
