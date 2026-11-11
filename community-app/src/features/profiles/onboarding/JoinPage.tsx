import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { createMember, isHandleAvailable } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { portfolioSectionsFor } from '@/core/taxonomy';
import type { Member } from '@/core/types';
import { Button, ButtonLink, Card, MockBadge, RoleLine } from '@/design-system';
import { BasicsFields } from '../editor/BasicsFields';
import { emptyBasics, useProfileDraft } from '../editor/useProfileDraft';
import { PortfolioSectionEditor } from '../portfolio/PortfolioEditor';
import { RoleSlotPicker } from '../roles/RoleSlotPicker';

const steps = ['Welcome', 'Basics', 'Roles', 'Portfolio', 'Done'] as const;

export function JoinPage() {
  const { viewer } = useViewer();
  const [created, setCreated] = useState<Member | null>(null);
  if (viewer.member && !created) {
    return (
      <Card className="mx-auto max-w-xl p-8 text-center">
        <h1 className="font-display text-4xl">You're already a member</h1>
        <p className="mt-2 text-muted">Switch to the Visitor demo account to try joining, or keep building your profile.</p>
        <ButtonLink to="/me/edit" className="mt-6">Edit your profile</ButtonLink>
      </Card>
    );
  }
  return <JoinFlow created={created} onCreated={setCreated} />;
}

function JoinFlow({ created, onCreated }: { created: Member | null; onCreated: (m: Member) => void }) {
  const [step, setStep] = useState(created ? 4 : 0);
  const [showErrors, setShowErrors] = useState(false);
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);
  const draft = useProfileDraft({ basics: emptyBasics, roles: [], portfolio: {} });
  const signInAsJoined = useSession((s) => s.signInAsJoined);
  const bumpStore = useSession((s) => s.bumpStore);
  const queryClient = useQueryClient();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const handleTaken = draft.basics.handle.length >= 3 && !isHandleAvailable(draft.basics.handle);
  const basicsErrors = { ...draft.basicsErrors, ...(handleTaken ? { handle: 'That handle is taken.' } : {}) };
  const basicsValid = Object.keys(basicsErrors).length === 0;

  function go(next: number) {
    setShowErrors(false);
    setStep(next);
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  function next() {
    if (step === 1 && !basicsValid) return setShowErrors(true);
    if (step === 2 && draft.rolesError) return setShowErrors(true);
    go(step + 1);
  }

  async function finish() {
    const result = await createMember(draft.write);
    if (!result.ok) {
      setSubmitErrors(result.errors);
      return;
    }
    signInAsJoined(result.value.id);
    bumpStore();
    await queryClient.invalidateQueries();
    onCreated(result.value);
    go(4);
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8">
      <nav aria-label="Join steps">
        <ol className="grid grid-cols-5 gap-2">
          {steps.map((label, i) => (
            <li key={label} aria-current={i === step ? 'step' : undefined}>
              <span className={clsx('block h-0.5', i <= step ? 'bg-tungsten' : 'bg-line')} />
              <span className={clsx('mt-2 block text-[10px] font-semibold uppercase tracking-[0.14em]', i === step ? 'text-tungsten' : 'text-muted')}>{label}</span>
            </li>
          ))}
        </ol>
      </nav>

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
          {step === 0 && (
            <section className="flex flex-col gap-5">
              <p className="label-caps text-tungsten">Lights. Camera. Community.</p>
              <h1 ref={headingRef} tabIndex={-1} className="font-display text-5xl leading-[1.02] outline-none sm:text-7xl">
                Join the <em className="text-tungsten">Collective.</em>
              </h1>
              <p className="max-w-2xl text-lg text-text/85">Free membership for actors, artists and filmmakers. One profile, every Space. It takes about two minutes.</p>
              <ul className="grid gap-3 text-sm text-muted sm:grid-cols-3">
                <li className="border border-line p-4">Share clips, stills and project updates with the community.</li>
                <li className="border border-line p-4">Be found by your roles in the member directory.</li>
                <li className="border border-line p-4">Apply to Indie Film Lab separately. Joining never grants Lab access by itself.</li>
              </ul>
              <MockBadge className="self-start">Demo sign-up: saved in this browser only</MockBadge>
            </section>
          )}

          {step === 1 && (
            <section className="flex flex-col gap-6">
              <StepHeading refEl={headingRef} eyebrow="Step 1 of 3" title="The basics" />
              <BasicsFields value={draft.basics} onChange={draft.setBasics} errors={showErrors ? basicsErrors : {}} />
            </section>
          )}

          {step === 2 && (
            <section className="flex flex-col gap-6">
              <StepHeading refEl={headingRef} eyebrow="Step 2 of 3" title="What do you do?">
                Pick a primary role, then up to two more from any category. You can change these any time.
              </StepHeading>
              <RoleSlotPicker value={draft.roles} onChange={draft.setRoles} error={showErrors ? draft.rolesError : undefined} />
            </section>
          )}

          {step === 3 && (
            <section className="flex flex-col gap-6">
              <StepHeading refEl={headingRef} eyebrow="Step 3 of 3" title="Start your portfolio">
                Optional. These sections match your roles. Skip anything and add it later.
              </StepHeading>
              {portfolioSectionsFor(draft.roles).map((section) => (
                <PortfolioSectionEditor
                  key={section.id}
                  section={section}
                  entries={draft.portfolio[section.id] ?? []}
                  onChange={(next) => draft.setPortfolio({ ...draft.portfolio, [section.id]: next })}
                />
              ))}
              {submitErrors.length > 0 && (
                <div role="alert" className="border border-danger/50 bg-danger/10 p-4 text-sm">
                  <p className="font-medium text-danger">We couldn't create your profile:</p>
                  <ul className="mt-2 list-disc pl-5">{submitErrors.map((e) => <li key={e}>{e}</li>)}</ul>
                </div>
              )}
            </section>
          )}

          {step === 4 && created && (
            <section className="flex flex-col items-start gap-5">
              <p className="label-caps text-tungsten">Welcome in</p>
              <h1 ref={headingRef} tabIndex={-1} className="font-display text-5xl leading-[1.02] outline-none sm:text-6xl">
                You're part of the <em className="text-tungsten">Collective,</em> {created.displayName.split(' ')[0]}.
              </h1>
              <RoleLine roles={created.roles} size="lg" />
              <p className="max-w-xl text-muted">You're now viewing the community as your new demo profile. Switch accounts any time from the top right.</p>
              <div className="flex flex-wrap gap-3">
                <ButtonLink to={`/members/${created.handle}`}>See your profile</ButtonLink>
                <ButtonLink to="/" variant="secondary">Go to the feed</ButtonLink>
                <ButtonLink to="/lab" variant="secondary">Preview the Lab</ButtonLink>
              </div>
            </section>
          )}
        </motion.div>
      </AnimatePresence>

      {step < 4 && (
        <div className="flex items-center justify-between gap-3 border-t border-line pt-5">
          {step > 0 ? <Button type="button" variant="ghost" onClick={() => go(step - 1)}>Back</Button> : <Link to="/" className="label-caps px-2 text-muted hover:text-text">Not now</Link>}
          {step < 3 && <Button type="button" onClick={next}>{step === 0 ? 'Get started' : 'Continue'}</Button>}
          {step === 3 && <Button type="button" onClick={finish}>Create my profile</Button>}
        </div>
      )}
    </div>
  );
}

function StepHeading({ eyebrow, title, children, refEl }: { eyebrow: string; title: string; children?: React.ReactNode; refEl: React.RefObject<HTMLHeadingElement | null> }) {
  return (
    <div>
      <p className="label-caps text-tungsten">{eyebrow}</p>
      <h1 ref={refEl} tabIndex={-1} className="mt-2 font-display text-4xl outline-none sm:text-5xl">{title}</h1>
      {children && <p className="mt-2 max-w-2xl text-muted">{children}</p>}
    </div>
  );
}
