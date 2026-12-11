/**
 * A film's logline and synopsis, one under the other (Joey, 2026-11-26): the logline is the one or two sentences that
 * sell the film, the synopsis tells the story in up to 4,000 characters. Used by the Rough Cut form and the edit form.
 */
import { useId } from 'react';
import { LOGLINE_MAX, SYNOPSIS_MAX } from '@/core/collab';
import { fmtNumber, useT } from '@/core/i18n';
import { inputClass, labelClass } from '../admin/AdminDialog';

const hintClass = 'text-xs font-normal normal-case tracking-normal text-muted';

function Count({ id, value, max }: { id: string; value: string; max: number }) {
  const { t } = useT('insight');
  const n = [...value].length;
  return <span id={id} className={`${hintClass} text-end tabular-nums ${n >= max ? 'text-tungsten' : ''}`}>{t('LoglineSynopsis.count', { n: fmtNumber(n), max: fmtNumber(max) })}</span>;
}

export function LoglineSynopsis({ logline, synopsis, onLogline, onSynopsis }: {
  logline: string; synopsis: string; onLogline: (v: string) => void; onSynopsis: (v: string) => void;
}) {
  const { t } = useT('insight');
  const id = useId();
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label className={labelClass}>
          {t('LoglineSynopsis.logline')}
          <textarea value={logline} rows={3} maxLength={LOGLINE_MAX} onChange={(e) => onLogline(e.target.value)} className={inputClass} aria-describedby={`${id}-lh ${id}-lc`} placeholder={t('LoglineSynopsis.loglinePlaceholder')} />
        </label>
        <p className="flex flex-wrap justify-between gap-2"><span id={`${id}-lh`} className={hintClass}>{t('LoglineSynopsis.loglineHelp')}</span><Count id={`${id}-lc`} value={logline} max={LOGLINE_MAX} /></p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label className={labelClass}>
          {t('LoglineSynopsis.synopsis')}
          <textarea value={synopsis} rows={8} maxLength={SYNOPSIS_MAX} onChange={(e) => onSynopsis(e.target.value)} className={`${inputClass} min-h-40 resize-y`} aria-describedby={`${id}-sh ${id}-sc`} />
        </label>
        <p className="flex flex-wrap justify-between gap-2"><span id={`${id}-sh`} className={hintClass}>{t('LoglineSynopsis.synopsisHelp')}</span><Count id={`${id}-sc`} value={synopsis} max={SYNOPSIS_MAX} /></p>
      </div>
    </>
  );
}
