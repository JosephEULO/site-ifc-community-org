# Site wording in sixteen languages (Languages module)

Every word the site itself shows lives here, one folder per language and one JSON file per area ("namespace").
English (`en`) is the source; the other fifteen follow it key for key.

| Folder | Language | At first | Plural forms | Tone |
|---|---|---|---|---|
| `en` | English | always on | `one` (1), `other` | the source |
| `es` | Spanish (Latin American) | on | `one` (1), `other`; `many` optional | "tú" |
| `fr` | French | on | `one` (0, 1), `other`; `many` optional | "vous" |
| `pt` | Portuguese (Brazilian) | on | `one` (0, 1), `other`; `many` optional | "você" |
| `zh` | Chinese (Simplified, mainland) | off | `other` | 你; full-width punctuation; a space between Chinese and Latin words or numbers |
| `ja` | Japanese | off | `other` | です・ます, polite and light; buttons as nouns or dictionary form (保存, 投稿する); あなた left out where it can be |
| `ko` | Korean | off | `other` | 해요체 for sentences, noun or -기 forms for buttons (저장, 댓글 달기); no 당신 |
| `hi` | Hindi | off | `one` (0, 1), `other` | आप; everyday Hindi with the English loanwords people use (प्रोफ़ाइल, पोस्ट) |
| `it` | Italian | off | `one` (1), `other`; `many` optional | "tu"; infinitive or noun for buttons (Salva, Annulla) |
| `de` | German | off | `one` (1), `other` | "du", lower case; infinitive for buttons (Speichern); neutral forms (Mitglieder, Filmschaffende), no Gendersternchen |
| `tl` | Tagalog | off | `one` (1, 2, 3, 5, 7, 8, 10 ...), `other` (4, 6, 9, 14 ...) | conversational Filipino, "mo/ka", common English loanwords kept |
| `ar` | Arabic (right-to-left) | off | `zero`, `one`, `two`, `few` (3-10, 103-110 ...), `many` (11-99, 111-199 ...), `other` (100, 101, 102, 200 ...) | Modern Standard Arabic, clear and friendly; buttons as verbal nouns (حفظ), so nothing addresses a gender |
| `fa` | Persian (Farsi), right-to-left | off | `one` (0, 1), `other` | "شما", standard written Persian, everyday and friendly; buttons as nouns (ذخیره, لغو); the half-space (می‌شود) kept; Gregorian months and the figures 0 to 9 |
| `ru` | Russian | off | `one` (1, 21, 31 ...), `few` (2-4, 22-24 ...), `many` (0, 5-20 ...), `other` (1.5) | "вы", lower case; infinitive for buttons (Сохранить); no gendered past tense |
| `vi` | Vietnamese | off | `other` | "bạn", friendly |
| `th` | Thai | off | `other` | "คุณ", friendly and plain; no ครับ/ค่ะ |

"Off" means the language ships with the site but nobody is offered it until a Super Admin turns it on in Admin, Modules,
under the Languages switch (`STARTING_LANGUAGES` in `src/core/i18n/languages.ts` lists the four that start on).

**Needs review by a native speaker.** Every language but English was translated by Claude (Spanish, French and Portuguese
on Nov 16 2026, eleven more on Dec 23 2026, Persian on Dec 31 2026), carefully but not by a native speaker. Unsure strings are listed in
`REVIEW.md` and `review/`. Get a language read by a native speaker before turning it on.

Members' own posts, comments, bios and messages are **not** here: they stay as written, and the automatic
translation (core/translate) handles them.

## Adding a language

1. Copy `en/` to a new folder named by the language code (`de/`, `ar/`, ...).
2. Edit `_meta.json`: `name` (in English), `native` (in itself), `dir` (`ltr` or `rtl`), `intl` (locale for dates and
   numbers), and `tag` if the page's `lang` needs more than the folder's code (`zh-Hans`, `fil`).
3. Translate the values (never the keys), and give each counted phrase the plural forms the language uses. Do the same for
   each kit module (`modules/<folder>/i18n/<code>.json`). Run `pnpm check:i18n`: it lists anything missing.
4. If the site's fonts don't have its letters, add its family in `src/core/i18n/fonts.ts` and `styles.css`.
5. The data service keeps its own list of languages (`cloudflare/data/src`), with its email and notification words.

The picker and the Admin switch find the folder by themselves, switched off. Right-to-left languages get
`<html dir="rtl">`; layouts use logical spacing (`ms-`/`me-`, `ps-`/`pe-`, `text-start`) so they mirror.

## New English: translate it now, or list it as waiting

`pnpm check:i18n` (also a test, so CI runs it) fails when a language lacks a key, a plural form, a placeholder or a tag.
When you add English:

1. Write the Spanish, French and Portuguese in the same change. These three can never wait.
2. Run `pnpm i18n:pending`. It writes what the other twelve still lack to `pending.json`, e.g.
   `{ "ja": ["feed:PostCard.pinned", "feed:PostCard.likes_other", "modules/mentorship:*"] }` (`:*` is a whole file that
   isn't there yet). The site shows the English for those words until they arrive.
3. When translations land, run it again: they leave the list. The check complains about a listed key that isn't missing any
   more, and always prints how many are waiting in each language.

Changing the meaning of English that is already translated isn't caught by the check. Update every language, or use a new key.

`node scripts/check-i18n.mjs --warnings` also lists plural forms worth a second look: ones that leave out the number
("Once") although the language uses that form for more numbers than 1 (Russian `one` is also 21, Tagalog `one` is also 2).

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
  Each language has the forms in the table above, all of them. Keep `{{count}}` in every form; only Arabic may leave it
  out of `_zero`, `_one` and `_two`, where the noun says the number (عضو واحد، عضوان). English "1 only" wording ("Once")
  needs the number back in languages whose `_one` covers more than 1.
- Words around a link or bold: `<Trans t={t} i18nKey="X.terms" components={{ a: <Link to="/terms" /> }} />` with
  `"terms": "I agree to the <a>community rules</a>."`
- Outside React (toasts, validation, hooks): `import { t } from '@/core/i18n'` and call it when the words are shown,
  never at module level.
- Dates and numbers: `fmtDate`, `fmtTime`, `fmtDateTime`, `fmtNumber`, `fmtMoney`, `fmtList`, `fmtAgo` from `@/core/i18n`,
  never `toLocaleString(undefined, ...)`.
- Nothing is cut off: longer translations must wrap. Don't add `truncate`, `whitespace-nowrap` or fixed widths around
  translated text; prefer `flex-wrap`, `min-w-0` with `break-words`.

## Terms kept as names

Kept in Latin letters, with the English capitals, in every language: Indie Film Collective, tifc (its short name, always lowercase), The Collective
(Collective), Indie Film Lab, the Lab, Rough Cuts, Rough Cuts Insight, SparkScore, Spark, Collective+ and its level names
(Collective+ Emerging, Collective+ Talent, Collective+ Creator, Studio as a plan name), Spotlight, the Lounge (as a place
name), Luminary, indieMDb, and every company or product name (Stripe, Zoom, IMDb, SAG-AFTRA, ...). The twelve newer languages
also keep Community Member. Web addresses, code, key names and the button names of outside services in setup steps stay as
they are, and money stays in dollars.
"Replies are written by AI." is always shown, translated (`common:aiReplies`).

Film terms use the industry's words in each language: es "rodaje", "cortometraje", "director de fotografía";
fr "tournage", "court métrage", "chef opérateur"; pt "filmagem", "curta-metragem", "diretor de fotografia".
Tone: friendly community, as in the table above.
