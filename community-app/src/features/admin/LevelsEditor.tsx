import { keepPreviousData, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { getAdminSettings, getModuleAccessRule, setModuleAccess } from '@/core/api';
import { saveLevelPrice, saveLevelWords } from '@/core/api/memberLevels';
import { adminStore } from '@/core/api/adminStore';
import { getTierPlans } from '@/core/billing';
import { isAccessModule, isAdminsOnly, type AccessModuleId, type TierId } from '@/core/membership/moduleAccess';
import { changeForLevel, levelsOf, STORED_LEVELS, TALENT_CREATOR_HELD } from '@/core/membership/levelModules';
import { levelAllows } from '@/core/membership/levelRules';
import { centsFrom, centsToField, LEVEL_NAME_MAX, priceInRange, type LevelWordId, type PaidLevelId } from '@/core/membership/levelWords';
import { builtInLevelName, builtInUnlocks, perMonth, talentCreatorName, talentCreatorPrice, talentCreatorUnlocks, TIERS, tierName, type Tier } from '@/core/membership/tiers';
import type { WriteResult } from '@/core/profile/schema';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useLayoutStore } from '@/core/layout';
import { Button, Card, Icon } from '@/design-system';
import { fmtList, fmtMoney, fmtNumber, useT } from '@/core/i18n';
import { MEMBER_SCORE_NAME } from '@/core/memberScore';
import { AdminDialog, Errors, inputClass, labelClass } from './AdminDialog';
import { useAdminMutation } from './useAdminMutation';

type LevelModule = { id: AccessModuleId; label: string; on: boolean };

/**
 * Member levels, foldable and editable (MOD-001; owner, Dec 23, 2026: "Member levels in module should be editable and
 * collapsible as a section"), shown in place of the plain card (LevelsCard) while member_levels_editor is on. The section and
 * each level fold like the module groups below, and this browser remembers which are open. A Super Admin edits a level's
 * shown name, Unlocks list, monthly price (new sign-ups only, confirmed first) and the modules it opens. Module changes go
 * through setModuleAccess, the same setting as "Who can use it", worked out so that no other level changes (levelModules.ts).
 */
export function LevelsEditor({ plusOn }: { plusOn: boolean }) {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-settings', account.id, version], queryFn: () => getAdminSettings(viewer), placeholderData: keepPreviousData });
  const plans = useQuery({ queryKey: ['tier-plans', version], queryFn: getTierPlans, placeholderData: keepPreviousData });
  const open = useLayoutStore((s) => s.openGroups['admin-levels'] ?? false);
  const setGroupOpen = useLayoutStore((s) => s.setGroupOpen);
  const bodyId = useId();
  const modules = (data?.modules ?? []).flatMap((m): LevelModule[] => (isAccessModule(m.id)
    ? [{ id: m.id, on: m.on, label: t(`modules.${m.id}.label`, { defaultValue: m.label, name: MEMBER_SCORE_NAME }) }] : []));
  const forEveryone = modules.filter((m) => levelAllows(getModuleAccessRule(m.id), ['community'], plusOn));
  const admins = modules.filter((m) => isAdminsOnly(getModuleAccessRule(m.id)));
  const priceOf = (id: LevelWordId) => plans.data?.find((p) => p.tier === id)?.priceCents ?? null;
  const tier = (id: Tier['id']) => TIERS.find((x) => x.id === id)!;
  const level = (id: LevelWordId, held: readonly TierId[], note?: string) => {
    const cents = priceOf(id);
    const listed = id === 'talent_creator' ? talentCreatorPrice() : tier(id).price;
    return (
      <Level key={id} id={id} held={held} note={note} modules={modules} plusOn={plusOn} cents={cents} price={cents === null ? listed : perMonth(cents)}
        name={id === 'talent_creator' ? talentCreatorName() : tierName(id)} unlocks={id === 'talent_creator' ? talentCreatorUnlocks() : tier(id).unlocks} />
    );
  };

  return (
    <Card as="section" aria-labelledby="levels-title" className="p-4 sm:p-6">
      <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setGroupOpen('admin-levels', !open)} className="flex min-h-11 w-full min-w-0 items-center gap-2.5 text-start">
        <Chevron open={open} />
        <span className="min-w-0 break-words">
          <span id="levels-title" role="heading" aria-level={2} className="font-display text-3xl">{t('LevelsCard.title')}</span>
          {!open && data && <span className="mt-0.5 block text-sm text-muted">{t('LevelsEditor.summary', { levels: fmtNumber(STORED_LEVELS.length + 1), count: forEveryone.length, total: fmtNumber(modules.length) })}</span>}
        </span>
      </button>
      <div id={bodyId} hidden={!open}>
        <p className="mt-2 text-sm text-muted">{t('LevelsEditor.intro')}</p>
        <p className="mt-2 text-sm">{plusOn ? t('LevelsCard.separate') : t('LevelsCard.ladder')}</p>
        <div className="mt-4 flex flex-col gap-3">
          {level('community', ['community'])}
          {level('storyteller', ['storyteller'])}
          {level('talent', ['talent'])}
          {level('filmmaker', ['filmmaker'])}
          {level('talent_creator', TALENT_CREATOR_HELD, plusOn ? t('LevelsCard.talentCreatorOn', { talent: tierName('talent'), creator: tierName('filmmaker') }) : t('LevelsCard.talentCreatorOff'))}
          {level('studio', ['studio'], t('LevelsCard.studioSoon'))}
        </div>
        {admins.length > 0 && <p className="mt-3 text-xs text-muted">{t('LevelsEditor.adminsOnly', { list: fmtList(admins.map((m) => m.label)) })}</p>}
        <p className="mt-3 text-xs text-muted">{t('LevelsEditor.alwaysOpen')}</p>
      </div>
    </Card>
  );
}

function Chevron({ open }: { open: boolean }) {
  return <Icon name="chevron" className={clsx('size-4 shrink-0 text-muted transition-transform duration-150', open ? '' : '-rotate-90 rtl:rotate-90')} />;
}

interface LevelProps {
  id: LevelWordId; held: readonly TierId[]; note?: string; modules: LevelModule[]; plusOn: boolean;
  /** What a new sign-up pays now, in cents; null for Community or while it can't be read. */
  cents: number | null; price: string; name: string; unlocks: string[];
}

function Level(props: LevelProps) {
  const { id, held, note, modules, plusOn, price, name, unlocks } = props;
  const { t } = useT('admin');
  const key = `admin-level-${id}`;
  const open = useLayoutStore((s) => s.openGroups[key] ?? false);
  const setGroupOpen = useLayoutStore((s) => s.setGroupOpen);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const bodyId = useId();
  // Back to Edit when the form closes, so a keyboard stays where it was.
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const both = id === 'talent_creator';
  const own = !both || plusOn;
  const opens = modules.filter((m) => { const rule = getModuleAccessRule(m.id); return !isAdminsOnly(rule) && levelAllows(rule, held, plusOn); });
  return (
    <section aria-label={name} className="rounded-xl border border-line bg-surface-2/40">
      <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setGroupOpen(key, !open)} className="flex min-h-11 w-full min-w-0 items-center gap-2.5 px-4 py-3 text-start">
        <Chevron open={open} />
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
          <span className="min-w-0 break-words">
            <span role="heading" aria-level={3} className="font-medium">{name}</span>{' '}
            {own && <span className="inline-block text-sm text-muted">{t('LevelsEditor.opens', { count: opens.length })}</span>}
          </span>
          <span className="text-sm tabular-nums text-muted">{price}</span>
        </span>
      </button>
      <div id={bodyId} hidden={!open} className="border-t border-line px-4 py-4">
        {note && <p className="mb-3 text-xs text-muted">{note}</p>}
        {editing ? <LevelForm {...props} onClose={(ok) => { setEditing(false); setSaved(ok); }} /> : (
          <>
            {unlocks.length > 0 && <p className="text-sm text-muted">{t('LevelsCard.unlocks', { list: fmtList(unlocks) })}</p>}
            {own && (
              <>
                <p className="mt-2 text-sm font-medium">{t('LevelsEditor.modules')}</p>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {opens.map((m) => <li key={m.id} className="rounded-md border border-line bg-surface px-2 py-1 text-sm">{m.on ? m.label : t('LevelsCard.offModule', { name: m.label })}</li>)}
                  {opens.length === 0 && <li className="text-sm text-muted">{t('LevelsCard.none')}</li>}
                </ul>
              </>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button ref={editButton} type="button" aria-label={t('LevelsEditor.editLevel', { name })} onClick={() => { setSaved(false); setEditing(true); }}
                className="label-caps min-h-11 border border-line bg-surface px-4 py-2 text-tungsten hover:border-tungsten">{t('LevelsEditor.edit')}</button>
              <span role="status" className="text-sm text-muted">{saved ? t('LevelsEditor.saved') : ''}</span>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** One level's form. Only what was changed is sent, and each module's rule is worked out from the one saved at that moment. */
function LevelForm({ id, held, modules, plusOn, cents, name: shownName, unlocks: shownUnlocks, onClose }: LevelProps & { onClose: (saved: boolean) => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion); // follow a rule changed in "Who can use it" while this is open
  const [name, setName] = useState(shownName);
  const [unlocks, setUnlocks] = useState(shownUnlocks.join('\n'));
  const [price, setPrice] = useState(cents === null ? '' : centsToField(cents));
  const [wanted, setWanted] = useState<ReadonlyMap<AccessModuleId, boolean>>(new Map());
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ was: number; next: number } | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  useEffect(() => { first.current?.focus(); }, []);

  const both = id === 'talent_creator';
  const paid = id !== 'community';
  const names = { both: talentCreatorName(), talent: tierName('talent'), creator: tierName('filmmaker') };
  const builtInName = builtInLevelName(id);
  const change = (m: AccessModuleId, opens: boolean) => changeForLevel(m, getModuleAccessRule(m), id as TierId, opens, plusOn);
  const isOpen = (m: AccessModuleId) => levelAllows(getModuleAccessRule(m), held, plusOn);
  const alsoBoth = both ? [] : modules.filter((m) => { const want = wanted.get(m.id); if (want === undefined) return false; const c = change(m.id, want); return c.kind === 'change' && c.alsoTalentCreator; });

  /** Words, then modules one at a time, then the price: each its own save and its own audit line. The first refusal stops it. */
  async function saveAll(newPrice: { was: number; next: number } | null): Promise<WriteResult<true>> {
    let done = 0;
    const stop = (errors: string[]): WriteResult<true> => {
      if (done) useSession.getState().bumpStore();
      return { ok: false, errors: done ? [...errors, t('LevelsEditor.partly')] : errors };
    };
    const typedName = name.trim() === builtInName ? '' : name.trim();
    const lines = unlocks.split('\n').map((x) => x.trim()).filter(Boolean);
    const ownLines = sameList(lines, builtInUnlocks(id)) ? [] : lines;
    const saved = adminStore.levelEdits()[id];
    if (typedName !== (saved?.name ?? '') || !sameList(ownLines, saved?.unlocks ?? [])) {
      const r = await saveLevelWords(viewer, id, { name: typedName, unlocks: ownLines });
      if (!r.ok) return stop(r.errors);
      done += 1;
    }
    for (const [m, want] of wanted) {
      const c = change(m, want);
      if (c.kind !== 'change') continue;
      const r = await setModuleAccess(viewer, m, c.rule);
      if (!r.ok) return stop(r.errors);
      done += 1;
    }
    if (newPrice) {
      const r = await saveLevelPrice(viewer, id as PaidLevelId, newPrice.next, newPrice.was);
      if (!r.ok) return stop(r.errors);
    }
    return { ok: true, value: true };
  }
  const save = useAdminMutation(saveAll, () => onClose(true));

  function submit() {
    setProblem(null);
    save.clearErrors();
    if (alsoBoth.length && !agreed) return setProblem(t('LevelsEditor.needAgree', names));
    if (cents !== null) {
      const next = centsFrom(price);
      if (next === null || !priceInRange(next)) return setProblem(t('LevelsEditor.refused.price'));
      if (next !== cents) return setAsking({ was: cents, next });
    }
    save.run(null);
  }

  const money = (c: number) => fmtMoney(c / 100);
  const hint = (key: string, text: ReactNode) => <span id={`${fieldId}-${key}`} className="text-xs font-normal normal-case tracking-normal text-muted">{text}</span>;
  return (
    <form aria-label={t('LevelsEditor.formLabel', { name: shownName })} noValidate onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex flex-col gap-5">
      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col gap-5">
          <label className={labelClass}>{t('LevelsEditor.name')}
            <input ref={first} className={clsx(inputClass, 'min-h-11')} value={name} maxLength={LEVEL_NAME_MAX} placeholder={builtInName} aria-describedby={`${fieldId}-name`} autoComplete="off" onChange={(e) => setName(e.target.value)} />
            {hint('name', t('LevelsEditor.nameHint', { name: builtInName }))}
          </label>
          {!paid ? <p className="text-sm text-muted">{t('LevelsEditor.free')}</p> : cents === null ? <p className="text-sm text-muted">{t('LevelsEditor.priceUnknown')}</p> : (
            <label className={labelClass}>{t('LevelsEditor.price')}
              <input className={clsx(inputClass, 'min-h-11 max-w-40 tabular-nums')} inputMode="decimal" value={price} aria-describedby={`${fieldId}-price`} autoComplete="off" onChange={(e) => setPrice(e.target.value)} />
              {hint('price', t('LevelsEditor.priceHint', { price: perMonth(cents) }))}
            </label>
          )}
        </div>
        <label className={labelClass}>{t('LevelsEditor.unlocksField')}
          <textarea className={inputClass} rows={6} value={unlocks} placeholder={builtInUnlocks(id).join('\n')} aria-describedby={`${fieldId}-unlocks`} onChange={(e) => setUnlocks(e.target.value)} />
          {hint('unlocks', both ? t('LevelsEditor.unlocksHintNone') : t('LevelsEditor.unlocksHint'))}
        </label>
      </div>
      <p className="text-xs text-muted">{t('LevelsEditor.languages')}</p>

      {both ? <p className="text-sm text-muted">{plusOn ? t('LevelsEditor.both', names) : t('LevelsEditor.bothOff', names)}</p> : (
        <fieldset>
          <legend className={labelClass}>{t('LevelsEditor.modules')}</legend>
          <p className="mt-1 text-xs text-muted">{t('LevelsEditor.modulesHint')}</p>
          <div className="mt-2 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map((m) => {
              const rule = getModuleAccessRule(m.id);
              const checked = wanted.get(m.id) ?? isOpen(m.id);
              const only = levelsOf(rule, plusOn);
              const alone = only.length === 1 && only[0] === id;
              const last = alone && change(m.id, false).kind === 'lastLevel';
              const tags = [!m.on && t('LevelsEditor.off'), isAdminsOnly(rule) && t('LevelsEditor.adminsTag'), rule.below === 'view' && t('LevelsEditor.canLook')].filter(Boolean) as string[];
              return (
                <div key={m.id} className="border-b border-line py-1">
                  <label className="flex min-h-11 items-center gap-3 text-sm">
                    <input type="checkbox" className="size-5 shrink-0 accent-[var(--color-tungsten)]" checked={checked} disabled={last} aria-describedby={alone ? `${fieldId}-${m.id}` : undefined}
                      onChange={(e) => { setAgreed(false); setWanted(new Map(wanted).set(m.id, e.target.checked)); }} />
                    <span className="min-w-0 break-words">{m.label}{tags.length > 0 && <span className="text-xs text-muted"> ({fmtList(tags)})</span>}</span>
                  </label>
                  {alone && <p id={`${fieldId}-${m.id}`} className="pb-2 ps-8 text-xs text-muted">{last ? t('LevelsEditor.lastLevel') : t('LevelsEditor.lastLive')}</p>}
                </div>
              );
            })}
          </div>
        </fieldset>
      )}

      {alsoBoth.length > 0 && (
        <div role="group" aria-label={t('LevelsEditor.alsoTitle', names)} className="border border-tungsten/40 bg-tungsten-soft p-3 text-sm">
          <p className="font-medium">{t('LevelsEditor.alsoTitle', names)}</p>
          <p className="mt-1">{t('LevelsEditor.also', { ...names, list: fmtList(alsoBoth.map((m) => m.label)) })}</p>
          <label className="mt-1 flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5 shrink-0 accent-[var(--color-tungsten)]" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setProblem(null); }} />
            {t('LevelsEditor.alsoAgree', names)}
          </label>
        </div>
      )}

      <Errors errors={problem ? [problem] : save.errors} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" className="min-h-11" disabled={save.pending}>{save.pending ? t('common:saving') : t('common:save')}</Button>
        <Button type="button" variant="secondary" className="min-h-11" onClick={() => onClose(false)}>{t('common:cancel')}</Button>
      </div>

      {asking && (
        <AdminDialog title={t('LevelsEditor.confirmTitle', { name: shownName })} description={t('LevelsEditor.confirm', { old: money(asking.was), next: money(asking.next) })} onClose={() => setAsking(null)}>
          <p className="mt-3 text-sm text-muted">{t('LevelsEditor.confirmStripe')}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button type="button" className="min-h-11" onClick={() => { const p = asking; setAsking(null); save.run(p); }}>{t('LevelsEditor.confirmYes')}</Button>
            <Button type="button" variant="secondary" className="min-h-11" onClick={() => setAsking(null)}>{t('LevelsEditor.back')}</Button>
          </div>
        </AdminDialog>
      )}
    </form>
  );
}
