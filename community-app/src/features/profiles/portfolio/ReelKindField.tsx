/**
 * What a reel is: a menu of types, or the member's own words (Joseph, Dec 31, 2026; switch video_types, REEL-002).
 * Nothing picked keeps the section's name ("Demo reel"), which is what every video saved before this shows.
 */
import { useId, useState } from 'react';
import { useT } from '@/core/i18n';
import { sectionText, videoKindText, VIDEO_KIND_MAX, VIDEO_KINDS, type PortfolioSectionDef } from '@/core/taxonomy';

/** The menu's "Write your own…" line. Never saved: only the words the member writes are. */
const OWN = 'own-words';
const labelClass = 'mb-1 block text-[11px] font-semibold uppercase tracking-[0.12em] text-muted';

export function ReelKindField({ section, value, onChange, entryLabel, inputClass }: { section: PortfolioSectionDef; value: string; onChange: (v: string) => void; entryLabel: string; inputClass: string }) {
  const { t } = useT('profiles');
  const id = useId();
  const listed = VIDEO_KINDS.includes(value);
  const [own, setOwn] = useState(Boolean(value) && !listed);
  // The member's own words stay here while the form is open, so looking at another menu line and coming back loses nothing.
  const [words, setWords] = useState(own ? value : '');
  const name = sectionText(section);
  const forItem = <span className="sr-only"> {t('FieldInput.srFor', { item: entryLabel })}</span>;
  return (
    <>
      <div>
        <label htmlFor={id} className={labelClass}>{t('ReelKind.label')}{forItem}</label>
        <select id={id} value={own ? OWN : listed && value !== section.label ? value : ''} className={inputClass}
          onChange={(e) => {
            const picked = e.target.value;
            setOwn(picked === OWN);
            onChange(picked === OWN ? words : picked);
          }}>
          <option value="">{name}</option>
          {VIDEO_KINDS.filter((k) => k !== section.label).map((k) => <option key={k} value={k}>{videoKindText(k)}</option>)}
          <option value={OWN}>{t('ReelKind.own')}</option>
        </select>
      </div>
      {own && (
        <div>
          <label htmlFor={`${id}-own`} className={labelClass}>{t('ReelKind.ownLabel')}{forItem}</label>
          <input id={`${id}-own`} type="text" value={value} maxLength={VIDEO_KIND_MAX} placeholder={t('ReelKind.ownExample')} aria-describedby={`${id}-help`} onChange={(e) => { setWords(e.target.value); onChange(e.target.value); }} className={inputClass} />
          <p id={`${id}-help`} className="mt-1 text-xs text-muted">{t('ReelKind.ownHelp', { max: VIDEO_KIND_MAX, name })}</p>
        </div>
      )}
    </>
  );
}
