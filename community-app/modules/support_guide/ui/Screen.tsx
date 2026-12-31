/**
 * Audrey, the Support Guide (GUIDE-001; owner, Dec 23, 2026; named by him Dec 31), the first guide of the tifc member support team. For the Super Admin
 * alone while it is being tested: try it, approve its answers, and read its whole log with what waits for a person first.
 */
import { useState } from 'react';
import { EmptyState, PageHeader, isSuperAdmin, moduleNamespace, useT, useViewer } from '@/core/public';
import { api as live, type Api } from '../client/api';
import { AnswersTab } from './AnswersTab';
import { LogTab } from './LogTab';
import { TryIt } from './TryIt';

const TABS = ['try', 'answers', 'log'] as const;

export default function Screen({ api = live, start = 'try' }: { api?: Api; start?: (typeof TABS)[number] }) {
  const { t } = useT(moduleNamespace('support_guide'));
  const { viewer } = useViewer();
  const [tab, setTab] = useState<(typeof TABS)[number]>(start);
  if (!isSuperAdmin(viewer)) return <EmptyState page title={t('screen.notOpen')}>{t('screen.notOpenBody')}</EmptyState>;
  return (
    <>
      <PageHeader title={t('screen.title')}>{t('screen.intro')}</PageHeader>
      <div className="flex flex-col gap-5">
        <div role="group" aria-label={t('screen.parts')} className="flex flex-wrap gap-1 self-start rounded-xl border border-line bg-surface p-1.5">
          {TABS.map((x) => (
            <button key={x} type="button" aria-pressed={tab === x} onClick={() => setTab(x)}
              className={`rounded-lg px-3.5 py-2 text-sm transition ${tab === x ? 'bg-pick font-semibold text-on-pick' : 'text-text hover:bg-surface-2'}`}>{t(`tabs.${x}`)}</button>
          ))}
        </div>
        {tab === 'try' ? <TryIt api={api} /> : tab === 'answers' ? <AnswersTab api={api} /> : <LogTab api={api} />}
      </div>
    </>
  );
}
