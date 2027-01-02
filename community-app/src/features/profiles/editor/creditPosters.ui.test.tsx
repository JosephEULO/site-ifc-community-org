import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { tmdbPosterSrc, tmdbPosterUrl } from '@/core/profile/links';
import { portfolioSections } from '@/core/taxonomy';
import { sectionRenderers } from '../portfolio/renderers';
import { PortfolioSectionEditor } from '../portfolio/PortfolioEditor';

vi.mock('@/core/auth/useViewer', () => ({
  useViewer: () => ({ viewer: { kind: 'member', id: 'm1', role: 'member' } }),
}));

const VALID_POSTER = 'https://image.tmdb.org/t/p/w185/abc12345.jpg';

describe('tmdbPosterUrl and tmdbPosterSrc', () => {
  it('validates TMDB poster URLs and routes them through the Cloudflare proxy when a data base URL is set', () => {
    expect(tmdbPosterUrl(`  ${VALID_POSTER}  `)).toBe(VALID_POSTER);
    expect(tmdbPosterUrl('https://evil.example/a.jpg')).toBeNull();
    expect(tmdbPosterUrl('https://image.tmdb.org/t/p/original/abc12345.jpg')).toBeNull();
    expect(tmdbPosterUrl('http://image.tmdb.org/t/p/w185/abc12345.jpg')).toBeNull();
    expect(tmdbPosterUrl('javascript:alert(1)')).toBeNull();

    expect(tmdbPosterSrc(VALID_POSTER, 'https://api.theindiefilmcollective.org/'))
      .toBe('https://api.theindiefilmcollective.org/tmdb/poster/w185/abc12345.jpg');
    expect(tmdbPosterSrc(VALID_POSTER, '')).toBe(VALID_POSTER);
    expect(tmdbPosterSrc('https://evil.example/a.jpg', 'https://api.theindiefilmcollective.org')).toBeNull();
  });
});

describe('profile credit posters display and removal', () => {
  const section = portfolioSections.find((s) => s.id === 'acting-credits')!;
  const Credits = sectionRenderers.credits;

  it('renders a poster thumbnail and TMDB attribution only when a credit has a valid poster', () => {
    const { container, rerender } = render(
      <Credits
        section={section}
        entries={[{ id: 'c1', values: { title: 'Night Bus', role: 'Dee', year: '2024', poster: VALID_POSTER } }]}
      />,
    );
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toContain('abc12345.jpg');
    expect(screen.getByText(/TMDB/i)).toBeInTheDocument();

    rerender(
      <Credits
        section={section}
        entries={[{ id: 'c2', values: { title: 'Plain Film', role: 'Lead', year: '2023' } }]}
      />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByText(/TMDB/i)).not.toBeInTheDocument();
  });

  it('lets a member remove an individual credit poster in PortfolioSectionEditor', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <PortfolioSectionEditor
        section={section}
        entries={[{ id: 'c1', values: { title: 'Night Bus', role: 'Dee', year: '2024', poster: VALID_POSTER } }]}
        onChange={onChange}
      />,
    );
    await user.click(screen.getByRole('button', { name: /Remove poster/i }));
    expect(onChange).toHaveBeenCalledWith([
      { id: 'c1', values: { title: 'Night Bus', role: 'Dee', year: '2024', poster: '' } },
    ]);
  });
});
