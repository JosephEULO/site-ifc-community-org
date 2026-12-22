import { useState } from 'react';
import { useT } from '@/core/i18n';

/**
 * Pronouns as a drop-down (KC-008, the owner's pronoun mockups): Choose, she/her, he/him, they/them, she/they, he/they,
 * Any pronouns, Prefer not to say, then "Let me type my own…", which shows a text box (at most 40 characters). The value
 * is still plain text: the listed choices are stored as written in English (the same words every language shows for
 * the short forms), "Prefer not to say" and Choose store nothing, and a value typed before (or one not in the list) is
 * kept and shown as "type my own" with its words in the box.
 */
export const PRONOUN_CHOICES = ['she/her', 'he/him', 'they/them', 'she/they', 'he/they', 'Any pronouns'] as const;
export const PRONOUNS_MAX = 40;
const OWN = '__own';
const NONE = '__none';
const KEY: Record<(typeof PRONOUN_CHOICES)[number], string> = {
  'she/her': 'sheHer', 'he/him': 'heHim', 'they/them': 'theyThem', 'she/they': 'sheThey', 'he/they': 'heThey', 'Any pronouns': 'any',
};

function modeOf(value: string): string {
  const v = value.trim();
  if (!v) return '';
  const listed = PRONOUN_CHOICES.find((c) => c.toLowerCase() === v.toLowerCase());
  return listed ?? OWN;
}

export function PronounSelect({ id, value, onChange, selectClassName, inputClassName, invalid }: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  selectClassName: string;
  inputClassName: string;
  invalid?: boolean;
}) {
  const { t } = useT('profiles');
  // Which option shows; "Prefer not to say" and Choose both store nothing, so the choice is kept here.
  const [mode, setMode] = useState(() => modeOf(value));
  const shown = mode === NONE || mode === OWN ? mode : modeOf(value);
  const pick = (next: string) => {
    setMode(next);
    if (next === OWN) onChange(modeOf(value) === OWN ? value : '');
    else if (next === NONE || next === '') onChange('');
    else onChange(next);
  };
  return (
    <div className="flex flex-col gap-2">
      <select id={id} value={shown} onChange={(e) => pick(e.target.value)} aria-invalid={invalid || undefined} className={selectClassName}>
        <option value="">{t('Pronouns.choose')}</option>
        {PRONOUN_CHOICES.map((c) => <option key={c} value={c}>{t(`Pronouns.${KEY[c]}`)}</option>)}
        <option value={NONE}>{t('Pronouns.none')}</option>
        <option disabled>──────────</option>
        <option value={OWN}>{t('Pronouns.own')}</option>
      </select>
      {shown === OWN && (
        <input id={`${id}-own`} aria-label={t('Pronouns.ownLabel')} value={value} maxLength={PRONOUNS_MAX} autoComplete="off"
          placeholder={t('Pronouns.ownPlaceholder')} onChange={(e) => onChange(e.target.value.slice(0, PRONOUNS_MAX))}
          aria-invalid={invalid || undefined} className={inputClassName} />
      )}
    </div>
  );
}
