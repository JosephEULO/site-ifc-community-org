/**
 * Settings, Appearance: the member's colour theme (THEMES-001, member_themes switch). Swatch cards grouped Dark and Light,
 * each a tiny screen in that theme's own colours with its palette chips underneath. One set of native radio buttons
 * across both groups, so arrow keys move through all ten and a screen reader hears "radio, 3 of 10". Choosing applies at
 * once (src/core/themes) and saves to the account. Golden Hour is today's look and the default.
 */
import clsx from 'clsx';
import { useId, useState } from 'react';
import { ErrorList } from '@/design-system';
import { useT } from '@/core/i18n';
import { useTheme } from '@/core/settings/useTheme';
import { DEFAULT_THEME, THEMES, useChooseTheme, useChosenTheme, type ThemeDef, type ThemeId } from '@/core/themes';

function MiniScreen({ theme }: { theme: ThemeDef }) {
  return (
    <span aria-hidden className="flex h-16 w-full overflow-hidden rounded-[var(--radius-card)] border border-line" style={{ background: theme.bg }}>
      <span className="flex w-1/4 flex-col gap-1 p-1.5" style={{ background: theme.bg, borderInlineEnd: `1px solid ${theme.line}` }}>
        <span className="h-1.5 w-3/4 rounded-sm" style={{ background: theme.accent }} />
        <span className="h-1 w-full rounded-sm" style={{ background: theme.muted, opacity: 0.6 }} />
        <span className="h-1 w-2/3 rounded-sm" style={{ background: theme.muted, opacity: 0.6 }} />
      </span>
      <span className="flex flex-1 flex-col gap-1 p-1.5">
        <span className="flex flex-1 flex-col gap-1 rounded-sm p-1.5" style={{ background: theme.card, border: `1px solid ${theme.line}` }}>
          <span className="h-1.5 w-3/4 rounded-sm" style={{ background: theme.text }} />
          <span className="h-1 w-1/2 rounded-sm" style={{ background: theme.muted }} />
          <span className="mt-auto flex items-center gap-1">
            <span className="h-2.5 w-8 rounded-sm" style={{ background: theme.accent }} />
            <span className="h-1 w-4 rounded-sm" style={{ background: theme.accent2 }} />
          </span>
        </span>
      </span>
    </span>
  );
}

const chips = (t: ThemeDef) => [t.bg, t.card, t.text, t.accent, t.accent2];

export function ThemePicker() {
  const { t } = useT('settings');
  const legendId = useId();
  const chosen = useChosenTheme();
  const { theme: shown } = useTheme();
  const choose = useChooseTheme();
  const [errors, setErrors] = useState<string[]>([]);
  // Nothing chosen yet: Golden Hour is what a dark-theme member already sees, so it shows as picked; light shows none.
  const current: ThemeId | null = chosen ?? (shown === 'dark' ? DEFAULT_THEME : null);

  async function pick(id: ThemeId) {
    setErrors([]);
    const r = await choose(id);
    if (!r.ok) setErrors([t('ThemePicker.didntSave'), ...r.errors]);
  }

  const group = (mode: 'dark' | 'light') => (
    <div role="group" aria-labelledby={`${legendId}-${mode}`}>
      <h3 id={`${legendId}-${mode}`} className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted">{t(`ThemePicker.${mode}`)}</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {THEMES.filter((th) => th.mode === mode).map((th) => {
          const on = current === th.id;
          return (
            <label
              key={th.id}
              data-testid={`theme-card-${th.id}`}
              className={clsx(
                'flex min-w-0 cursor-pointer flex-col gap-2 border p-3 transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-tungsten',
                on ? 'border-tungsten bg-tungsten-soft' : 'border-line hover:border-tungsten/60',
              )}
            >
              <input type="radio" name="color-theme" value={th.id} checked={on} onChange={() => void pick(th.id)} className="sr-only" aria-describedby={`${legendId}-${th.id}-hint`} />
              <MiniScreen theme={th} />
              <span aria-hidden className="flex gap-1">
                {chips(th).map((c, i) => <span key={i} className="size-3.5 rounded-full border border-line" style={{ background: c }} />)}
              </span>
              <span className="min-w-0 break-words">
                <span className="block text-sm font-medium">
                  {t(`ColorThemes.${th.id}.label`)}
                  {th.id === DEFAULT_THEME && <span className="ms-2 text-xs font-normal text-muted">{t('ThemePicker.default')}</span>}
                </span>
                <span id={`${legendId}-${th.id}-hint`} className="block text-xs text-muted">{t(`ColorThemes.${th.id}.hint`)}</span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );

  return (
    <fieldset data-testid="theme-picker">
      <legend id={legendId} className="mb-1 text-sm font-medium">{t('ThemePicker.legend')}</legend>
      <p className="mb-3 text-xs text-muted">{t('ThemePicker.hint')}</p>
      <ErrorList errors={errors} />
      <div role="radiogroup" aria-labelledby={legendId} className="flex flex-col gap-5">
        {group('dark')}
        {group('light')}
      </div>
    </fieldset>
  );
}
