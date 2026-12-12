import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import clsx from 'clsx';
import { emailUsage, usageLevel, usagePercent, type SenderUsage, type UsageCount } from '@/core/emailUsage';
import { useViewer } from '@/core/auth/useViewer';
import { Card, Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';

const BAR: Record<string, string> = { ok: 'bg-success', warn: 'bg-gold', high: 'bg-danger' };

/**
 * Admin, API keys: the Email senders card (Super Admin, read-only). Emails sent today and this month by Brevo and the
 * fallbacks, against each plan's limit (green under 70%, amber 70–90%, red over 90%), how often a fallback sent
 * instead of Brevo, and what couldn't be sent today. Shows nothing for anyone else, or where there's no tally.
 */
export function EmailSendersCard() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const headingId = useId();
  const { data, isLoading } = useQuery({ queryKey: ['email-usage', viewer.member?.id ?? null], queryFn: () => emailUsage(viewer) });
  if (isLoading) return <Skeleton className="h-40" />;
  if (!data) return null;
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col gap-4 p-5">
      <div>
        <h3 id={headingId} className="font-display text-2xl">{t('EmailSendersCard.title')}</h3>
        <p className="mt-1 text-sm text-muted">{t('EmailSendersCard.intro', { day: data.day })}</p>
      </div>
      <ul className="flex flex-col gap-4" aria-label={t('EmailSendersCard.senders')}>
        {data.providers.map((p) => <li key={p.id}><SenderRow p={p} /></li>)}
      </ul>
      <dl className="grid gap-2 border-t border-line pt-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted">{t('EmailSendersCard.fallbackSends')}</dt>
          <dd>{t('EmailSendersCard.todayMonth', { day: data.fallbackSends.day, month: data.fallbackSends.month })}</dd>
        </div>
        <div>
          <dt className="text-muted">{t('EmailSendersCard.notSent')}</dt>
          <dd className={data.notSent.failed + data.notSent.waiting + data.notSent.notConfigured > 0 ? 'text-danger' : undefined}>
            {t('EmailSendersCard.notSentCounts', data.notSent)}
          </dd>
        </div>
      </dl>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">{t('EmailSendersCard.howCounted')}</summary>
        <ul className="mt-2 list-disc pl-5">
          {data.countingSince && <li>{t('EmailSendersCard.countingSince', { day: data.countingSince })}</li>}
          {data.exactness.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </details>
    </Card>
  );
}

function SenderRow({ p }: { p: SenderUsage }) {
  const { t } = useT('admin');
  const off = p.role === 'fallback' && (!p.connected || !p.inChain);
  return (
    <div className="flex flex-col gap-2" aria-label={p.label}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">
          {p.label} <span className="text-xs text-muted">{t(p.role === 'primary' ? 'EmailSendersCard.primary' : 'EmailSendersCard.fallback')}</span>
        </p>
        <p className="text-xs text-muted">
          {off ? t('EmailSendersCard.off') : p.connected ? t('EmailSendersCard.connected') : t('EmailSendersCard.notConnected')}
          {' · '}{t(p.exact ? 'EmailSendersCard.exact' : 'EmailSendersCard.approx')}
        </p>
      </div>
      {off && p.day.sent + p.month.sent === 0 ? null : (
        <div className="grid gap-2 sm:grid-cols-2">
          <Gauge label={t('EmailSendersCard.today')} count={p.day} name={p.label} />
          <Gauge label={t('EmailSendersCard.thisMonth')} count={p.month} name={p.label} />
        </div>
      )}
      <p className="text-xs text-muted">{p.note}</p>
    </div>
  );
}

function Gauge({ label, count, name }: { label: string; count: UsageCount; name: string }) {
  const { t } = useT('admin');
  const pct = usagePercent(count.sent, count.limit);
  const level = usageLevel(count.sent, count.limit);
  const text = count.limit ? t('EmailSendersCard.ofLimit', { sent: count.sent, limit: count.limit }) : t('EmailSendersCard.sentOnly', { sent: count.sent });
  return (
    <div>
      <p className="flex justify-between text-xs"><span className="text-muted">{label}</span><span>{text}</span></p>
      {pct !== null && level && (
        <div role="meter" aria-label={`${name}, ${label}`} aria-valuemin={0} aria-valuemax={count.limit ?? 0} aria-valuenow={count.sent}
          aria-valuetext={text} data-level={level} className="mt-1 h-2 w-full overflow-hidden rounded-full bg-surface-2">
          <div className={clsx('h-full rounded-full', BAR[level])} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
