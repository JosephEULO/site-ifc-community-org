/** Right-to-left helpers (LANG-015): Arabic turns arrows, arrow keys and sideways rows round; other languages don't change. */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { showLanguage } from '@/core/i18n';
import { arrowStep, inlineSign, isRtl, scrolledFromStart, TextArrow } from './direction';
import { TabList } from './Tabs';

const TABS = ['one', 'two', 'three'] as const;
function Tabs() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('one');
  return <><TabList tabs={TABS} current={tab} onChange={setTab} label="Tabs" /><TextArrow to="back" /><TextArrow /><TextArrow to="out" /></>;
}

afterEach(async () => { await act(() => showLanguage('en')); });

describe('reading direction', () => {
  it('left to right: right is forward, rows scroll up from 0, arrows point as written', async () => {
    const { container } = render(<Tabs />);
    expect(isRtl()).toBe(false);
    expect([arrowStep('ArrowRight'), arrowStep('ArrowLeft'), arrowStep('Home')]).toEqual([1, -1, 0]);
    expect(inlineSign()).toBe(1);
    expect(container).toHaveTextContent('←→↗');
    screen.getByRole('tab', { name: 'one' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'two' })).toHaveAttribute('aria-selected', 'true');
  });

  it('Arabic: left is forward, rows scroll below 0, arrows turn round', async () => {
    const { container } = render(<Tabs />);
    await act(() => showLanguage('ar'));
    expect(isRtl()).toBe(true);
    expect([arrowStep('ArrowRight'), arrowStep('ArrowLeft'), arrowStep('Home')]).toEqual([-1, 1, 0]);
    expect(inlineSign()).toBe(-1);
    expect(scrolledFromStart({ scrollLeft: -120 } as HTMLElement)).toBe(120);
    expect(container).toHaveTextContent('→←↖');
    screen.getByRole('tab', { name: 'one' }).focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'two' })).toHaveAttribute('aria-selected', 'true');
  });
});
