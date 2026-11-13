import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { acceptSpaceInvite, previewSpaceInvite } from '@/core/api';
import { BACKEND } from '@/core/api/backend';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { INVITE_STATUS_MESSAGE } from '@/core/moderation/reports';
import { Button, ButtonLink, Card, EmptyState, Skeleton } from '@/design-system';
import { visibilityLabel } from './SpacesPage';

/**
 * Where an invite link lands (/invite/:token): what it's for, then Join. Someone signed out joins the
 * Collective or signs in first. A link that no longer works says why, in plain words.
 */
export function InvitePage() {
  const { token = '' } = useParams();
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const bump = useSession((s) => s.bumpStore);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [errors, setErrors] = useState<string[]>([]);
  const [joining, setJoining] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['invite', token, account.id, version], queryFn: () => previewSpaceInvite(viewer, token) });

  if (isLoading || !data) return <Skeleton className="h-64" />;
  if (data.status !== 'active') {
    return (
      <EmptyState page title="This invite link doesn’t work" action={<ButtonLink to="/spaces" variant="secondary">Browse Spaces</ButtonLink>}>
        {INVITE_STATUS_MESSAGE[data.status]}
      </EmptyState>
    );
  }

  const { space, alreadyMember } = data;
  const here = `/invite/${token}`;
  // A Lab link opens the application only (plan 2b): nothing here can add anyone to the Lab.
  if (data.lab) {
    const apply = `/lab/apply?invite=${encodeURIComponent(token)}`;
    return (
      <Card className="mx-auto flex max-w-xl flex-col gap-5 p-6 sm:p-8">
        <p className="label-caps text-tungsten">{data.lab.invitedBy} invited you to apply</p>
        <h1 className="font-display text-4xl leading-tight sm:text-5xl">Apply to {space.name}</h1>
        {space.tagline && <p className="text-text/85">{space.tagline}</p>}
        <p className="text-sm text-muted">This link opens the Lab application, marked “invited by {data.lab.invitedBy}”. It doesn’t open the Lab by itself: Joseph reads and decides every application personally.</p>
        {!viewer.member ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">You apply with a free Collective profile. Join (or sign in), then come back to this link.</p>
            {BACKEND === 'mock' && <p className="text-xs text-muted">In this preview, pick an account from the top right, then come back here.</p>}
            <div className="flex flex-wrap gap-3">
              <ButtonLink to={`/join?next=${encodeURIComponent(apply)}`} variant="lab">Join the Collective</ButtonLink>
              <ButtonLink to={`/sign-in?next=${encodeURIComponent(apply)}`} variant="secondary">Sign in</ButtonLink>
            </div>
          </div>
        ) : alreadyMember ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">You’re already a Lab member.</p>
            <ButtonLink to="/lab" variant="lab">Go to the Lab</ButtonLink>
          </div>
        ) : (
          <ButtonLink to={apply} variant="lab" className="self-start">Start your application</ButtonLink>
        )}
      </Card>
    );
  }
  return (
    <Card className="mx-auto flex max-w-xl flex-col gap-5 p-6 sm:p-8">
      <p className="label-caps text-tungsten">You’re invited</p>
      <h1 className="font-display text-4xl leading-tight sm:text-5xl">Join {space.name}</h1>
      {space.tagline && <p className="text-text/85">{space.tagline}</p>}
      <p className="text-sm text-muted">A {visibilityLabel[space.visibility].text.toLowerCase()} Space in the Indie Film Collective. Joining adds you to this Space only.</p>
      {errors.length > 0 && <ul role="alert" className="list-disc pl-5 text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {!viewer.member ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm">Join the Collective (it’s free) or sign in, then come back to this link to join {space.name}.</p>
          {BACKEND === 'mock' && <p className="text-xs text-muted">In this preview, pick an account from the top right, then come back here.</p>}
          <div className="flex flex-wrap gap-3">
            <ButtonLink to={`/join?next=${encodeURIComponent(here)}`}>Join the Collective</ButtonLink>
            <ButtonLink to={`/sign-in?next=${encodeURIComponent(here)}`} variant="secondary">Sign in</ButtonLink>
          </div>
        </div>
      ) : alreadyMember ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm">You’re already a member of {space.name}.</p>
          <ButtonLink to={`/spaces/${space.slug}`}>Go to {space.name}</ButtonLink>
        </div>
      ) : (
        <Button type="button" disabled={joining} onClick={async () => {
          setJoining(true);
          const result = await acceptSpaceInvite(viewer, token);
          setJoining(false);
          if (!result.ok) return setErrors(result.errors);
          bump();
          queryClient.invalidateQueries();
          navigate(`/spaces/${result.value.slug}`);
        }}>{joining ? 'Joining…' : `Join ${space.name}`}</Button>
      )}
    </Card>
  );
}
