import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { POLICIES, POLICY_ORDER, policiesLive } from '@/core/legal';
import { Trans, useT } from '@/core/i18n';

/**
 * The three policy links in the site footer, on every page. They show once the Legal policies module is on; while
 * it's off only the Super Admin sees them (to reach the pages for review).
 */
export function FooterPolicyLinks() {
  const { t } = useT('legal');
  const { viewer } = useViewer(); // re-renders when the switches change
  if (!policiesLive() && !isSuperAdmin(viewer)) return null;
  return (
    <nav aria-label={t('Footer.label')}>
      <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        {POLICY_ORDER.map((id) => (
          <li key={id}><Link to={POLICIES[id].path} className="text-muted underline-offset-2 hover:text-tungsten hover:underline">{t(`names.${id}`)}</Link></li>
        ))}
      </ul>
    </nav>
  );
}

/** Whether a sign-up or application form must ask for the Terms right now. */
export const termsRequired = () => policiesLive();

const linkClass = 'text-tungsten underline underline-offset-2 hover:no-underline';

/**
 * The Terms box: unticked to start, required before the form can be sent. The policy links open in a new tab so a
 * half-filled form isn't lost. `error` shows when someone tries to continue without ticking it.
 */
export function TermsConsent({ id, checked, onChange, error }: { id: string; checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  const { t } = useT('legal');
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start gap-3">
        <input
          id={id}
          name="acceptTerms"
          type="checkbox"
          required
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="mt-0.5 size-5 shrink-0 accent-[var(--color-tungsten)]"
        />
        <label htmlFor={id} className="text-sm leading-snug">
          <Trans
            t={t}
            i18nKey="Consent.label"
            components={{
              terms: <a href={POLICIES.terms.path} target="_blank" rel="noopener noreferrer" className={linkClass} />,
              privacy: <a href={POLICIES.privacy.path} target="_blank" rel="noopener noreferrer" className={linkClass} />,
            }}
          />
          <span className="sr-only"> {t('Consent.newTab')}</span>
        </label>
      </div>
      {error && <p id={errorId} role="alert" className="ps-8 text-sm text-danger">{error}</p>}
    </div>
  );
}
