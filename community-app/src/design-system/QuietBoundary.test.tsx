import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QuietBoundary } from './QuietBoundary';

function Boom(): never { throw new Error('bad row'); }

describe('QuietBoundary (code check H2)', () => {
  it('keeps a crash inside one widget, so the rest of the page stays', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<div><p>Menu</p><QuietBoundary name="LiveNowBar"><Boom /></QuietBoundary><QuietBoundary fallback={<p>This post couldn’t be shown.</p>}><Boom /></QuietBoundary></div>);
    expect(screen.getByText('Menu')).toBeInTheDocument();
    expect(screen.getByText('This post couldn’t be shown.')).toBeInTheDocument();
    spy.mockRestore();
  });
});
