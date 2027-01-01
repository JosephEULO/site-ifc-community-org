# Site wording in four languages (Languages module)

Every word the site itself shows lives here, one folder per language and one JSON file per area ("namespace").
English (`en`) is the source; Spanish (`es`), French (`fr`) and Portuguese (`pt`, Brazilian) follow it key for key.

**Needs review by a native speaker.** The Spanish, French and Portuguese files were translated by Claude
(Nov 16 2026), carefully but not by a native speaker. Unsure strings are listed in `REVIEW.md`.

Members' own posts, comments, bios and messages are **not** here: they stay as written, and the automatic
translation (core/translate) handles them.

## Adding a language

1. Copy `en/` to a new folder named by the language code (`de/`, `ar/`, ...).
2. Edit `_meta.json`: `name` (in English), `native` (in itself), `dir` (`ltr` or `rtl`), `intl` (locale for dates and numbers).
3. Translate the values (never the keys). Run `pnpm check:i18n`: it lists anything missing.

That's all: the picker and the Admin switch find the folder by themselves. Right-to-left languages get
`<html dir="rtl">`; layouts use logical spacing (`ms-`/`me-`, `ps-`/`pe-`, `text-start`) so they mirror.

## Writing screens

```tsx
import { useT } from '@/core/i18n';

export function SaveBar() {
  const { t } = useT('settings');          // namespace = the feature folder
  return <Button>{t('SaveBar.save')}</Button>;
}
```

- Keys: `ComponentName.camelCaseKey`, in the namespace named after the feature folder (`src/features/<ns>/...`).
- Shared words (Save, Cancel, Close, ...) are in `common`: `t('common:save')`. Don't add to `common.json`.
- Values with names or numbers use placeholders: `"{{name}} replied"`, `t('X.replied', { name })`.
- Counts use plural keys: `"members_one": "{{count}} member"`, `"members_other": "{{count}} members"`; call `t('X.members', { count })`.
  French uses `_one` for 0 and 1; Spanish, Portuguese and English use `_one` for 1 only. Add `_many` only if a language needs it.
- Words around a link or bold: `<Trans t={t} i18nKey="X.terms" components={{ a: <Link to="/terms" /> }} />` with
  `"terms": "I agree to the <a>community rules</a>."`
- Outside React (toasts, validation, hooks): `import { t } from '@/core/i18n'` and call it when the words are shown,
  never at module level.
- Dates and numbers: `fmtDate`, `fmtTime`, `fmtDateTime`, `fmtNumber`, `fmtMoney`, `fmtList`, `fmtAgo` from `@/core/i18n`,
  never `toLocaleString(undefined, ...)`.
- Nothing is cut off: longer translations must wrap. Don't add `truncate`, `whitespace-nowrap` or fixed widths around
  translated text; prefer `flex-wrap`, `min-w-0` with `break-words`.

## Terms kept as names

Kept in English in every language: Indie Film Collective, tifc (its short name, always lowercase), Indie Film Lab, Rough Cuts, Rough Cuts Insight,
Collective+ Emerging (a member level), Spotlight, the Lounge (as a place name), product names (Stripe, Zoom, ...).
"Replies are written by AI." is always shown, translated (`common:aiReplies`).

Film terms use the industry's words in each language: es "rodaje", "cortometraje", "director de fotografía";
fr "tournage", "court métrage", "chef opérateur"; pt "filmagem", "curta-metragem", "diretor de fotografia".
Tone: friendly community; Spanish uses "tú", French "vous", Portuguese "você".
