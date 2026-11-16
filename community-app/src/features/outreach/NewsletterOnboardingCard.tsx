import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { myNewsletter, setNewsletterOptIn } from '@/core/outreach';
import { Card, ErrorList, Switch } from '@/design-system';

/**
 * The newsletter in a new member's setup (Joey 2026-11-16: "Include it during new member onboarding"). Says they'll get
 * it, shows the switch already on, and saves a change the same way Settings does. Nothing to do to skip it. Shows only
 * while the Newsletter is on.
 */
export function NewsletterOnboardingCard() {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [errors, setErrors] = useState<string[]>([]);
  const { data: news } = useQuery({ queryKey: ['my-newsletter', viewer.member?.id], queryFn: () => myNewsletter(viewer), enabled: Boolean(viewer.member) });
  if (!viewer.member || !news?.available) return null;

  async function toggle(next: boolean) {
    setErrors([]);
    const r = await setNewsletterOptIn(viewer, next);
    if (!r.ok) setErrors(r.errors);
    await qc.invalidateQueries({ queryKey: ['my-newsletter'] });
  }

  return (
    <Card as="section" aria-labelledby="onboarding-newsletter" className="flex w-full max-w-xl flex-col gap-3 p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="onboarding-newsletter" className="font-display text-2xl">The community newsletter</h2>
          <p className="mt-1 text-sm text-muted">You’ll get it by email now and then: what members are making, workshops and events. Turn it off here if you’d rather not, or any time in Settings.</p>
        </div>
        <Switch label="Community newsletter" checked={news.optIn} onChange={(v) => void toggle(v)} />
      </div>
      <ErrorList errors={errors} title="That didn't change:" />
    </Card>
  );
}
