import { useQuery, useQueryClient } from '@tanstack/react-query';
import { challengePhase, challengesAccess, PHASE_LABEL, type Challenge, type ChallengesAccess } from '@/core/challenges';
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
  if (!access) return null;
  if (!access.visible) {
    return <EmptyState page title="This page isn’t available" action={<ButtonLink to="/" variant="secondary">Back to Home</ButtonLink>}>It may have moved, or it isn’t open right now.</EmptyState>;
  }
  return (
    <>
      {!access.on && (
        <div role="note" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <Icon name="lock" className="size-4 text-tungsten" />
          <span className="flex-1">Challenges are switched off. Only you can see them while you set them up; members see nothing until you switch the module on.</span>
          <ButtonLink to="/admin?tab=modules" variant="secondary" className="px-3 py-1.5 text-xs">Admin, Modules</ButtonLink>
        </div>
      )}
      {children}
    </>
  );
}

export const when = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function PhaseBadge({ challenge }: { challenge: Challenge }) {
  const phase = challengePhase(challenge);
  const tone = phase === 'open' ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted';
  return <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs ${tone}`}>{PHASE_LABEL[phase]}</span>;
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
            {items.length > 0 && <ul className="ml-5 list-disc space-y-1">{items.map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul>}
          </div>
        );
      })}
    </div>
  );
}
