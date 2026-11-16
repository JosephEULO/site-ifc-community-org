/**
 * Skills in Edit profile (Joey, 2026-11-15: "Lets make skills seperate from roles"). Members tap suggestions,
 * grouped by department with their own roles' departments first, or type their own. Up to 25, 40 characters each.
 */
import clsx from 'clsx';
import { useState } from 'react';
import { MAX_SKILL_LENGTH, MAX_SKILLS, normalizeSkills, suggestedGroupsFor } from '@/core/profile/skills';
import type { RoleSelection } from '@/core/types';
import { Button, inputClass } from '@/design-system';
import { useT } from '@/core/i18n';

export function SkillsField({ value, onChange, roles }: { value: string[]; onChange: (next: string[]) => void; roles: RoleSelection[] }) {
  const { t } = useT('profiles');
  const [text, setText] = useState('');
  const [showAll, setShowAll] = useState(false);
  const has = (s: string) => value.some((v) => v.toLowerCase() === s.toLowerCase());
  const full = value.length >= MAX_SKILLS;
  const add = (s: string) => {
    const skill = s.replace(/\s+/g, ' ').trim();
    if (!skill || skill.length > MAX_SKILL_LENGTH || has(skill) || full) return false;
    onChange(normalizeSkills([...value, skill]));
    return true;
  };
  const remove = (s: string) => onChange(value.filter((v) => v !== s));
  const toggle = (s: string) => (has(s) ? onChange(value.filter((v) => v.toLowerCase() !== s.toLowerCase())) : add(s));

  const groups = suggestedGroupsFor(roles);
  const matching = groups.filter((g) => g.matches);
  const shown = showAll || matching.length === 0 ? groups : matching;
  const tooLong = text.trim().length > MAX_SKILL_LENGTH;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted" aria-live="polite">{t('SkillsField.count', { count: value.length, max: MAX_SKILLS })}</p>
        {value.length ? (
          <ul aria-label={t('SkillsField.yours')} className="flex flex-wrap gap-2">
            {value.map((s) => (
              <li key={s} className="inline-flex items-center gap-1 rounded-full border border-tungsten/70 py-1 ps-3 pe-1 text-sm text-tungsten">
                {s}
                <button type="button" onClick={() => remove(s)} className="grid size-6 place-items-center rounded-full hover:bg-tungsten/15" aria-label={t('SkillsField.remove', { skill: s })}>
                  <span aria-hidden className="text-base leading-none">×</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-text/85">{t('SkillsField.none')}</p>}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="skill-add" className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('SkillsField.addOwn')}</label>
        <div className="flex gap-2">
          <input
            id="skill-add"
            className={inputClass}
            value={text}
            maxLength={MAX_SKILL_LENGTH + 10}
            placeholder={t('SkillsField.placeholder')}
            aria-invalid={tooLong}
            aria-describedby={tooLong ? 'skill-add-error' : undefined}
            disabled={full}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (add(text)) setText(''); } }}
          />
          <Button type="button" variant="secondary" disabled={full || !text.trim() || tooLong} onClick={() => { if (add(text)) setText(''); }}>{t('common:add')}</Button>
        </div>
        {tooLong && <p id="skill-add-error" className="text-sm text-danger">{t('SkillsField.tooLong', { max: MAX_SKILL_LENGTH })}</p>}
        {full && <p className="text-sm text-muted">{t('SkillsField.full', { max: MAX_SKILLS })}</p>}
      </div>

      <div className="flex flex-col gap-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('SkillsField.suggestions')}</p>
        {shown.map(({ group }) => (
          <fieldset key={group.id} className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium text-text">{group.label}</legend>
            <div className="flex flex-wrap gap-2">
              {group.skills.map((s) => {
                const on = has(s);
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={on}
                    disabled={!on && full}
                    onClick={() => toggle(s)}
                    className={clsx('rounded-full border px-3 py-1 text-sm transition-colors disabled:opacity-50', on ? 'border-tungsten bg-tungsten text-ink' : 'border-line text-text hover:border-tungsten/70')}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
        {matching.length > 0 && matching.length < groups.length && (
          <button type="button" className="self-start text-sm font-medium text-tungsten hover:underline" onClick={() => setShowAll((v) => !v)}>
            {showAll ? t('SkillsField.showMine') : t('SkillsField.showAll')}
          </button>
        )}
      </div>
    </div>
  );
}
