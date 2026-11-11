import { Card, MockBadge, PageHeader } from '@/design-system';

export function ComingSoon({ title, body }: { title: string; body: string }) {
  return (
    <div className="max-w-2xl">
      <PageHeader eyebrow="Coming in Phase 2" title={title}>{body}</PageHeader>
      <Card className="p-6">
        <MockBadge>Not built yet</MockBadge>
        <p className="mt-3 text-sm text-muted">This page holds the place in the navigation so the full community layout can be tested now.</p>
      </Card>
    </div>
  );
}
