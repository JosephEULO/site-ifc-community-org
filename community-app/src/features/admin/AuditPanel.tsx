import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import clsx from 'clsx';
import { getAuditLog, type AuditRow } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { Card, Skeleton, TextArrow } from '@/design-system';
import { t, useT } from '@/core/i18n';

const areas: { id: AuditRow['area'] | 'all' }[] = [
  { id: 'all' },
  { id: 'lab' },
  { id: 'module' },
  { id: 'space' },
  { id: 'role' },
  { id: 'event' },
  { id: 'project' },
  { id: 'member' },
  { id: 'content' },
  { id: 'invite' },
  { id: 'site' },
  { id: 'trash' },
  { id: 'support' },
  { id: 'operations' },
  // Audit M4: sign-in takeovers and View as, with when each View as ended.
  { id: 'access' },
];

/** One log for approvals and every settings change, newest first. */
export function AuditPanel({ limit, compact = false }: { limit?: number; compact?: boolean }) {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [area, setArea] = useState<(typeof areas)[number]['id']>('all');
  const { data } = useQuery({ queryKey: ['audit', account.id, version], queryFn: () => getAuditLog(viewer), placeholderData: keepPreviousData });
  if (!data) return <Skeleton className="h-40" />;
  const rows = data.filter((r) => area === 'all' || r.area === area).slice(0, limit);

  return (
    <Card as="section" className="p-6">
      <h2 className="font-display text-3xl">{compact ? t('AuditPanel.recent') : t('AuditPanel.title')}</h2>
      <p className="mt-1 text-sm text-muted">{t('AuditPanel.intro')}</p>
      {!compact && (
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t('AuditPanel.filter')}>
          {areas.map((a) => (
            <button key={a.id} type="button" aria-pressed={area === a.id} onClick={() => setArea(a.id)}
              className={clsx('label-caps border px-3 py-2 transition', area === a.id ? 'border-tungsten bg-surface-2 text-text' : 'border-line text-muted hover:text-tungsten')}>
              {t(`AuditPanel.areas.${a.id}`)}
            </button>
          ))}
        </div>
      )}
      {rows.length === 0 ? <p className="mt-4 text-sm text-muted">{t('AuditPanel.nothing')}</p> : (
        <ol className="mt-4 divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:gap-4">
              <time dateTime={r.at} className="shrink-0 text-xs text-muted sm:w-28">{timeAgo(r.at)}</time>
              <span>
                <span className="font-medium">{r.summary}</span>
                <span className="text-muted"> · {r.actor?.displayName ?? t('AuditPanel.unknown')}</span>
                {r.detail && <span className="mt-0.5 block text-xs text-text/75">{r.detail}</span>}
                {!compact && <BeforeAfter before={r.before} after={r.after} />}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

/** Field names in the log, keyed by the field (each language has its own words in admin.json, AuditPanel.fields). */
const FIELD_KEYS: Record<string, string> = {
  startsAt: 'startsAt', spaceId: 'spaceId', moderatorIds: 'moderatorIds', lookingFor: 'lookingFor', displayName: 'displayName', starts_at: 'startsAt',
  space_id: 'spaceId', looking_for: 'lookingFor', display_name: 'displayName', trashed_at: 'trashedAt',
};
const fieldWord = (k: string) => {
  const plain = k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return FIELD_KEYS[k] ? t(`admin:AuditPanel.fields.${FIELD_KEYS[k]}`) : plain;
};
function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return t('admin:AuditPanel.empty');
  const text = typeof v === 'string' ? v : Array.isArray(v) ? (v.length ? v.join(', ') : t('admin:AuditPanel.none')) : JSON.stringify(v);
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

/** The old and new values of an admin edit, one line per field, behind a toggle. */
function BeforeAfter({ before, after }: { before?: Record<string, unknown> | null; after?: Record<string, unknown> | null }) {
  const { t } = useT('admin');
  // Fields that didn't change (such as which module a switch line is about) add nothing here.
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
    .filter((k) => !(before && after && k in before && k in after && JSON.stringify(before[k]) === JSON.stringify(after[k])));
  if (!keys.length) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer text-tungsten">{t('AuditPanel.beforeAfter')}</summary>
      <dl className="mt-1 grid gap-x-3 gap-y-1 sm:grid-cols-[9rem_1fr]">
        {keys.map((k) => (
          <div key={k} className="contents">
            <dt className="text-muted">{fieldWord(k)}</dt>
            <dd><span className="line-through decoration-text/40">{show(before?.[k])}</span> <span aria-hidden><TextArrow /></span><span className="sr-only">{t('AuditPanel.changedTo')}</span> {show(after?.[k])}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
