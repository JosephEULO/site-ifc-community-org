/**
 * Admin > Modules, "View by" (Dec 13, 2026): four ways to look at the same switches.
 *   Menu group        today's layout (ModulesPanel)
 *   Level             Core, then Modules with their Features under them, Connectors, Apps and Lab, with codes
 *   Status            On, Off and Needs setup, with counts
 *   Recently changed  the last switch changes, who made them and when, each with Undo (the same switch, so it is audited)
 * The choice is remembered per admin in this browser.
 */
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { getModuleChanges, getModuleSetup } from '@/core/api';
import type { CommunityModuleId } from '@/core/api/adminStore';
import { buildModuleCatalog, type CatalogModule } from '@/core/modules/catalog';
import type { ModuleLevel } from '@/core/modules/hierarchy';
import { fmtDateTime, fmtNumber, useT } from '@/core/i18n';
import { Button } from '@/design-system';
import type { Viewer } from '@/core/types';

export type ModulesView = 'menu' | 'level' | 'status' | 'recent';
export const MODULES_VIEWS: ModulesView[] = ['menu', 'level', 'status', 'recent'];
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

export function ViewByToggle({ view, onChange }: { view: ModulesView; onChange: (v: ModulesView) => void }) {
  const { t } = useT('admin');
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <span id="modules-view-by" className="text-sm text-muted">{t('ModulesViews.viewBy')}</span>
      <div role="group" aria-labelledby="modules-view-by" className="inline-flex flex-wrap rounded-lg border border-line bg-surface p-1">
        {MODULES_VIEWS.map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => onChange(v)}
            className={clsx('rounded-md px-3 py-1.5 text-sm font-semibold transition-colors', view === v ? 'bg-surface-2 text-text' : 'text-muted hover:text-text')}>
            {t(`ModulesViews.views.${v}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

const Code = ({ code }: { code: string }) => <span className="ms-2 rounded border border-line px-1.5 py-0.5 align-middle font-mono text-[11px] text-muted">{code}</span>;

function useCatalogRows(modules: ModuleSetting[]) {
  const catalog = buildModuleCatalog();
  const setting = new Map(modules.map((m) => [m.id, m]));
  const meta = new Map<string, CatalogModule>(catalog.modules.map((m) => [m.id, m]));
  return { catalog, setting, meta };
}

/** Level: Core areas (no switch), Modules with their Features, Connectors, Apps, Lab. */
export function LevelView({ modules, renderRow }: { modules: ModuleSetting[]; renderRow: RenderRow }) {
  const { t } = useT('admin');
  const { catalog, setting, meta } = useCatalogRows(modules);
  const label = (id: string) => setting.get(id as CommunityModuleId)?.label ?? catalog.core.find((c) => c.id === id)?.label ?? id;
  const childrenOf = (id: string) => catalog.modules.filter((m) => m.parent === id && m.level === 'feature');
  const extra = (m: CatalogModule) => {
    const parent = m.parent ? setting.get(m.parent as CommunityModuleId) : undefined;
    return <>
      <Code code={m.code} />
      {parent && !parent.on && <span className="mt-0.5 block text-xs text-tungsten">{t('ModulesViews.parentOff', { parent: parent.label })}</span>}
    </>;
  };
  const row = (m: CatalogModule): ReactNode => {
    const s = setting.get(m.id as CommunityModuleId);
    if (!s) return null;
    const kids = childrenOf(m.id);
    return kids.length ? (
      <li key={m.id} className="list-none">
        <ul>{renderRow(s, false, extra(m))}</ul>
        <ul aria-label={t('ModulesViews.featuresOf', { name: s.label })} className="ms-4 divide-y divide-line border-s border-line ps-4 sm:ms-6">{kids.map(row)}</ul>
      </li>
    ) : renderRow(s, false, extra(m));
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
          {catalog.core.map((c) => (
            <li key={c.id} className="list-none py-3">
              <p className="font-medium">{t(`ModulesViews.core.${c.id}`, { defaultValue: label(c.id) })}<Code code={c.code} /></p>
              {childrenOf(c.id).length > 0 && (
                <ul aria-label={t('ModulesViews.featuresOf', { name: label(c.id) })} className="ms-4 mt-2 divide-y divide-line border-s border-line ps-4 sm:ms-6">{childrenOf(c.id).map(row)}</ul>
              )}
            </li>
          ))}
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

/** Status: On, Off and Needs setup (a connector whose keys or settings aren't saved; it can't be turned on yet). */
export function StatusView({ modules, renderRow }: { modules: ModuleSetting[]; renderRow: RenderRow }) {
  const { t } = useT('admin');
  const { data: setup } = useQuery({ queryKey: ['module-setup'], queryFn: getModuleSetup, staleTime: 60_000 });
  const { meta } = useCatalogRows(modules);
  const needs = (m: ModuleSetting) => !m.on && Boolean(setup?.has(m.id));
  const columns = [
    { id: 'on', items: modules.filter((m) => m.on) },
    { id: 'off', items: modules.filter((m) => !m.on && !needs(m)) },
    { id: 'needsSetup', items: modules.filter(needs) },
  ] as const;
  return (
    <div data-view="status" className="mt-6 grid gap-6 md:grid-cols-3">
      {columns.map((c) => (
        <section key={c.id} aria-labelledby={`status-${c.id}`} className="min-w-0">
          <h3 id={`status-${c.id}`} className={clsx('text-[11px] font-semibold uppercase tracking-[0.14em]', c.id === 'on' ? 'text-success' : c.id === 'needsSetup' ? 'text-tungsten' : 'text-muted')}>
            {t(`ModulesViews.status.${c.id}`)} · {fmtNumber(c.items.length)}
          </h3>
          {c.items.length ? (
            <ul className="mt-2 divide-y divide-line">{c.items.map((m) => renderRow(m, false, <Code code={meta.get(m.id)?.code ?? m.id} />))}</ul>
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
