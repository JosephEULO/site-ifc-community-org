import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { languageMeta, useT } from '@/core/i18n';

/**
 * Reading direction (LANG-015): Arabic reads right to left. Layouts mirror by themselves through logical classes (ms-, pe-,
 * start-...); these helpers are for what CSS can't do: arrow keys, sideways scrolling, measured positions and arrows
 * written as text. In every other language they change nothing.
 */

/** Whether the page reads right to left right now. For event handlers and measuring; components use useDir(). */
export const isRtl = (): boolean => globalThis.document?.documentElement.dir === 'rtl';

/** 1, or -1 when the page reads right to left: turns "forward" into scroll pixels (scrollLeft runs below zero there). */
export const inlineSign = (): 1 | -1 => (isRtl() ? -1 : 1);

/** How far a row has been scrolled from its start, whichever side it starts on. */
export const scrolledFromStart = (el: HTMLElement): number => Math.abs(el.scrollLeft);

/** The sideways arrow keys as steps the way the page reads: 1 forward, -1 back, 0 for any other key. */
export function arrowStep(key: string): 1 | -1 | 0 {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return 0;
  return (key === 'ArrowRight') === isRtl() ? -1 : 1;
}

/** The direction of the language on screen. */
export function useDir(): 'ltr' | 'rtl' {
  const { i18n } = useT();
  return languageMeta(i18n.language).dir;
}

const ARROWS = { forward: ['→', '←'], back: ['←', '→'], out: ['↗', '↖'] } as const;

/** An arrow written as text that points the reading way: on to the next thing, back, or out to another site. */
export function TextArrow({ to = 'forward' }: { to?: keyof typeof ARROWS }) {
  return <>{ARROWS[to][useDir() === 'rtl' ? 1 : 0]}</>;
}

/** Radix's menu root, told which way the page reads (it assumes left to right, for its words and its arrow keys). */
export function DropdownRoot(props: Dropdown.DropdownMenuProps) {
  return <Dropdown.Root dir={useDir()} {...props} />;
}
