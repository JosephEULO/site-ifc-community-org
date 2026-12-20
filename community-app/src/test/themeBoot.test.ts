/**
 * Member themes (THEMES-001): index.html's first-paint script puts a saved theme on <html> before the app runs, so it never
 * flashes gold. It reads only the copy the app writes (THEME_BOOT_KEY) and accepts only colour tokens and hex values.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_BOOT_KEY, themeById, themeTokens } from '@/core/themes';

const page = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
// Slice by index, not a regex: this reads our own index.html's one inline script, and CodeQL flags HTML-filtering regexes.
const scriptStart = page.indexOf('<script>');
const script = scriptStart < 0 ? '' : page.slice(scriptStart + '<script>'.length, page.indexOf('</script>', scriptStart));
const run = () => new Function(script)();
const root = () => document.documentElement;

describe('first-paint theme script', () => {
  it('reads the same key the app writes, and runs before the app', () => {
    expect(script).toContain(`'${THEME_BOOT_KEY}'`);
    expect(page.indexOf('<script>')).toBeLessThan(page.indexOf('src="/src/main.tsx"'));
  });

  it('does nothing when nothing is saved', () => {
    run();
    expect(root().getAttribute('style')).toBeNull();
    expect(root().dataset.theme).toBeUndefined();
  });

  it('applies a saved theme: its colours, its mode and the browser bar colour', () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color'; meta.content = '#0b0b0d';
    document.head.append(meta);
    window.localStorage.setItem(THEME_BOOT_KEY, JSON.stringify({ id: 'technicolor', mode: 'dark', vars: themeTokens('technicolor') }));
    run();
    expect(root().style.getPropertyValue('--color-ink')).toBe(themeById('technicolor').bg);
    expect(root().style.getPropertyValue('--color-tungsten')).toBe('#ff5a5f');
    expect(root().dataset.theme).toBe('dark');
    expect(root().dataset.palette).toBe('technicolor');
    expect(meta.content).toBe(themeById('technicolor').bg);
    meta.remove();
  });

  it('ignores anything that is not a colour token with a hex value, and a broken copy', () => {
    window.localStorage.setItem(THEME_BOOT_KEY, JSON.stringify({ id: 'x', mode: 'light', vars: { '--color-ink': 'url(javascript:1)', background: '#ffffff', '--color-text': '#101010' } }));
    run();
    expect(root().style.getPropertyValue('--color-ink')).toBe('');
    expect(root().style.getPropertyValue('background')).toBe('');
    expect(root().style.getPropertyValue('--color-text')).toBe('#101010');
    root().removeAttribute('style');
    window.localStorage.setItem(THEME_BOOT_KEY, '{not json');
    expect(run).not.toThrow();
    window.localStorage.setItem(THEME_BOOT_KEY, JSON.stringify({ id: 'noir', mode: 'sepia', vars: {} }));
    delete root().dataset.theme;
    run();
    expect(root().dataset.theme).toBeUndefined();
  });
});
