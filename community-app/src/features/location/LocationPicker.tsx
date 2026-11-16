/**
 * Where you're based (Joey, Nov 16): one box that finds a city anywhere in the world as you type ("Newark, New Jersey,
 * United States"), or "My town isn't listed" for a country, a state or region and a typed city. It follows the ARIA
 * combobox pattern: arrow keys move through the list, Enter picks, Escape closes. Nothing is saved here; the form
 * around it saves.
 */
import clsx from 'clsx';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Trans, useT } from '@/core/i18n';
import { browserCountry, COUNTRIES, countryName, placeLabel, PLACE_MAX, regionsOf, searchCities, type CityOption, type MemberPlace } from '@/core/location';
import { inputClass } from '@/features/admin/AdminDialog';

export interface PickedPlace { place: MemberPlace; fromList: boolean }

export function LocationPicker({ value, onChange, error, label: labelProp }: {
  value: PickedPlace | null;
  /** Called with a full place, or null while the manual form is unfinished. */
  onChange: (next: PickedPlace | null) => void;
  error?: string;
  label?: string;
}) {
  const { t, i18n } = useT('location');
  const label = labelProp ?? t('LocationPicker.label');
  const ids = { input: useId(), list: useId(), hint: useId(), error: useId(), country: useId(), region: useId(), regions: useId(), city: useId() };
  const prefer = useMemo(() => browserCountry(), []);
  const [manual, setManual] = useState(Boolean(value && !value.fromList));
  const [text, setText] = useState(value?.fromList ? placeLabel(value.place) : '');
  const [options, setOptions] = useState<CityOption[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [m, setM] = useState<MemberPlace>(value && !value.fromList ? value.place : { countryCode: prefer ?? 'US', region: '', city: '' });
  const [regionList, setRegionList] = useState<string[]>([]);
  const seq = useRef(0);

  // Search as they type, a beat after the last key.
  useEffect(() => {
    if (manual) return;
    const q = text.trim();
    if (value?.fromList && q === placeLabel(value.place)) return;
    const mine = ++seq.current;
    if (q.length < 2) { setOptions([]); setSearching(false); return; }
    setSearching(true);
    const timer = setTimeout(async () => {
      const found = await searchCities(q, { preferCountry: prefer });
      if (mine !== seq.current) return;
      setOptions(found);
      setActive(found.length ? 0 : -1);
      setSearching(false);
      setOpen(true);
    }, 150);
    return () => clearTimeout(timer);
  }, [text, manual, prefer, value]);

  useEffect(() => {
    if (!manual) return;
    let live = true;
    void regionsOf(m.countryCode).then((r) => { if (live) setRegionList(r); });
    return () => { live = false; };
  }, [manual, m.countryCode]);

  const pick = (o: CityOption) => {
    setText(o.label);
    setOpen(false);
    setOptions([]);
    onChange({ place: { countryCode: o.countryCode, region: o.region, city: o.city }, fromList: true });
  };
  const setManualPlace = (next: MemberPlace) => {
    setM(next);
    onChange(next.city.trim() && next.countryCode ? { place: next, fromList: false } : null);
  };
  // Country names in the language on screen, sorted the way that language sorts.
  const sortedCountries = useMemo(() => COUNTRIES.map(([code]) => [code, countryName(code)] as const).sort((a, b) => a[1].localeCompare(b[1], i18n.language)), [i18n.language]);
  const describedBy = [ids.hint, error ? ids.error : ''].filter(Boolean).join(' ');

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {!manual ? (
        <>
          <label htmlFor={ids.input} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</label>
          <div className="relative">
            <input
              id={ids.input}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={open && options.length > 0}
              aria-controls={ids.list}
              aria-activedescendant={open && active >= 0 ? `${ids.list}-${active}` : undefined}
              aria-describedby={describedBy}
              aria-invalid={Boolean(error)}
              autoComplete="off"
              placeholder={t('LocationPicker.placeholder')}
              value={text}
              onChange={(e) => { setText(e.target.value); if (value?.fromList) onChange(null); }}
              onFocus={() => options.length && setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 120)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, options.length - 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
                else if (e.key === 'Enter' && open && options[active]) { e.preventDefault(); pick(options[active]!); }
                else if (e.key === 'Escape') setOpen(false);
              }}
              className={clsx(inputClass, 'w-full')}
            />
            {open && options.length > 0 && (
              <ul id={ids.list} role="listbox" aria-label={t('LocationPicker.cities')} className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-md border border-line bg-surface-2 py-1 shadow-xl">
                {options.map((o, i) => (
                  <li key={`${o.city}|${o.region}|${o.countryCode}`} id={`${ids.list}-${i}`} role="option" aria-selected={i === active}
                    onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setActive(i)}
                    className={clsx('cursor-pointer px-3 py-2 text-sm [overflow-wrap:anywhere]', i === active && 'bg-surface text-tungsten')}>
                    <span className="font-medium">{o.city}</span>
                    <span className="text-muted">{[o.region, countryName(o.countryCode)].filter(Boolean).map((x) => `, ${x}`).join('')}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p id={ids.hint} className="text-xs text-muted" aria-live="polite">
            {searching ? t('LocationPicker.looking') : text.trim().length >= 2 && !options.length && !value ? t('LocationPicker.noMatch') : t('LocationPicker.hint')}
          </p>
          <button type="button" className="self-start text-sm text-tungsten hover:underline" onClick={() => { setManual(true); onChange(null); }}>{t('LocationPicker.notListed')}</button>
        </>
      ) : (
        <fieldset className="flex min-w-0 flex-col gap-3">
          <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={ids.country} className="text-xs text-muted">{t('LocationPicker.country')}</label>
              <select id={ids.country} value={m.countryCode} onChange={(e) => setManualPlace({ ...m, countryCode: e.target.value, region: '' })} className={clsx(inputClass, 'w-full')}>
                {sortedCountries.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={ids.region} className="text-xs text-muted">{t('LocationPicker.region')}</label>
              <input id={ids.region} list={ids.regions} value={m.region} maxLength={PLACE_MAX} onChange={(e) => setManualPlace({ ...m, region: e.target.value })} className={clsx(inputClass, 'w-full')} />
              <datalist id={ids.regions}>{regionList.map((r) => <option key={r} value={r} />)}</datalist>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={ids.city} className="text-xs text-muted">{t('LocationPicker.city')}</label>
              <input id={ids.city} value={m.city} maxLength={PLACE_MAX} aria-invalid={Boolean(error)} aria-describedby={error ? ids.error : undefined} onChange={(e) => setManualPlace({ ...m, city: e.target.value })} className={clsx(inputClass, 'w-full')} />
            </div>
          </div>
          <button type="button" className="self-start text-sm text-tungsten hover:underline" onClick={() => { setManual(false); setText(''); onChange(null); }}>{t('LocationPicker.backToList')}</button>
        </fieldset>
      )}
      {error && <p id={ids.error} role="alert" className="text-sm text-danger">{error}</p>}
      <GeoNamesCredit />
    </div>
  );
}

/** The city list's credit, which its licence (CC BY 4.0) asks for wherever it's used. */
export function GeoNamesCredit() {
  const { t } = useT('location');
  return (
    <p className="min-w-0 break-words text-[11px] text-muted">
      <Trans t={t} i18nKey="LocationPicker.credit" components={{
        geo: <a href="https://www.geonames.org" target="_blank" rel="noopener noreferrer" className="underline hover:text-tungsten" />,
        license: <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className="underline hover:text-tungsten" />,
      }} />
    </p>
  );
}
