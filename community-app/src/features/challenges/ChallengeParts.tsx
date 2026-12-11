import { useQuery, useQueryClient } from '@tanstack/react-query';
import { challengePhase, challengesAccess, type Challenge, type ChallengeKind, type ChallengesAccess } from '@/core/challenges';
import { fmtDate, fmtDateTime, t, useT } from '@/core/i18n';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { ButtonLink, EmptyState, Icon } from '@/design-system';

/** What this viewer may do in Challenges, and a way to refresh every challenge query after a change. */
export function useChallenges() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const qc = useQueryClient();
  const access = useQuery({ queryKey: ['challenges', 'access', account.id, version], queryFn: () => challengesAccess(viewer) });
  return {
    viewer, key: [account.id, version] as const, access: access.data, loading: access.isLoading,
    // Events change with a challenge, so their lists refresh too.
    refresh: () => Promise.all([qc.invalidateQueries({ queryKey: ['challenges'] }), qc.invalidateQueries({ queryKey: ['events'] }), qc.invalidateQueries({ queryKey: ['event-directory'] })]),
  };
}

/** Hidden while the module is off, except to the Super Admin, who sees it with a note. */
export function ChallengesGate({ access, children }: { access: ChallengesAccess | undefined; children: React.ReactNode }) {
  const { t } = useT('challenges');
  if (!access) return null;
  if (!access.visible) {
    return <EmptyState page title={t('ChallengesGate.unavailableTitle')} action={<ButtonLink to="/" variant="secondary">{t('ChallengesGate.backHome')}</ButtonLink>}>{t('ChallengesGate.unavailableBody')}</EmptyState>;
  }
  return (
    <>
      {!access.on && (
        <div role="note" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <Icon name="lock" className="size-4 text-tungsten" />
          <span className="min-w-0 flex-1 break-words">{t('ChallengesGate.offNote')}</span>
          <ButtonLink to="/admin?tab=modules" variant="secondary" className="px-3 py-1.5 text-xs">{t('ChallengesGate.adminModules')}</ButtonLink>
        </div>
      )}
      {children}
    </>
  );
}

export const when = (iso: string) => fmtDateTime(iso, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const day = (iso: string) => fmtDate(iso, { month: 'short', day: 'numeric', year: 'numeric' });

/** A kind's name in the language on screen ("Monthly", "Script to Screen"); `plural` for the filter buttons. */
export const kindLabel = (kind: ChallengeKind | string, form: 'label' | 'plural' | 'blurb' = 'label') =>
  t(`challenges:Kinds.${kind}.${form}`, { defaultValue: t('challenges:Kinds.fallback') });

export function PhaseBadge({ challenge }: { challenge: Challenge }) {
  const { t } = useT('challenges');
  const phase = challengePhase(challenge);
  const tone = phase === 'open' ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted';
  return <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs ${tone}`}>{t(`Phase.${phase}`)}</span>;
}

/** Lines of text: "- " lines become a list, the rest paragraphs. */
export function PlainText({ text }: { text: string }) {
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className="flex flex-col gap-2 text-sm text-text/90">
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        const items = lines.filter((l) => l.startsWith('- '));
        const prose = lines.filter((l) => !l.startsWith('- ')).join(' ').trim();
        return (
          <div key={i} className="flex flex-col gap-1">
            {prose && <p className="whitespace-pre-wrap">{prose}</p>}
            {items.length > 0 && <ul className="ms-5 list-disc space-y-1">{items.map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul>}
          </div>
        );
      })}
    </div>
  );
}
