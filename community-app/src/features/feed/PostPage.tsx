import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { getPost } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';
import { PostCard } from './PostCard';
import { useT } from '@/core/i18n';

/** One post on its own page, with its comments open: where notifications and the moderation queue link. */
export function PostPage() {
  const { id = '' } = useParams();
  const { viewer, account } = useViewer();
  const { t } = useT('feed');
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['post', id, account.id, version], queryFn: () => getPost(viewer, id) });
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) {
    return (
      <EmptyState page title={t('PostPage.unavailableTitle')} action={<ButtonLink to="/" variant="secondary">{t('PostPage.backHome')}</ButtonLink>}>
        {t('PostPage.unavailableBody')}
      </EmptyState>
    );
  }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="sr-only">{t('PostPage.heading', { name: data.author.displayName })}</h1>
      <PostCard item={data} spaceSlug={data.space?.slug} openComments />
    </div>
  );
}
