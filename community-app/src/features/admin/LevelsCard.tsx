import { getAdminSettings, getModuleAccessRule } from '@/core/api';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { isAccessModule, isAdminsOnly } from '@/core/membership/moduleAccess';
import { levelAllows } from '@/core/membership/levels';
import { TIERS, talentCreatorName, talentCreatorPrice, type Tier } from '@/core/membership/tiers';
import type { LevelId } from '@/core/modules/kitTypes';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Card } from '@/design-system';
import { fmtList, useT } from '@/core/i18n';
import { MEMBER_SCORE_NAME } from '@/core/memberScore';

/**
 * Member levels (PLUS-001): each level, what it unlocks, and which modules it opens with the rules saved below. The owner
 * sets a module's level in its "Who can use it" box; this card reads those same rules, so it always matches them.
 * Looks only: nothing is charged here. Members choose and pay for a path in Settings › Membership (PLUS-002): Talent &
 * Creator while collective_plus is on; Studio not yet.
 */
export function LevelsCard({ plusOn }: { plusOn: boolean }) {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-settings', account.id, version], queryFn: () => getAdminSettings(viewer), placeholderData: keepPreviousData });
  const modules = (data?.modules ?? []).filter((m) => isAccessModule(m.id));
  const label = (id: string, fallback: string) => t(`modules.${id}.label`, { defaultValue: fallback, name: MEMBER_SCORE_NAME });
  const opens = (held: readonly LevelId[]) => modules.filter((m) => {
    if (!isAccessModule(m.id)) return false;
    const rule = getModuleAccessRule(m.id);
    return !isAdminsOnly(rule) && levelAllows(rule, held, plusOn);
  });
  const atCommunity = new Set(opens(['community']).map((m) => m.id));
  const added = (held: readonly LevelId[]) => opens(held).filter((m) => !atCommunity.has(m.id));
  const words = (list: { id: string; label: string; on: boolean }[]) => list.length
    ? fmtList(list.map((m) => (m.on ? label(m.id, m.label) : t('LevelsCard.offModule', { name: label(m.id, m.label) }))))
    : t('LevelsCard.none');

  const row = (key: string, name: string, price: string | null, unlocks: string[], held: readonly LevelId[], note?: string) => (
    <li key={key} className="py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="font-medium">{name}</h3>
        {price && <span className="text-xs text-muted">{price}</span>}
      </div>
      {note && <p className="text-xs text-muted">{note}</p>}
      {unlocks.length > 0 && <p className="mt-1 text-sm text-muted">{t('LevelsCard.unlocks', { list: fmtList(unlocks) })}</p>}
      {(key !== 'talent_creator' || plusOn) && <p className="mt-1 text-sm text-muted">
        {held[0] === 'community'
          ? t('LevelsCard.modulesEveryone', { list: words(opens(held)) })
          : t('LevelsCard.modulesAdded', { list: words(added(held)) })}
      </p>}
    </li>
  );

  const tier = (id: Tier['id']) => TIERS.find((x) => x.id === id)!;
  const levelRow = (x: Tier) => row(x.id, x.name, x.price, x.unlocks, [x.id]);
  return (
    <Card as="section" aria-labelledby="levels-title" className="p-6">
      <h2 id="levels-title" className="font-display text-3xl">{t('LevelsCard.title')}</h2>
      <p className="mt-1 text-sm text-muted">{t('LevelsCard.intro')}</p>
      <p className="mt-2 text-sm">{plusOn ? t('LevelsCard.separate') : t('LevelsCard.ladder')}</p>
      <ul className="mt-3 divide-y divide-line">
        {TIERS.filter((x) => x.id !== 'studio').map(levelRow)}
        {row('talent_creator', talentCreatorName(), talentCreatorPrice(), [], ['talent', 'filmmaker'],
          plusOn ? t('LevelsCard.talentCreatorOn', { talent: tier('talent').name, creator: tier('filmmaker').name })
            : t('LevelsCard.talentCreatorOff'))}
        {row('studio', tier('studio').name, tier('studio').price, tier('studio').unlocks, ['studio'], t('LevelsCard.studioSoon'))}
      </ul>
      <p className="mt-2 text-xs text-muted">{t('LevelsCard.howToChange')}</p>
    </Card>
  );
}
