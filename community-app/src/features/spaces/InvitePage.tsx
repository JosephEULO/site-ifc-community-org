import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { acceptSpaceInvite, previewSpaceInvite } from '@/core/api';
import { BACKEND } from '@/core/api/backend';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Button, ButtonLink, Card, EmptyState, Skeleton } from '@/design-system';
import { visibilityLabel } from './SpacesPage';
import { useAfterWrite } from '@/core/useAfterWrite';

/**
 * Where an invite link lands (/invite/:token): what it's for, then Join. Someone signed out joins the
 * Collective or signs in first. A link that no longer works says why, in plain words.
 */
export function InvitePage() {
  const { token = '' } = useParams();
  const { viewer, account } = useViewer();
  const { t } = useT('spaces');
  const version = useSession((s) => s.storeVersion);
  const afterWrite = useAfterWrite();
  const navigate = useNavigate();
  const [errors, setErrors] = useState<string[]>([]);
  const [joining, setJoining] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['invite', token, account.id, version], queryFn: () => previewSpaceInvite(viewer, token) });

  if (isLoading || !data) return <Skeleton className="h-64" />;
  if (data.status !== 'active') {
    return (
      <EmptyState page title={t('InvitePage.brokenTitle')} action={<ButtonLink to="/spaces" variant="secondary">{t('InvitePage.browse')}</ButtonLink>}>
        {t(`InvitePage.status.${data.status}`)}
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
        <p className="label-caps text-tungsten">{t('InvitePage.labInvitedBy', { name: data.lab.invitedBy })}</p>
        <h1 className="font-display text-4xl leading-tight break-words sm:text-5xl">{t('InvitePage.applyTo', { space: space.name })}</h1>
        {space.tagline && <p className="text-text/85">{space.tagline}</p>}
        <p className="text-sm text-muted">{t('InvitePage.labExplainer', { name: data.lab.invitedBy })}</p>
        {!viewer.member ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">{t('InvitePage.labSignedOut')}</p>
            {BACKEND === 'mock' && <p className="text-xs text-muted">{t('InvitePage.previewHint')}</p>}
            <div className="flex flex-wrap gap-3">
              <ButtonLink to={`/join?next=${encodeURIComponent(apply)}`} variant="lab">{t('InvitePage.joinCollective')}</ButtonLink>
              <ButtonLink to={`/sign-in?next=${encodeURIComponent(apply)}`} variant="secondary">{t('InvitePage.signIn')}</ButtonLink>
            </div>
          </div>
        ) : alreadyMember ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">{t('InvitePage.alreadyLab')}</p>
            <ButtonLink to="/lab" variant="lab">{t('InvitePage.goToLab')}</ButtonLink>
          </div>
        ) : (
          <ButtonLink to={apply} variant="lab" className="self-start">{t('InvitePage.startApplication')}</ButtonLink>
        )}
      </Card>
    );
  }
  return (
    <Card className="mx-auto flex max-w-xl flex-col gap-5 p-6 sm:p-8">
      <p className="label-caps text-tungsten">{t('InvitePage.invited')}</p>
      <h1 className="font-display text-4xl leading-tight break-words sm:text-5xl">{t('InvitePage.joinSpace', { space: space.name })}</h1>
      {space.tagline && <p className="text-text/85">{space.tagline}</p>}
      <p className="text-sm text-muted">{t('InvitePage.kindOfSpace', { kind: visibilityLabel[space.visibility].text.toLowerCase() })}</p>
      {errors.length > 0 && <ul role="alert" className="list-disc ps-5 text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {!viewer.member ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm">{t('InvitePage.signedOut', { space: space.name })}</p>
          {BACKEND === 'mock' && <p className="text-xs text-muted">{t('InvitePage.previewHint')}</p>}
          <div className="flex flex-wrap gap-3">
            <ButtonLink to={`/join?next=${encodeURIComponent(here)}`}>{t('InvitePage.joinCollective')}</ButtonLink>
            <ButtonLink to={`/sign-in?next=${encodeURIComponent(here)}`} variant="secondary">{t('InvitePage.signIn')}</ButtonLink>
          </div>
        </div>
      ) : alreadyMember ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm">{t('InvitePage.alreadyMember', { space: space.name })}</p>
          <ButtonLink to={`/spaces/${space.slug}`}>{t('InvitePage.goTo', { space: space.name })}</ButtonLink>
        </div>
      ) : (
        <Button type="button" disabled={joining} onClick={async () => {
          setJoining(true);
          const result = await acceptSpaceInvite(viewer, token);
          setJoining(false);
          if (!result.ok) return setErrors(result.errors);
          void afterWrite();
          navigate(`/spaces/${result.value.slug}`);
        }}>{joining ? t('InvitePage.joining') : t('InvitePage.joinSpace', { space: space.name })}</Button>
      )}
    </Card>
  );
}
