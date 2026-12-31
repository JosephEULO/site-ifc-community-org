/**
 * Admin > Modules, "View by" (Dec 13, 2026): four ways to look at the same switches.
 *   Menu group        today's layout (ModulesPanel)
 *   Level             Core, then Modules with their Features under them, Connectors, Apps and Lab, with codes
 *   Status            On, Off and Needs setup, with counts
 *   Recently changed  the last switch changes, who made them and when, each with Undo (the same switch, so it is audited)
 *   Not on            every switch that is not in effect, and why: needs setup, switched off, or off because its module is
 * The choice is remembered per admin in this browser.
 *
 * Nested switches (Dec 13, 2026): in every view a module's features fold out under it (an arrow, and "3 of 4 on"). While
 * the module is off its features are greyed and held: each keeps its own setting, and counts as off (the app and the data
 * service both enforce it), until the module is back on.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { getModuleChanges, getModuleSetup } from '@/core/api';
import type { CommunityModuleId } from '@/core/api/adminStore';
import { buildModuleCatalog, type CatalogModule } from '@/core/modules/catalog';
import type { ModuleLevel } from '@/core/modules/hierarchy';
import { GROUP_OF_MODULE } from '@/core/modules/groups';
import { fmtDateTime, fmtNumber, useT } from '@/core/i18n';
import { useLayoutStore } from '@/core/layout';
import { MEMBER_SCORE_NAME } from '@/core/memberScore';
import { Button, Icon } from '@/design-system';
import type { Viewer } from '@/core/types';

export type ModulesView = 'menu' | 'level' | 'status' | 'recent' | 'notOn';
export const MODULES_VIEWS: ModulesView[] = ['menu', 'level', 'status', 'recent', 'notOn'];
export type ModuleSetting = { id: CommunityModuleId; label: string; description: string; on: boolean };
/** ModulesPanel's own row (the switch, its description, and any extra under the name, such as the code). */
export type RenderRow = (m: ModuleSetting, held?: boolean, extra?: ReactNode) => ReactNode;

const viewKey = (accountId: string) => `ifc.admin.modulesView.${accountId}`;
/** The admin's last choice in this browser; Menu group when there is none or storage is blocked. */
export function useModulesView(accountId: string): [ModulesView, (v: ModulesView) => void] {
  const [view, setView] = useState<ModulesView>(() => {
    try { const v = window.localStorage.getItem(viewKey(accountId)); return MODULES_VIEWS.includes(v as ModulesView) ? (v as ModulesView) : 'menu'; } catch { return 'menu'; }
  });
  return [view, (v) => { setView(v); try { window.localStorage.setItem(viewKey(accountId), v); } catch { /* not remembered */ } }];
}

export function ViewByToggle({ view, onChange, notOnCount }: { view: ModulesView; onChange: (v: ModulesView) => void; notOnCount?: number }) {
  const { t } = useT('admin');
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <span id="modules-view-by" className="text-sm text-muted">{t('ModulesViews.viewBy')}</span>
      <div role="group" aria-labelledby="modules-view-by" className="inline-flex flex-wrap rounded-lg border border-line bg-surface p-1">
        {MODULES_VIEWS.map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => onChange(v)}
            className={clsx('rounded-md px-3 py-1.5 text-sm font-semibold transition-colors', view === v ? 'bg-surface-2 text-text' : 'text-muted hover:text-text')}>
            {v === 'notOn' && notOnCount !== undefined ? t('ModulesViews.notOn.tab', { n: fmtNumber(notOnCount) }) : t(`ModulesViews.views.${v}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Nested switches: which features fold under which module (the catalog's gate), among the switches shown. */
export function nestingOf(modules: ModuleSetting[]) {
  const catalog = buildModuleCatalog();
  const shown = new Set<string>(modules.map((m) => m.id));
  const gate = new Map<string, string>(catalog.modules.filter((m) => m.gate && shown.has(m.id) && shown.has(m.gate)).map((m) => [m.id, m.gate!]));
  // The list folds one level only (SWITCH-CHAIN-001): a switch whose gate folds under another one stays at the top level,
  // held while its gate is off, so a third-level switch (beta_to_test under beta_hq under beta_builder_scorecard) is
  // never dropped from the list.
  const fold = new Map<string, string>([...gate].filter(([, g]) => !gate.has(g)));
  const byId = new Map<string, ModuleSetting>(modules.map((m) => [m.id, m]));
  return {
    /** The switch that holds this one (its gate), when that switch is shown too. */
    gateOf: (id: string) => byId.get(gate.get(id) ?? ''),
    /** The switches that fold under this one. */
    kidsOf: (id: string) => modules.filter((m) => fold.get(m.id) === id),
    /** Shown at the top level: not folded under another switch. */
    isTop: (id: string) => !fold.has(id),
  };
}

/**
 * A module and the features that fold under it: its own row, then an arrow with "3 of 4 on" that opens and shuts the list
 * (open to start; remembered in this browser). While the module is off its features are greyed and held as they are.
 * `head` replaces the row for an always-on core area, which has no switch.
 */
export function FoldOut({ id, name, parentOn, head, kids, counted = kids, renderRow, held = false, extra }: {
  id: string; name: string; parentOn: boolean; head: ReactNode; kids: ModuleSetting[]; renderRow: RenderRow; held?: boolean;
  extra?: (m: ModuleSetting) => ReactNode;
  /** The features the count is over, when only some of them are listed here (a Status column, a menu group). */
  counted?: ModuleSetting[];
}) {
  const { t } = useT('admin');
  const key = `admin-modules-fold-${id}`;
  const open = useLayoutStore((s) => s.openGroups[key] ?? true);
  const setOpen = useLayoutStore((s) => s.setGroupOpen);
  const on = counted.filter((k) => k.on).length;
  const count = t('ModulesViews.fold.count', { on: fmtNumber(on), total: fmtNumber(counted.length) });
  const listId = `fold-${id}`;
  return (
    <li key={id} className="list-none" data-fold={id}>
      {head}
      <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(key, !open)}
        aria-label={t('ModulesViews.fold.toggle', { name, summary: count })}
        className="-mt-2 mb-3 inline-flex items-center gap-1.5 rounded text-sm text-muted hover:text-text">
        <Icon name="chevron" className={clsx('size-4 shrink-0 transition-transform duration-150', open ? '' : '-rotate-90 rtl:rotate-90')} />
        <span>{count}</span>
      </button>
      {open && (
        <ul id={listId} aria-label={t('ModulesViews.featuresOf', { name })} className="ms-4 mb-2 divide-y divide-line border-s border-line ps-4 sm:ms-6">
          {!parentOn && <li className="py-3 text-xs text-muted">{t('ModulesViews.fold.held', { parent: name })}</li>}
          {kids.map((k) => renderRow(k, held || !parentOn, extra?.(k)))}
        </ul>
      )}
    </li>
  );
}

/**
 * Rows for a list of switches with nesting: each module with the features in the same list folded under it. A feature
 * whose module is listed elsewhere (another menu group or column) stays where it is, greyed and held while that module is
 * off. `all` is every switch (for the module's state); `extra` adds to a row (its code, say); `held` holds every row.
 */
export function nestedRows(modules: ModuleSetting[], all: ModuleSetting[], renderRow: RenderRow, label: (m: ModuleSetting) => string,
  opts: { held?: boolean; extra?: (m: ModuleSetting) => ReactNode; offNote?: (module: ModuleSetting) => ReactNode } = {}): ReactNode[] {
  const nest = nestingOf(all);
  const listed = new Set<string>(modules.map((m) => m.id));
  return modules.filter((m) => nest.isTop(m.id) || !listed.has(nest.gateOf(m.id)?.id ?? '')).map((m) => {
    const kids = nest.kidsOf(m.id).filter((k) => listed.has(k.id));
    const gate = nest.gateOf(m.id);
    const held = opts.held || Boolean(gate && !gate.on);
    const extra = <>{opts.extra?.(m)}{gate && !gate.on && opts.offNote?.(gate)}</>;
    return kids.length
      ? <FoldOut key={m.id} id={m.id} name={label(m)} parentOn={m.on} kids={kids} counted={nest.kidsOf(m.id)} renderRow={renderRow} held={opts.held} extra={opts.extra}
        head={<ul>{renderRow(m, held, extra)}</ul>} />
      : renderRow(m, held, extra);
  });
}

/** A switch's name as Admin shows it, and the note under a feature whose module is off. */
export function useModuleWords() {
  const { t } = useT('admin');
  const label = (m: ModuleSetting) => t(`modules.${m.id}.label`, { defaultValue: m.label, name: MEMBER_SCORE_NAME });
  const offNote = (module: ModuleSetting) => <span className="mt-0.5 block text-xs text-tungsten">{t('ModulesViews.parentOff', { parent: label(module) })}</span>;
  return { label, offNote };
}

const Code = ({ code }: { code: string }) => <span className="ms-2 rounded border border-line px-1.5 py-0.5 align-middle font-mono text-[11px] text-muted">{code}</span>;

function useCatalogRows(modules: ModuleSetting[]) {
  const catalog = buildModuleCatalog();
  const setting = new Map(modules.map((m) => [m.id, m]));
  const meta = new Map<string, CatalogModule>(catalog.modules.map((m) => [m.id, m]));
  return { catalog, setting, meta };
}

/** Level: Core areas (no switch), Modules with their Features folded under them, Connectors, Apps, Lab. */
export function LevelView({ modules, renderRow }: { modules: ModuleSetting[]; renderRow: RenderRow }) {
  const { t } = useT('admin');
  const { catalog, setting, meta } = useCatalogRows(modules);
  const { label: nameOf, offNote } = useModuleWords();
  const nest = nestingOf(modules);
  const label = (id: string) => { const s = setting.get(id as CommunityModuleId); return s ? nameOf(s) : catalog.core.find((c) => c.id === id)?.label ?? id; };
  /** The features listed under a module or core area (connectors, apps and lab keep their own sections). */
  const featuresOf = (id: string) => catalog.modules.filter((m) => m.parent === id && m.level === 'feature')
    .map((m) => setting.get(m.id as CommunityModuleId)).filter((m): m is ModuleSetting => Boolean(m));
  const extra = (m: ModuleSetting) => <Code code={meta.get(m.id)?.code ?? m.id} />;
  const row = (m: CatalogModule): ReactNode => {
    const s = setting.get(m.id as CommunityModuleId);
    if (!s) return null;
    const gate = nest.gateOf(s.id);
    const head = renderRow(s, Boolean(gate && !gate.on), <>{extra(s)}{gate && !gate.on && offNote(gate)}</>);
    const kids = featuresOf(m.id);
    return kids.length
      ? <FoldOut key={m.id} id={m.id} name={label(m.id)} parentOn={s.on} kids={kids} renderRow={renderRow} extra={extra} head={<ul>{head}</ul>} />
      : head;
  };
  const section = (level: ModuleLevel, body: ReactNode, count: number) => (
    <section key={level} aria-labelledby={`level-${level}`} className="mt-6">
      <h3 id={`level-${level}`} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
        {t(`ModulesViews.levels.${level}`)} · {fmtNumber(count)}
      </h3>
      <p className="mt-1 text-xs text-muted">{t(`ModulesViews.levelHints.${level}`)}</p>
      {body}
    </section>
  );
  const top = (level: ModuleLevel) => catalog.modules.filter((m) => m.level === level && (level !== 'feature'));
  return (
    <div data-view="level">
      {section('core', (
        <ul className="mt-2 divide-y divide-line">
          {catalog.core.map((c) => {
            const name = t(`ModulesViews.core.${c.id}`, { defaultValue: label(c.id) });
            const head = <p className="py-3 font-medium">{name}<Code code={c.code} /></p>;
            const kids = featuresOf(c.id);
            return kids.length
              ? <FoldOut key={c.id} id={c.id} name={name} parentOn kids={kids} renderRow={renderRow} extra={extra} head={head} />
              : <li key={c.id} className="list-none">{head}</li>;
          })}
        </ul>
      ), catalog.core.length)}
      {(['module', 'connector', 'app', 'lab'] as const).map((level) => {
        const items = top(level);
        const featureCount = level === 'module' ? catalog.modules.filter((m) => m.level === 'feature' && meta.get(m.parent ?? '')?.level === 'module').length : 0;
        return section(level, <ul className="mt-2 divide-y divide-line">{items.map(row)}</ul>, items.length + featureCount);
      })}
    </div>
  );
}

/**
 * Status: On, Off and Needs setup (a connector whose keys or settings aren't saved; it can't be turned on yet). A feature
 * counts as on only while its module is on too, so one switched on under a module that is off is listed under Off, held.
 */
export function StatusView({ modules, renderRow }: { modules: ModuleSetting[]; renderRow: RenderRow }) {
  const { t } = useT('admin');
  const { data: setup } = useQuery({ queryKey: ['module-setup'], queryFn: getModuleSetup, staleTime: 60_000 });
  const { meta } = useCatalogRows(modules);
  const { label, offNote } = useModuleWords();
  const nest = nestingOf(modules);
  const effective = (m: ModuleSetting) => m.on && (nest.gateOf(m.id)?.on ?? true);
  const needs = (m: ModuleSetting) => !m.on && Boolean(setup?.has(m.id));
  const columns = [
    { id: 'on', items: modules.filter(effective) },
    { id: 'off', items: modules.filter((m) => !effective(m) && !needs(m)) },
    { id: 'needsSetup', items: modules.filter(needs) },
  ] as const;
  const extra = (m: ModuleSetting) => <Code code={meta.get(m.id)?.code ?? m.id} />;
  return (
    <div data-view="status" className="mt-6 grid gap-6 md:grid-cols-3">
      {columns.map((c) => (
        <section key={c.id} aria-labelledby={`status-${c.id}`} className="min-w-0">
          <h3 id={`status-${c.id}`} className={clsx('text-[11px] font-semibold uppercase tracking-[0.14em]', c.id === 'on' ? 'text-success' : c.id === 'needsSetup' ? 'text-tungsten' : 'text-muted')}>
            {t(`ModulesViews.status.${c.id}`)} · {fmtNumber(c.items.length)}
          </h3>
          {c.items.length ? (
            <ul className="mt-2 divide-y divide-line">{nestedRows([...c.items], modules, renderRow, label, { extra, offNote })}</ul>
          ) : <p className="mt-2 text-sm text-muted">{t('ModulesViews.status.none')}</p>}
        </section>
      ))}
    </div>
  );
}

/** Recently changed: who turned what on or off, and when, newest first; Undo flips it back with the same switch. */
export function RecentView({ viewer, modules, pending, onUndo }: { viewer: Viewer; modules: ModuleSetting[]; pending: boolean; onUndo: (id: CommunityModuleId, on: boolean) => void }) {
  const { t } = useT('admin');
  const { data: changes, isLoading } = useQuery({ queryKey: ['module-changes', viewer.member?.id], queryFn: () => getModuleChanges(viewer) });
  const setting = new Map(modules.map((m) => [m.id as string, m]));
  if (isLoading) return <p role="status" className="mt-6 text-sm text-muted">{t('ModulesViews.recent.loading')}</p>;
  if (!changes?.length) return <p className="mt-6 text-sm text-muted">{t('ModulesViews.recent.empty')}</p>;
  return (
    <ol data-view="recent" aria-label={t('ModulesViews.views.recent')} className="mt-6 divide-y divide-line">
      {changes.map((c) => {
        const s = setting.get(c.module);
        const name = s?.label ?? c.module;
        const who = c.actor?.name || t('ModulesViews.recent.someone');
        // Undo only while the switch is still as this change left it (a later change already moved it).
        const canUndo = Boolean(s) && s!.on === c.on;
        return (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
            <div className="min-w-0 flex-1 break-words">
              <p className="text-sm">{t(c.on ? 'ModulesViews.recent.turnedOn' : 'ModulesViews.recent.turnedOff', { who, module: name })}</p>
              <p className="text-xs text-muted"><time dateTime={c.at}>{fmtDateTime(c.at)}</time></p>
            </div>
            {canUndo && (
              <Button type="button" variant="ghost" disabled={pending} aria-label={t('ModulesViews.recent.undoLabel', { module: name })}
                onClick={() => onUndo(c.module as CommunityModuleId, !c.on)}>
                {t('ModulesViews.recent.undo')}
              </Button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Why a switch is not in effect, in the order "Not on" lists them. */
export type NotOnReason = 'needsSetup' | 'switchedOff' | 'parentOff';
const REASON_ORDER: NotOnReason[] = ['needsSetup', 'switchedOff', 'parentOff'];

/** Every switch that is not in effect (its own switch off, or its module off), for the "Not on" count and list. */
export function notOnList(modules: ModuleSetting[], setup: Set<string> | undefined) {
  const nest = nestingOf(modules);
  const rows: { m: ModuleSetting; reason: NotOnReason; parent?: ModuleSetting }[] = [];
  for (const m of modules) {
    const parent = nest.gateOf(m.id);
    if (!m.on) rows.push({ m, reason: setup?.has(m.id) ? 'needsSetup' : 'switchedOff' });
    else if (parent && !parent.on) rows.push({ m, reason: 'parentOff', parent });
  }
  return rows.sort((a, b) => REASON_ORDER.indexOf(a.reason) - REASON_ORDER.indexOf(b.reason));
}

/**
 * Not on (Dec 13, 2026, the owner): one list of every switch not in effect, needs setup first, then switched off, then
 * off because its module is off. Each says why, and who last turned it (or its module) off and when. Turn on uses the
 * same audited switch; for a feature held by its module it turns the module on, after naming the others that come back.
 */
export function NotOnView({ viewer, modules, pending, onTurnOn }: {
  viewer: Viewer; modules: ModuleSetting[]; pending: boolean; onTurnOn: (id: CommunityModuleId) => void;
}) {
  const { t } = useT('admin');
  const { data: setup } = useQuery({ queryKey: ['module-setup'], queryFn: getModuleSetup, staleTime: 60_000 });
  const { data: changes } = useQuery({ queryKey: ['module-changes', viewer.member?.id], queryFn: () => getModuleChanges(viewer) });
  const { meta } = useCatalogRows(modules);
  const { label } = useModuleWords();
  const nest = nestingOf(modules);
  const [confirming, setConfirming] = useState<string | null>(null);
  const rows = notOnList(modules, setup);
  if (!rows.length) return <p className="mt-6 text-sm text-muted">{t('ModulesViews.notOn.empty')}</p>;
  /** The last change that switched this one off, if it is still the latest. */
  const offBy = (id: string) => { const c = changes?.find((x) => x.module === id); return c && !c.on ? c : undefined; };
  return (
    <ul data-view="notOn" aria-label={t('ModulesViews.views.notOn')} className="mt-6 divide-y divide-line">
      {rows.map(({ m, reason, parent }) => {
        const info = meta.get(m.id);
        const group = GROUP_OF_MODULE.get(m.id);
        const off = offBy(parent?.id ?? m.id);
        const target = parent ?? m;
        const others = parent ? nest.kidsOf(parent.id).filter((k) => k.on && k.id !== m.id).map(label) : [];
        const asking = confirming === m.id;
        return (
          <li key={m.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3">
            <div className="min-w-0 flex-1 break-words">
              <p className="font-medium">{label(m)}{info && <Code code={info.code} />}</p>
              <p className="text-xs text-muted">
                {info && t(`ModulesViews.notOn.level.${info.level}`)}{group && <> · {t(`ModulesPanel.groups.${group}`, { defaultValue: group })}</>}
              </p>
              <p className={clsx('mt-0.5 text-sm', reason === 'needsSetup' ? 'text-tungsten' : 'text-muted')}>
                {reason === 'parentOff' ? t('ModulesViews.notOn.parentOff', { parent: label(parent!) }) : t(`ModulesViews.notOn.${reason}`)}
              </p>
              {off && (
                <p className="text-xs text-muted">
                  {t('ModulesViews.notOn.by', { who: off.actor?.name || t('ModulesViews.recent.someone') })} · <time dateTime={off.at}>{fmtDateTime(off.at)}</time>
                </p>
              )}
              {asking && (
                <div role="group" aria-label={t('ModulesViews.notOn.confirmLabel', { parent: label(target) })} className="mt-2 rounded-lg border border-line bg-surface-2 p-3 text-sm">
                  <p>{others.length ? t('ModulesViews.notOn.confirmOthers', { parent: label(target), others: others.join(', ') }) : t('ModulesViews.notOn.confirmAlone', { parent: label(target) })}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button type="button" disabled={pending} onClick={() => { setConfirming(null); onTurnOn(target.id); }}>{t('ModulesViews.notOn.turnOnParent', { parent: label(target) })}</Button>
                    <Button type="button" variant="ghost" onClick={() => setConfirming(null)}>{t('ModulesViews.notOn.cancel')}</Button>
                  </div>
                </div>
              )}
            </div>
            {reason !== 'needsSetup' && !asking && (
              <Button type="button" variant="ghost" disabled={pending}
                aria-label={reason === 'parentOff' ? t('ModulesViews.notOn.turnOnParent', { parent: label(target) }) : t('ModulesViews.notOn.turnOnLabel', { module: label(m) })}
                onClick={() => (reason === 'parentOff' ? setConfirming(m.id) : onTurnOn(m.id))}>
                {reason === 'parentOff' ? t('ModulesViews.notOn.turnOnParent', { parent: label(target) }) : t('ModulesViews.notOn.turnOn')}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
