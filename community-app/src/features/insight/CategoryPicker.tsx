/**
 * Choosing what viewers are asked about (Rough Cuts Insight): any of the 13 categories, the filmmaker's own, a rating
 * where wanted, and up to 10 questions for a category or the whole film. Used when sharing and when editing.
 */
import { useState } from 'react';
import { customCategoryKey, INSIGHT_CATEGORIES, type NewInsightFilm } from '@/core/collab';
import { useT } from '@/core/i18n';
import { Button } from '@/design-system';
import { inputClass, labelClass } from '../admin/AdminDialog';
import { categoryName } from './labels';

export type PickedCategory = NewInsightFilm['categories'][number];
export type PickedQuestion = NewInsightFilm['questions'][number];

const legend = 'px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';

export function CategoryPicker({ categories, onCategories, questions, onQuestions }: {
  categories: PickedCategory[]; onCategories: (c: PickedCategory[]) => void;
  questions: PickedQuestion[]; onQuestions: (q: PickedQuestion[]) => void;
}) {
  const { t } = useT('insight');
  const [custom, setCustom] = useState('');
  const picked = (key: string) => categories.find((c) => c.key === key);
  const toggle = (key: string, on: boolean) => {
    onCategories(on ? [...categories, { key, rating: false }] : categories.filter((c) => c.key !== key));
    if (!on) onQuestions(questions.map((q) => (q.categoryKey === key ? { ...q, categoryKey: null } : q)));
  };
  const setRating = (key: string, rating: boolean) => onCategories(categories.map((c) => (c.key === key ? { ...c, rating } : c)));
  const addCustom = () => {
    const label = custom.trim();
    if (label.length < 2) return;
    const key = customCategoryKey(label);
    if (!picked(key)) onCategories([...categories, { key, label, custom: true, rating: false }]);
    setCustom('');
  };
  const options = categories.map((c) => ({ key: c.key, label: c.custom ? c.label! : categoryName({ key: c.key }) }));
  return (
    <>
      <fieldset className="border border-line p-3">
        <legend className={legend}>{t('CategoryPicker.legend')}</legend>
        <p className="mb-2 text-xs text-muted">{t('CategoryPicker.help')}</p>
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {INSIGHT_CATEGORIES.map((c) => {
            const p = picked(c.key);
            return (
              <li key={c.key} className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(p)} onChange={(e) => toggle(c.key, e.target.checked)} />{categoryName(c)}</label>
                {p && <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" checked={p.rating} onChange={(e) => setRating(c.key, e.target.checked)} />{t('CategoryPicker.rating')}<span className="sr-only"> {t('CategoryPicker.ratingFor', { category: categoryName(c) })}</span></label>}
              </li>
            );
          })}
          {categories.filter((c) => c.custom).map((c) => (
            <li key={c.key} className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked onChange={() => toggle(c.key, false)} />{c.label}<span className="text-xs text-muted">{t('CategoryPicker.yours')}</span></label>
              <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" checked={c.rating} onChange={(e) => setRating(c.key, e.target.checked)} />{t('CategoryPicker.rating')}<span className="sr-only"> {t('CategoryPicker.ratingFor', { category: c.label })}</span></label>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className={`${labelClass} flex-1`}>{t('CategoryPicker.addOwn')}<input value={custom} maxLength={40} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }} className={inputClass} placeholder={t('CategoryPicker.addOwnPlaceholder')} /></label>
          <Button type="button" variant="secondary" onClick={addCustom} disabled={custom.trim().length < 2}>{t('CategoryPicker.addCategory')}</Button>
        </div>
      </fieldset>
      <fieldset className="border border-line p-3">
        <legend className={legend}>{t('CategoryPicker.questions')}</legend>
        <ul className="flex flex-col gap-3">
          {questions.map((q, i) => (
            <li key={i} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <label className={`${labelClass} sm:w-48`}>{t('CategoryPicker.about')}<select value={q.categoryKey ?? ''} onChange={(e) => onQuestions(questions.map((x, j) => (j === i ? { ...x, categoryKey: e.target.value || null } : x)))} className={inputClass}>
                <option value="">{t('CategoryPicker.wholeFilm')}</option>
                {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select></label>
              <label className={`${labelClass} flex-1`}>{t('CategoryPicker.question', { n: i + 1 })}<input value={q.text} maxLength={300} onChange={(e) => onQuestions(questions.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} className={inputClass} /></label>
              <Button type="button" variant="ghost" onClick={() => onQuestions(questions.filter((_, j) => j !== i))}>{t('common:remove')}<span className="sr-only"> {t('CategoryPicker.questionLower', { n: i + 1 })}</span></Button>
            </li>
          ))}
        </ul>
        {questions.length < 10 && <Button type="button" variant="secondary" className="mt-3" onClick={() => onQuestions([...questions, { categoryKey: null, text: '' }])}>{t('CategoryPicker.addQuestion')}</Button>}
      </fieldset>
    </>
  );
}
