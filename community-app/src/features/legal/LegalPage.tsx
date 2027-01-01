import { useMemo } from 'react';
import { Link } from 'react-router';
import { modulesReady } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { POLICIES, POLICY_ORDER, policiesLive, splitTitle, type PolicyId } from '@/core/legal';
import { MarkdownBlocks, parseMarkdown } from '@/core/legal/markdown';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';

/**
 * One legal policy, word for word from src/legal/<file>.md, at its public address (/terms-of-service,
 * /privacy-policy, /account-deletion). No sign-in or approval: anyone can read it once the Legal policies module is
 * on. While it's off, only the Super Admin sees it (with a "not published" note), so the texts can be read over first.
 */
export function LegalPage({ id }: { id: PolicyId }) {
  const { t } = useT('legal');
  const { viewer } = useViewer();
  const policy = POLICIES[id];
  const { title, blocks } = useMemo(() => {
    const parts = splitTitle(policy.source);
    return { title: parts.title, blocks: parseMarkdown(parts.body) };
  }, [policy.source]);

  if (!modulesReady()) return <Skeleton className="h-80" />;
  const live = policiesLive();
  const reviewer = isSuperAdmin(viewer);
  if (!live && !reviewer) {
    return (
      <EmptyState page title={t('LegalPage.notYetTitle')} action={<ButtonLink to="/" variant="secondary">{t('LegalPage.backHome')}</ButtonLink>}>
        {t('LegalPage.notYetBody')}
      </EmptyState>
    );
  }

  const heading = title ?? t(`names.${id}`);
  return (
    <article aria-labelledby="policy-title" className="mx-auto max-w-[72ch] pb-8 text-base leading-relaxed text-text/90">
      {!live && <p role="note" className="mb-6 border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">{t('LegalPage.draftNote')}</p>}
      {policy.draft && <p role="note" className="mb-6 border border-danger/50 px-4 py-3 text-sm text-danger">{t('LegalPage.draftTextNote')}</p>}
      <p className="label-caps text-tungsten">{t('LegalPage.eyebrow')}</p>
      <h1 id="policy-title" lang={title ? 'en' : undefined} dir={title ? 'ltr' : undefined} className="mt-2 font-display text-4xl leading-tight sm:text-5xl">{heading}</h1>
      {/* The approved wording is English, so it reads left to right; the page around it follows the reader's language. */}
      <div lang="en" dir="ltr" className="mt-2">
        <MarkdownBlocks blocks={blocks} />
      </div>
      {id === 'deletion' && (
        <aside aria-label={t('LegalPage.deleteAside')} className="mt-10 border border-line bg-surface px-5 py-4 text-sm">
          {viewer.member
            ? <ButtonLink to="/settings#data" variant="secondary">{t('LegalPage.deleteCta')}</ButtonLink>
            : <p>{t('LegalPage.deleteSignedOut')} <Link to="/sign-in" className="text-tungsten underline underline-offset-2 hover:no-underline">{t('LegalPage.signIn')}</Link></p>}
        </aside>
      )}
      <nav aria-label={t('LegalPage.otherPolicies')} className="mt-12 border-t border-line pt-6">
        <h2 className="label-caps text-muted">{t('LegalPage.otherPolicies')}</h2>
        <ul className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-6">
          {POLICY_ORDER.filter((p) => p !== id).map((p) => (
            <li key={p}><Link to={POLICIES[p].path} className="text-tungsten underline underline-offset-2 hover:no-underline">{t(`names.${p}`)}</Link></li>
          ))}
        </ul>
      </nav>
    </article>
  );
}

export const TermsOfServicePage = () => <LegalPage id="terms" />;
export const PrivacyPolicyPage = () => <LegalPage id="privacy" />;
export const AccountDeletionPage = () => <LegalPage id="deletion" />;
