/**
 * Admin, Event Networking: the backstage pass printer (Event Networking plan, phase 1; Joey, Nov 20). Passes come from
 * member profiles or a spreadsheet, take each person's role color and code, and print in batches. Phase 1
 * QR codes open the member's profile; event pages, check-in and the networking Space come in later phases.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { listAllMembers } from '@/core/api';
import { adminStore } from '@/core/api/adminStore';
import { COMMUNITY_ORIGIN } from '@/core/legal';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { useT } from '@/core/i18n';
import { useRoleColorSettings } from '@/core/roleColors';
import { Button, Card, Notice } from '@/design-system';
import { inputClass, labelClass } from '@/features/admin/AdminDialog';
import { PassBack, PassFront, type PassEvent, type PassOptions, type PassSize } from './BackstagePass';
import { GlowTestCard } from './GlowTestCard';
import { passGroup, peopleFromCsv, personFromMember, safeLink, SAMPLE_CSV, type PassPerson } from './people';
import { chunk, LAYOUT, mirrorRows, PrintLayer, Sheet, type Paper } from './PrintSheets';

const PREVIEW = 6;

/** Members who can get a pass: real people only, never AI accounts or demo people (code check, Low 2), matched by name. */
export function pickableMembers<M extends { displayName: string; isAi?: boolean; isDemo?: boolean }>(members: readonly M[], search: string): M[] {
  const q = search.trim().toLowerCase();
  return members.filter((m) => !m.isAi && !m.isDemo && m.displayName.toLowerCase().includes(q));
}

/** Prefixes print in capitals, except our own short name: tifc is always written in lowercase (owner, Dec 31, 2026). */
export function passNumber(prefix: string, i: number): string {
  const own = prefix.trim() || 'tifc';
  return `${own.toLowerCase() === 'tifc' ? 'tifc' : own.toUpperCase()}-${String(i + 1).padStart(4, '0')}`;
}

export function EventNetworkingPanel() {
  const { t } = useT('networking');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const settings = useRoleColorSettings();
  const superAdmin = isSuperAdmin(viewer);
  const moduleOn = adminStore.isModuleOn('event_networking');

  const [event, setEvent] = useState<PassEvent & { chapter: string; prefix: string }>({ name: '', when: '', link: '', chapter: '', prefix: 'tifc' });
  const [source, setSource] = useState<'members' | 'sheet'>('members');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sheetPeople, setSheetPeople] = useState<PassPerson[]>([]);
  const [sheetName, setSheetName] = useState('');
  const [options, setOptions] = useState<PassOptions>({ size: 's43', ink: false, showMore: true, showChapter: true, showNumber: true });
  const [paper, setPaper] = useState<Paper>('letter');
  const [backs, setBacks] = useState(true);
  const [sort, setSort] = useState<'name' | 'color'>('color');
  const [printing, setPrinting] = useState<null | 'passes' | 'glow'>(null);

  const { data: members } = useQuery({ queryKey: ['members-all', account.id, version], queryFn: () => listAllMembers(viewer), enabled: superAdmin });

  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    const id = window.setTimeout(() => window.print(), 50);
    return () => { window.clearTimeout(id); window.removeEventListener('afterprint', done); };
  }, [printing]);

  // Printed passes outlive whatever address Admin was opened on, so QR codes always use the community's own (code check, Low 1).
  const origin = COMMUNITY_ORIGIN;
  const people = useMemo(() => {
    const base = source === 'members'
      ? pickableMembers(members ?? [], '').filter((m) => picked.has(m.id)).map((m) => personFromMember(m, origin))
      : sheetPeople;
    const withChapter = base.map((p) => ({ ...p, chapter: p.chapter || event.chapter.trim() || undefined }));
    const order = settings.groups.map((g) => g.id);
    return [...withChapter].sort((a, b) => {
      if (sort === 'color') {
        const ga = passGroup(a, settings)?.id, gb = passGroup(b, settings)?.id;
        const ia = ga ? order.indexOf(ga) : 999, ib = gb ? order.indexOf(gb) : 999;
        if (ia !== ib) return ia - ib;
      }
      return a.name.localeCompare(b.name);
    });
  }, [source, members, picked, sheetPeople, event.chapter, sort, settings, origin]);

  if (!superAdmin) return null;

  const shownMembers = pickableMembers(members ?? [], search);
  const unmatched = sheetPeople.flatMap((p) => p.roles.filter((r) => !r.roleId).map((r) => r.text));
  const ev: PassEvent = { name: event.name.trim() || t('Printer.untitledEvent'), when: event.when.trim(), link: safeLink(event.link) };
  const numberOf = (p: PassPerson, i: number) => p.number || passNumber(event.prefix, i);
  const layout = LAYOUT[options.size];
  const perSheet = layout.cols * layout.rows;
  const sheets = chunk(people.map((p, i) => ({ p, i })), perSheet);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setSheetName(file.name);
    setSheetPeople(peopleFromCsv(await file.text()));
  };
  const downloadSample = () => {
    const url = URL.createObjectURL(new Blob([SAMPLE_CSV], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tifc-passes-sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };
  const set = <K extends keyof PassOptions>(k: K, v: PassOptions[K]) => setOptions((o) => ({ ...o, [k]: v }));

  return (
    <div className="flex flex-col gap-6">
      {!moduleOn && <Notice>{t('Printer.off')} <Link to="/admin?tab=modules" className="text-tungsten hover:underline">{t('RoleColors.openModules')}</Link></Notice>}

      <Card as="section" aria-labelledby="pass-event-h" className="p-6">
        <h2 id="pass-event-h" className="font-display text-3xl">{t('Printer.title')}</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">{t('Printer.intro')}</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>{t('Printer.eventName')}<input id="pass-event-name" value={event.name} onChange={(e) => setEvent({ ...event, name: e.target.value })} placeholder={t('Printer.eventNamePlaceholder')} className={inputClass} /></label>
          <label className={labelClass}>{t('Printer.when')}<input id="pass-event-when" value={event.when} onChange={(e) => setEvent({ ...event, when: e.target.value })} placeholder={t('Printer.whenPlaceholder')} className={inputClass} /></label>
          <label className={labelClass}>{t('Printer.chapter')}<input id="pass-event-chapter" value={event.chapter} onChange={(e) => setEvent({ ...event, chapter: e.target.value })} placeholder={t('Printer.chapterPlaceholder')} className={inputClass} /></label>
          <label className={labelClass}>{t('Printer.prefix')}<input id="pass-event-prefix" value={event.prefix} maxLength={8} onChange={(e) => setEvent({ ...event, prefix: e.target.value })} className={inputClass} /></label>
          <label className={`${labelClass} sm:col-span-2`}>{t('Printer.link')}<input id="pass-event-link" value={event.link} onChange={(e) => setEvent({ ...event, link: e.target.value })} placeholder={t('Printer.linkPlaceholder')} className={inputClass} /></label>
        </div>
      </Card>

      <Card as="section" aria-labelledby="pass-people-h" className="p-6">
        <h2 id="pass-people-h" className="font-display text-3xl">{t('Printer.peopleTitle')}</h2>
        <div role="radiogroup" aria-label={t('Printer.peopleTitle')} className="mt-3 flex flex-wrap gap-2">
          {(['members', 'sheet'] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={source === s} onClick={() => setSource(s)}
              className={`label-caps border px-4 py-2 ${source === s ? 'border-tungsten text-tungsten' : 'border-line text-muted hover:text-text'}`}>
              {t(`Printer.source.${s}`)}
            </button>
          ))}
        </div>
        {source === 'members' ? (
          <div className="mt-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className={`${labelClass} min-w-[14rem] flex-1`}>{t('Printer.search')}<input id="pass-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} className={inputClass} /></label>
              <Button type="button" variant="secondary" className="px-4 py-2.5" onClick={() => setPicked(new Set([...picked, ...shownMembers.map((m) => m.id)]))}>{t('Printer.selectShown')}</Button>
              <Button type="button" variant="ghost" className="px-4 py-2.5" onClick={() => setPicked(new Set())}>{t('Printer.clear')}</Button>
            </div>
            <p className="mt-2 text-sm text-muted">{t('Printer.picked', { count: picked.size })}</p>
            <ul className="mt-2 max-h-72 divide-y divide-line overflow-y-auto border border-line">
              {shownMembers.map((m) => {
                const group = passGroup(personFromMember(m, origin), settings);
                return (
                  <li key={m.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
                      <input type="checkbox" checked={picked.has(m.id)} onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(m.id); else next.delete(m.id);
                        setPicked(next);
                      }} />
                      <span className="min-w-0 flex-1 break-words">{m.displayName}</span>
                      <span className="text-xs text-muted">{group?.code ?? '—'}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            <p className="max-w-2xl text-sm text-muted">{t('Printer.sheetHelp')}</p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="label-caps cursor-pointer border border-text/40 px-4 py-2.5 hover:border-tungsten hover:text-tungsten">
                {t('Printer.chooseFile')}
                <input id="pass-file" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
              </label>
              <Button type="button" variant="ghost" className="px-4 py-2.5" onClick={downloadSample}>{t('Printer.sample')}</Button>
              {sheetName && <span className="text-sm text-muted">{t('Printer.loaded', { name: sheetName, count: sheetPeople.length })}</span>}
            </div>
            {unmatched.length > 0 && <p role="status" className="text-sm">{t('Printer.unmatched', { roles: [...new Set(unmatched)].join(', ') })}</p>}
          </div>
        )}
      </Card>

      <Card as="section" aria-labelledby="pass-options-h" className="p-6">
        <h2 id="pass-options-h" className="font-display text-3xl">{t('Printer.optionsTitle')}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className={labelClass}>{t('Printer.size')}
            <select id="pass-size" value={options.size} onChange={(e) => set('size', e.target.value as PassSize)} className={inputClass}>
              {(['s43', 's34', 's46'] as const).map((s) => <option key={s} value={s}>{t(`Printer.sizes.${s}`)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('Printer.paper')}
            <select id="pass-paper" value={paper} onChange={(e) => setPaper(e.target.value as Paper)} className={inputClass}>
              <option value="letter">{t('Printer.letter')}</option>
              <option value="a4">{t('Printer.a4')}</option>
            </select>
          </label>
          <label className={labelClass}>{t('Printer.order')}
            <select id="pass-sort" value={sort} onChange={(e) => setSort(e.target.value as 'name' | 'color')} className={inputClass}>
              <option value="color">{t('Printer.byColor')}</option>
              <option value="name">{t('Printer.byName')}</option>
            </select>
          </label>
          <label className={labelClass}>{t('Printer.sides')}
            <select id="pass-sides" value={backs ? 'both' : 'front'} onChange={(e) => setBacks(e.target.value === 'both')} className={inputClass}>
              <option value="both">{t('Printer.frontAndBack')}</option>
              <option value="front">{t('Printer.frontOnly')}</option>
            </select>
          </label>
        </div>
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {([['ink', 'inkSaver'], ['showMore', 'showMore'], ['showChapter', 'showChapter'], ['showNumber', 'showNumber']] as const).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={options[k]} onChange={(e) => set(k, e.target.checked)} />{t(`Printer.${label}`)}</label>
          ))}
        </div>
      </Card>

      <Card as="section" aria-labelledby="pass-preview-h" className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="pass-preview-h" className="font-display text-3xl">{t('Printer.previewTitle')}</h2>
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="secondary" onClick={() => setPrinting('glow')}>{t('Printer.glowCard')}</Button>
            <Button type="button" disabled={!people.length} onClick={() => setPrinting('passes')}>{t('Printer.print', { count: people.length })}</Button>
          </div>
        </div>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t('Printer.printHelp', { perSheet, flip: t(layout.landscape ? 'Printer.flipShort' : 'Printer.flipLong') })}</p>
        {people.length === 0 ? (
          <p className="mt-6 text-sm text-muted">{t('Printer.empty')}</p>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap justify-center gap-6 overflow-x-auto bg-surface-2 p-6">
              {people.slice(0, PREVIEW).map((p, i) => (
                <PassFront key={p.key} person={p} group={passGroup(p, settings)} event={ev} options={options} number={numberOf(p, i)} rounded />
              ))}
              {backs && <PassBack event={ev} options={options} rounded />}
            </div>
            {people.length > PREVIEW && <p className="mt-2 text-sm text-muted">{t('Printer.showing', { shown: PREVIEW, count: people.length })}</p>}
          </>
        )}
        <p className="mt-4 text-xs text-muted">{t('Printer.phaseNote')}</p>
      </Card>

      {printing === 'passes' && (
        <PrintLayer paper={paper} landscape={layout.landscape}>
          {sheets.flatMap((sheet, si) => {
            const fronts = sheet.map(({ p, i }) => <PassFront key={p.key} person={p} group={passGroup(p, settings)} event={ev} options={options} number={numberOf(p, i)} />);
            const out = [<Sheet key={`f${si}`} paper={paper} size={options.size} note={t('Printer.sheetNote', { event: ev.name, n: si + 1, total: sheets.length })}>{fronts}</Sheet>];
            if (backs) {
              const cells = mirrorRows(sheet.map(({ p }) => p.key), layout.cols).map((k, j) => (k ? <PassBack key={`${k}-b`} event={ev} options={options} /> : <span key={`blank-${j}`} />));
              out.push(<Sheet key={`b${si}`} paper={paper} size={options.size}>{cells}</Sheet>);
            }
            return out;
          })}
        </PrintLayer>
      )}
      {printing === 'glow' && (
        <PrintLayer paper={paper} landscape={false}>
          <GlowTestCard settings={settings} paper={paper} />
        </PrintLayer>
      )}
    </div>
  );
}
