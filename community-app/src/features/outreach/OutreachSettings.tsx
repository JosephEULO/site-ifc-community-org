import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { myNewsletter, pushConfig, setNewsletterOptIn, setPushOptIn } from '@/core/outreach';
import { pushSupported, turnOffPush, turnOnPush } from '@/core/outreach/oneSignal';
import { ErrorList, Switch } from '@/design-system';
import { Row, Section } from '@/features/settings/SettingsParts';

/**
 * Settings, "Newsletter and phone notifications" (Services builder, Joey 2026-11-16). Shows only the parts the Super
 * Admin has switched on. The newsletter is on unless the member turns it off (Joey 2026-11-16: "No, on by default").
 * Push starts off: a member gets it only after saying yes here, and it also needs the browser's own permission. Push
 * follows the Notifications choices above.
 */
export function OutreachSettings() {
  const { viewer } = useViewer();
  const member = viewer.member;
  const qc = useQueryClient();
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const { data: news } = useQuery({ queryKey: ['my-newsletter', member?.id], queryFn: () => myNewsletter(viewer), enabled: Boolean(member) });
  const { data: push } = useQuery({ queryKey: ['push-config', member?.id], queryFn: () => pushConfig(viewer), enabled: Boolean(member) });
  if (!member || (!news?.available && !push?.available)) return null;

  async function toggleNews(next: boolean) {
    setErrors([]);
    const r = await setNewsletterOptIn(viewer, next);
    if (!r.ok) setErrors(r.errors);
    await qc.invalidateQueries({ queryKey: ['my-newsletter'] });
  }

  async function togglePush(next: boolean) {
    setErrors([]); setBusy(true);
    try {
      if (next) {
        if (!push?.appId) throw new Error('Phone and browser notifications aren’t ready yet. Try again later.');
        if (!pushSupported()) throw new Error('This browser can’t show notifications. On an iPhone, add the site to your Home Screen first (Share, Add to Home Screen), then open it from there.');
        const allowed = await turnOnPush(push.appId, member!.id);
        if (!allowed) throw new Error('Your browser didn’t allow notifications. Allow them for this site in the browser’s settings, then try again.');
      } else if (push?.appId) {
        await turnOffPush(push.appId).catch(() => {});
      }
      const r = await setPushOptIn(viewer, next);
      if (!r.ok) setErrors(r.errors);
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setBusy(false);
      await qc.invalidateQueries({ queryKey: ['push-config'] });
    }
  }

  return (
    <Section anchor="newsletter" title="Newsletter and phone notifications" description={news?.available && push?.available
      ? 'The newsletter is on unless you turn it off. Phone and browser notifications are off until you turn them on. You can change either any time.'
      : news?.available ? 'The newsletter is on unless you turn it off. You can turn it off or on again any time.'
        : 'Phone and browser notifications are off until you turn them on. You can turn them off again any time.'}>
      <ErrorList errors={errors} title="That didn't change:" />
      {news?.available && (
        <Row label="Community newsletter" hint="News from the Collective by email, now and then. Every member gets it unless they turn it off here, and every email has a one-click unsubscribe link.">
          <Switch label="Community newsletter" checked={news.optIn} onChange={(v) => void toggleNews(v)} />
        </Row>
      )}
      {push?.available && (
        <Row label="Phone and browser notifications" hint="Replies, mentions, messages and requests, on this device, following your choices above. They say who did what, never the words of a post or message. This switch is for this device: on a new phone or browser, or after someone else used this one, turn it on again here.">
          <Switch label="Phone and browser notifications" checked={push.optIn} disabled={busy} onChange={(v) => void togglePush(v)} />
        </Row>
      )}
    </Section>
  );
}
