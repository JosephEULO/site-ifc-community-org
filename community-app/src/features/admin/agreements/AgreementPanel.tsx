import { useId } from 'react';
import { agreementState, POLICY_DOCS, POLICY_STEPS, type PolicyRead, type WebsiteCard } from '@/core/onboardingSignups';
import { timeWithZone } from '@/core/onboardingSignups/format';
import { useT } from '@/core/i18n';

/**
 * Agreements (admin_card_v2): the latest agreement the website stored (its version, the website's server time and the
 * exact words of the box ticked), then each policy with every step the person took and its time (from their device).
 * Only the latest acceptance is kept today (owner, Dec 18, 2026: latest only), and the tab says so.
 */
export function AgreementPanel({ site }: { site: WebsiteCard | null | undefined }) {
  const { t } = useT('admin');
  const state = agreementState(site);
  const id = useId();
  return (
    <div className="flex flex-col gap-4 text-sm">
      <section aria-labelledby={`${id}-latest`} className="flex flex-col gap-1.5">
        <h5 id={`${id}-latest`} className="font-medium">{t('InvitationCard.agreements.latest')}</h5>
        {state === 'unknown' ? <p className="text-muted">{t('Onboarding.agreementUnknown')}</p>
          : state === 'pending' ? <p className="text-warning">{t('Onboarding.agreementNone')}</p>
          : site && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
              <dt className="text-muted">{t('InvitationCard.agreements.version')}</dt>
              <dd>{site.consent}{state === 'update_required' && <span className="text-warning"> · {t('InvitationCard.agreement.update_required')}</span>}</dd>
              <dt className="text-muted">{t('InvitationCard.agreements.accepted')}</dt>
              <dd>{site.consentAt ? timeWithZone(site.consentAt) : t('Onboarding.agreementNoTime')} <span className="text-xs text-muted">({t('InvitationCard.agreements.serverTime')})</span></dd>
              <dt className="text-muted">{t('InvitationCard.agreements.words')}</dt>
              <dd className="italic">“{t(site.consent === 'launch-v2' ? 'Onboarding.agreedV2Words' : 'Onboarding.agreedV1Words')}”</dd>
            </dl>
          )}
        <p className="text-xs text-muted">{t('InvitationCard.agreements.latestOnly')}</p>
      </section>
      {site && (
        <section aria-labelledby={`${id}-policies`} className="flex flex-col gap-2">
          <h5 id={`${id}-policies`} className="font-medium">{t('Onboarding.policies')}</h5>
          <ul className="flex flex-col gap-2">{POLICY_DOCS.map((doc) => <PolicyConsentRecord key={doc} doc={doc} read={site.policies.find((p) => p.doc === doc)} />)}</ul>
          <p className="text-xs text-muted">{t('InvitationCard.agreements.deviceTime')}</p>
        </section>
      )}
    </div>
  );
}

function PolicyConsentRecord({ doc, read }: { doc: PolicyRead['doc']; read: PolicyRead | undefined }) {
  const { t } = useT('admin');
  const steps = POLICY_STEPS.filter((s) => read?.steps[s]);
  return (
    <li className="rounded-lg border border-line bg-surface-2 p-3">
      <p className="font-medium">{t(`Onboarding.doc.${doc}`)}{read && read.version !== '?' && <span className="text-xs text-muted"> v{read.version}</span>}</p>
      {steps.length ? (
        <ol className="mt-1 flex flex-col gap-0.5">
          {steps.map((s) => <li key={s} className="flex flex-wrap gap-x-2"><span>{t(`Onboarding.step.${s}`)}</span><span className="text-muted">{timeWithZone(read!.steps[s]!)}</span></li>)}
        </ol>
      ) : <p className="text-muted">{t('Onboarding.step.none')}</p>}
    </li>
  );
}
