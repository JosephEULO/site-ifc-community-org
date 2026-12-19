import clsx from 'clsx';
import { Link } from 'react-router';
import type { FeatureModule } from '@/core/modules/registry';
import { useLayoutStore } from '@/core/layout';
import { groupModules } from '@/core/layout/navGroups';
import { Icon } from '@/design-system';
import { navIcon } from './navIcon';
import { useT } from '@/core/i18n';
import { useNavLabels } from './navLabels';
import { useNavHint } from '@/features/tour/NavHint';

/** One calm menu row: sentence-case label, small icon, a thin gold mark on the page you're on. */
function CalmItem({ module, active, onNavigate }: { module: FeatureModule; active: boolean; onNavigate?: () => void }) {
  const hint = useNavHint(module.id);
  const { t } = useT('app');
  const names = useNavLabels();
  return (
    <Link
      to={module.path}
      {...hint.props}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'relative flex min-h-9 items-center gap-3 rounded-md px-3 py-1.5 text-[14px] transition-colors duration-150',
        active ? 'bg-surface-2 font-medium text-text' : 'text-muted hover:bg-surface hover:text-text',
      )}
    >
      {active && <span aria-hidden className="absolute inset-y-2 start-0 w-0.5 rounded-full bg-tungsten" />}
      <Icon name={navIcon(module)} className={clsx('size-[18px] shrink-0', active ? 'text-tungsten' : 'opacity-80')} />
      <span className="min-w-0 break-words">{names.label(module)}</span>
      {module.status === 'coming-soon' && <span className="ms-auto shrink-0 text-[11px] text-muted">{t('Nav.soon')}</span>}
      {hint.node}
    </Link>
  );
}

/**
 * The calm side menu (layout module): the same pages as the classic menu, in a few short groups. Groups other
 * than the first open and close; the group holding the page you're on is always open, so you never lose your
 * place. What's open is remembered in this browser.
 */
export function CalmNav({ modules, activeId, label: labelProp, collapsible = true, onNavigate }: {
  modules: FeatureModule[]; activeId: string | undefined; label?: string; collapsible?: boolean; onNavigate?: () => void;
}) {
  const { t } = useT('app');
  const names = useNavLabels();
  const label = labelProp ?? t('AppShell.main');
  const openGroups = useLayoutStore((s) => s.openGroups);
  const setGroupOpen = useLayoutStore((s) => s.setGroupOpen);
  const groups = groupModules(modules);
  return (
    <nav aria-label={label} className="flex flex-col gap-4">
      {groups.map((g) => {
        const holdsActive = g.modules.some((m) => m.id === activeId);
        const open = !collapsible || !g.label || holdsActive || (openGroups[g.id] ?? false);
        const listId = `nav-group-${label.replace(/\s+/g, '-').toLowerCase()}-${g.id}`;
        return (
          <div key={g.id} className="flex flex-col gap-0.5">
            {g.label && (collapsible ? (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={listId}
                disabled={holdsActive}
                onClick={() => setGroupOpen(g.id, !open)}
                className="flex items-center justify-between gap-2 px-3 pb-1 text-start text-[12px] font-medium text-muted transition-colors hover:text-text disabled:cursor-default disabled:hover:text-muted"
              >
                <span className="min-w-0 break-words">{names.group(g.id, g.label)}</span>
                <Icon name="chevron" className={clsx('size-3.5 shrink-0 transition-transform duration-150', open ? '' : '-rotate-90 rtl:rotate-90')} />
              </button>
            ) : (
              <p className="px-3 pb-1 text-[12px] font-medium text-muted">{names.group(g.id, g.label)}</p>
            ))}
            {open && (
              <ul id={listId} className="flex flex-col gap-0.5">
                {g.modules.map((m) => <li key={m.id}><CalmItem module={m} active={m.id === activeId} onNavigate={onNavigate} /></li>)}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
