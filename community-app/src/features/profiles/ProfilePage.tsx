import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { getFeed, getMember } from '@/core/api/mockApi';
import { useViewer } from '@/core/auth/useViewer';
import { getCategory, portfolioSectionsFor, profileCategory, rankedRoles } from '@/core/taxonomy';
import { Avatar, ButtonLink, Card, EmptyState, MockBadge, Pill, Reveal, Skeleton, Still } from '@/design-system';
import { PostCard } from '../feed/PostCard';

export function ProfilePage() {
  const { handle = '' } = useParams();
  const { viewer, account } = useViewer();
  const { data: member, isLoading } = useQuery({ queryKey: ['member', handle], queryFn: () => getMember(handle) });
  const { data: feed } = useQuery({ queryKey: ['feed', account.id], queryFn: () => getFeed(viewer), enabled: Boolean(member) });

  if (isLoading) return <Skeleton className="h-96" />;
  if (!member) return <EmptyState page title="Member not found" action={<ButtonLink to="/members" variant="secondary">Browse members</ButtonLink>} />;

  const ranked = rankedRoles(member.roles);
  const category = profileCategory(member.roles);
  const sections = portfolioSectionsFor(member.roles);
  const posts = (feed ?? []).filter((item) => item.author.id === member.id);
  const slotNames = ['Primary', 'Secondary', 'Third'];

  return (
    <div className="flex flex-col gap-8">
      <Card className="overflow-hidden">
        <Still still={member.banner} decorative className="h-36 sm:h-52" />
        <div className="-mt-14 flex flex-col gap-5 px-6 pb-6 sm:flex-row sm:items-end sm:px-8">
          <Avatar member={member} size="xl" className="ring-4 ring-surface" />
          <div className="flex-1">
            {category && (
              <p className="text-xs font-medium uppercase tracking-[0.2em]" style={{ color: `var(${category.accentVar})` }}>{category.label}</p>
            )}
            <h1 className="font-display text-3xl sm:text-4xl">{member.displayName}</h1>
            <p className="mt-1 text-sm text-muted">
              {[member.pronouns, member.location, `Member since ${member.joinedYear}`].filter(Boolean).join(' · ')}
            </p>
          </div>
          {member.openToCollaborate && <Pill tone="tungsten" className="self-start sm:self-end">Open to collaborate</Pill>}
        </div>
      </Card>

      <div className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="flex flex-col gap-5">
          <Card as="section" className="p-5">
            <h2 className="font-display text-3xl">Roles</h2>
            <ol className="mt-3 flex flex-col gap-3">
              {ranked.map((role, i) => {
                const cat = getCategory(role.categoryId);
                return (
                  <li key={role.id} className="flex items-center justify-between gap-3">
                    <span>
                      <span className={i === 0 ? 'text-lg font-semibold' : 'text-sm'} style={{ color: i === 0 && cat ? `var(${cat.accentVar})` : undefined }}>{role.label}</span>
                      <span className="block text-xs text-muted">{cat?.label}</span>
                    </span>
                    <span className="text-[11px] uppercase tracking-wider text-muted">{slotNames[i]}</span>
                  </li>
                );
              })}
            </ol>
          </Card>
          <Card as="section" className="p-5">
            <h2 className="font-display text-3xl">About</h2>
            <p className="mt-2 text-sm leading-relaxed text-text/90">{member.bio}</p>
            {member.fictional && <p className="mt-3 text-xs text-muted">Fictional demo profile.</p>}
          </Card>
        </aside>

        <div className="flex min-w-0 flex-col gap-8">
          <section aria-labelledby="portfolio">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <h2 id="portfolio" className="font-display text-3xl">Portfolio</h2>
              <MockBadge>Filled in during milestone 2</MockBadge>
            </div>
            <p className="mb-4 text-sm text-muted">These sections come from this member's roles, primary role first.</p>
            <ul className="grid gap-3 sm:grid-cols-2">
              {sections.map((s) => (
                <li key={s.id}>
                  <Card className="h-full border-dashed p-4">
                    <p className="font-medium">{s.label}</p>
                    <p className="mt-1 text-xs text-muted">{s.description}</p>
                  </Card>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="posts" className="flex flex-col gap-5">
            <h2 id="posts" className="font-display text-3xl">Recent posts</h2>
            {posts.length === 0 && <EmptyState title="Nothing shared here yet" />}
            {posts.map((item, i) => <Reveal key={item.post.id} index={i}><PostCard item={item} /></Reveal>)}
          </section>
        </div>
      </div>
    </div>
  );
}
