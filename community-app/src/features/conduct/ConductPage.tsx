/**
 * The Collective Kindness Code (the Code of Conduct) at its public address, /code-of-conduct (footer and Help link to it). Anyone can read
 * it while the switch is on. While it's off, only the Super Admin sees it (with a note), so the text can be read over.
 */
import { Link } from 'react-router';
import { modulesReady } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { conductOn, currentConduct } from '@/core/conduct';
import { isSuperAdmin } from '@/core/permissions';
import { ButtonLink, EmptyState, Skeleton } from '@/design-system';
import { t as tr, useT } from '@/core/i18n';
import { memberActionsOn } from '@/core/memberActions';
import { ConductBody, useConductText } from './ConductText';

export function ConductPage() {
  const { t } = useT('conduct');
  const { viewer } = useViewer();
  const { title } = useConductText();
  if (!modulesReady()) return <Skeleton className="h-80" />;
  const on = conductOn();
  if (!on && !isSuperAdmin(viewer)) {
    return (
      <EmptyState page title={t('Page.notYetTitle')} action={<ButtonLink to="/" variant="secondary">{t('Page.backHome')}</ButtonLink>}>
        {t('Page.notYetBody')}
      </EmptyState>
    );
  }
  return (
    <article aria-labelledby="conduct-title" className="mx-auto max-w-[72ch] pb-8 text-base leading-relaxed text-text/90">
      {!on && <p role="note" className="mb-6 border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">{t('Page.offNote')}</p>}
      <p className="label-caps text-tungsten">{t('Page.eyebrow')}</p>
      <h1 id="conduct-title" lang={title ? 'en' : undefined} className="mt-2 font-display text-4xl leading-tight sm:text-5xl">{title ?? t('names.conduct')}</h1>
      <p className="mt-2 text-lg text-muted">{t('Page.subtitle')}</p>
      <div className="mt-2"><ConductBody /></div>
      <p className="mt-10 border-t border-line pt-6 text-sm text-muted">
        {memberActionsOn() && <><Link to="/community-standards" className="text-tungsten underline underline-offset-2 hover:no-underline">{tr('memberActions:standards.title')}</Link>{' · '}</>}
        {t('Page.questions')} <Link to="/help" className="text-tungsten underline underline-offset-2 hover:no-underline">{t('Page.help')}</Link>
        <span className="sr-only"> ({t('Page.version', { version: currentConduct().version })})</span>
      </p>
    </article>
  );
}

/** The footer link, on every page while the Code of Conduct is on. */
export function FooterConductLink() {
  const { t } = useT('conduct');
  useViewer(); // re-renders when the switches change
  if (!modulesReady() || !conductOn()) return null;
  return <Link to="/code-of-conduct" className="text-sm text-muted underline-offset-2 hover:text-tungsten hover:underline">{t('names.conduct')}</Link>;
}
