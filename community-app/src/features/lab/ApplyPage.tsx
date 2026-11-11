import { useViewer } from '@/core/auth/useViewer';
import { ButtonLink, Card, MockBadge, PageHeader } from '@/design-system';

/** Placeholder until milestone 5 builds the real application form and status flow. */
export function ApplyPage() {
  const { viewer } = useViewer();
  return (
    <div className="max-w-2xl">
      <PageHeader eyebrow="Indie Film Lab" title="Apply to Join The Lab">
        Every application is reviewed personally by Joseph. Submitting an application never grants access by itself.
      </PageHeader>
      <Card className="p-6">
        <MockBadge>Coming in milestone 5</MockBadge>
        <p className="mt-4 text-muted">
          {viewer.labApplication === 'pending'
            ? 'Your application is pending review. The status screen, with requests for more information and decisions, arrives in milestone 5.'
            : viewer.labApplication === 'approved'
              ? "You're already a Lab member."
              : 'The application form, its status screen and the admin review queue are built in milestone 5. The draft questions will be shared with Joseph for sign-off first.'}
        </p>
        <ButtonLink to="/lab" variant="secondary" className="mt-6">Back to the Lab preview</ButtonLink>
      </Card>
    </div>
  );
}
