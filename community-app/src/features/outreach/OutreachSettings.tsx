import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { myNewsletter, pushConfig, setNewsletterOptIn, setPushCalls, setPushOptIn } from '@/core/outreach';
import { needsHomeScreen, pushSupported, turnOffPush, turnOnPush } from '@/core/outreach/oneSignal';
import { ErrorList, Switch } from '@/design-system';
import { Row, Section } from '@/features/settings/SettingsParts';
import { useT } from '@/core/i18n';

/**
 * Settings, "Newsletter and phone notifications" (Services builder, Joey 2026-11-16). Shows only the parts the Super
 * Admin has switched on. The newsletter is on unless the member turns it off (Joey 2026-11-16: "No, on by default").
 * Push starts off: a member gets it only after saying yes here, and it also needs the browser's own permission. Push
 * follows the Notifications choices above.
 */
export function OutreachSettings() {
  const { t } = useT('outreach');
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

  async function toggleCalls(next: boolean) {
    setErrors([]);
    const r = await setPushCalls(viewer, next);
    if (!r.ok) setErrors(r.errors);
    await qc.invalidateQueries({ queryKey: ['push-config'] });
  }

  async function togglePush(next: boolean) {
    setErrors([]); setBusy(true);
    try {
      if (next) {
        if (!push?.appId) throw new Error(t('OutreachSettings.notReady'));
        if (!pushSupported()) throw new Error(needsHomeScreen() ? t('OutreachSettings.iphone') : t('OutreachSettings.unsupported'));
        const allowed = await turnOnPush(push.appId, member!.id);
        if (!allowed) throw new Error(t('OutreachSettings.denied'));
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
    <Section anchor="newsletter" title={t('OutreachSettings.title')} description={news?.available && push?.available
      ? t('OutreachSettings.descriptionBoth')
      : news?.available ? t('OutreachSettings.descriptionNews') : t('OutreachSettings.descriptionPush')}>
      <ErrorList errors={errors} title={t('OutreachSettings.errorsTitle')} />
      {news?.available && (
        <Row label={t('OutreachSettings.newsletter')} hint={t(news.askFirst ? 'OutreachSettings.newsletterHintAsk' : 'OutreachSettings.newsletterHint')}>
          <Switch label={t('OutreachSettings.newsletter')} checked={news.optIn} onChange={(v) => void toggleNews(v)} />
        </Row>
      )}
      {push?.available && (
        <Row label={t('OutreachSettings.push')} hint={t('OutreachSettings.pushHint')}>
          <Switch label={t('OutreachSettings.push')} checked={push.optIn} disabled={busy} onChange={(v) => void togglePush(v)} />
        </Row>
      )}
      {push?.available && needsHomeScreen() && <p className="text-sm text-muted">{t('OutreachSettings.iphone')}</p>}
      {push?.available && push.optIn && push.calls !== undefined && (
        <Row label={t('OutreachSettings.calls')} hint={t('OutreachSettings.callsHint')}>
          <Switch label={t('OutreachSettings.calls')} checked={push.calls} onChange={(v) => void toggleCalls(v)} />
        </Row>
      )}
    </Section>
  );
}
