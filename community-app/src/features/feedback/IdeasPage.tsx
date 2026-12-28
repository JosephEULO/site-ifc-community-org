import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { fileIdea, IDEA_AREAS, IDEA_STATUSES, listIdeas, suggestionsOn, voteIdea, type Idea, type IdeaArea, type IdeaInput, type IdeaStatus } from '@/core/feedback';
import { modulesReady } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { useT } from '@/core/i18n';
import { Button, ButtonLink, Card, EmptyState, Icon, Notice, PageHeader, Skeleton } from '@/design-system';
import { Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { ModuleGate } from '@/features/misc/ModuleGate';
import { AttachmentList, AttachmentPicker, uploadAll } from './AttachmentPicker';
import { TopBuilders } from '@/features/builder/TopBuilders';
import { feedbackCardOn } from '@/core/feedback/card';
import { OpenFeedbackCardButton } from './FeedbackCard';

/**
 * Suggest a Feature (switch feature_suggestions, owner, Dec 2026): post an idea, see everyone's, and upvote other
 * members' ideas (never your own). The team sets each idea's status from the Feedback page. Starts off; the Super Admin
 * sees it while it's off, to try it.
 */
export function IdeasPage() {
  const { t } = useT('feedback');
  const { viewer } = useViewer();
  if (!modulesReady()) return <Skeleton className="h-80" />;
  const on = suggestionsOn();
  if (!on && !isSuperAdmin(viewer)) return <ModuleGate id="feature_suggestions">{null}</ModuleGate>;
  if (!viewer.member) {
    return <EmptyState page title={t('Ideas.signInTitle')} action={<ButtonLink to="/sign-in" variant="secondary">{t('Ideas.signIn')}</ButtonLink>}>{t('Ideas.signInBody')}</EmptyState>;
  }
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      {!on && (
        <div role="note" className="flex items-center gap-2 border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <Icon name="lock" className="size-4 shrink-0 text-tungsten" /><span className="min-w-0 break-words">{t('Ideas.offNote')}</span>
        </div>
      )}
      <PageHeader eyebrow={t('Ideas.eyebrow')} title={t('Ideas.title')}>{t('Ideas.intro')}</PageHeader>
      {feedbackCardOn() ? <IdeaCardLauncher /> : <IdeaForm />}
      <IdeaBoard />
      <TopBuilders />
    </div>
  );
}

/** Send Feedback card on (FEEDBACK-001): sharing an idea opens the card on Idea; the board below stays as it is. */
function IdeaCardLauncher() {
  const { t } = useT('feedback');
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="font-display text-2xl">{t('Ideas.formHeading')}</h2>
      <p className="text-sm text-muted">{t('Card.ideaIntro')}</p>
      <OpenFeedbackCardButton type="idea" variant="primary" className="self-start">{t('Card.shareIdea')}</OpenFeedbackCardButton>
    </Card>
  );
}

function IdeaForm() {
  const { t } = useT('feedback');
  const { viewer } = useViewer();
  const [area, setArea] = useState<IdeaArea | ''>('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sent, setSent] = useState(false);
  const file = useAdminMutation((input: IdeaInput) => fileIdea(viewer, input), () => { setArea(''); setTitle(''); setBody(''); setFiles([]); setSent(true); });
  const send = async () => {
    if (!area) return;
    setFileErrors([]);
    setUploading(true);
    const up = await uploadAll(viewer, files, (name, error) => t('Attach.failed', { name, error })).finally(() => setUploading(false));
    if (!up.ok) return setFileErrors([up.error]);
    file.run({ area, title: title.trim(), body: body.trim(), attachments: up.value });
  };
  const busy = uploading || file.pending;
  return (
    <Card className="p-5">
      <form aria-label={t('Ideas.formLabel')} className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <h2 className="font-display text-2xl">{t('Ideas.formHeading')}</h2>
        {sent && <Notice tone="success">{t('Ideas.thanks')}</Notice>}
        <label className={labelClass}>{t('Ideas.area')}
          <select className={inputClass} value={area} required onChange={(e) => { setSent(false); file.clearErrors(); setArea(e.target.value as IdeaArea); }}>
            <option value="" disabled>{t('Ideas.choose')}</option>
            {IDEA_AREAS.map((a) => <option key={a} value={a}>{t(`Ideas.areas.${a}`)}</option>)}
          </select>
        </label>
        <label className={labelClass}>{t('Ideas.titleLabel')}
          <input className={inputClass} maxLength={200} value={title} required onChange={(e) => { setSent(false); setTitle(e.target.value); }} />
        </label>
        <label className={labelClass}>{t('Ideas.body')}
          <textarea className={inputClass} rows={4} maxLength={4000} value={body} required onChange={(e) => { setSent(false); setBody(e.target.value); }} />
        </label>
        <AttachmentPicker files={files} onChange={(f) => { setFileErrors([]); setFiles(f); }} onErrors={setFileErrors} disabled={busy} />
        <Errors errors={[...fileErrors, ...file.errors]} />
        <Button type="submit" className="self-start" disabled={busy || !area || !title.trim() || !body.trim()}>{uploading ? t('Attach.uploading') : t('Ideas.send')}</Button>
      </form>
    </Card>
  );
}

function IdeaBoard() {
  const { t } = useT('feedback');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const [filter, setFilter] = useState<IdeaStatus | 'all'>('all');
  const { data, isLoading } = useQuery({ queryKey: ['ideas', account.id, version], queryFn: () => listIdeas(viewer) });
  const shown = (data ?? []).filter((i) => filter === 'all' || i.status === filter).sort((a, b) => b.votes - a.votes || b.createdAt.localeCompare(a.createdAt));
  return (
    <section aria-labelledby="ideas-board" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="ideas-board" className="font-display text-2xl">{t('Ideas.boardHeading')}</h2>
        <label className="flex flex-col gap-1 text-sm">{t('Ideas.filter')}
          <select className={inputClass} value={filter} onChange={(e) => setFilter(e.target.value as IdeaStatus | 'all')}>
            <option value="all">{t('Ideas.all')}</option>
            {IDEA_STATUSES.map((s) => <option key={s} value={s}>{t(`Ideas.statuses.${s}`)}</option>)}
          </select>
        </label>
      </div>
      {isLoading ? <Skeleton className="h-40" /> : shown.length === 0 ? <p className="text-sm text-muted">{t('Ideas.none')}</p> : (
        <ul className="flex flex-col gap-3">{shown.map((i) => <IdeaRow key={i.id} idea={i} />)}</ul>
      )}
    </section>
  );
}

function IdeaRow({ idea }: { idea: Idea }) {
  const { t } = useT('feedback');
  const { viewer } = useViewer();
  const vote = useAdminMutation((on: boolean) => voteIdea(viewer, idea.id, on));
  return (
    <li>
      <Card className="flex gap-4 p-4">
        <div className="flex shrink-0 flex-col items-center gap-1">
          <button type="button" aria-pressed={idea.voted} disabled={idea.mine || vote.pending} onClick={() => vote.run(!idea.voted)}
            aria-label={idea.mine ? t('Ideas.ownIdea') : idea.voted ? t('Ideas.unvote', { title: idea.title }) : t('Ideas.vote', { title: idea.title })}
            title={idea.mine ? t('Ideas.ownIdea') : undefined}
            className="inline-flex size-11 items-center justify-center border border-line text-lg hover:border-tungsten disabled:opacity-50 aria-pressed:border-tungsten aria-pressed:bg-tungsten-soft">▲</button>
          <span className="text-sm tabular-nums" aria-label={t('Ideas.votes', { count: idea.votes })}>{idea.votes}</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="border border-line px-2 py-0.5">{t(`Ideas.statuses.${idea.status}`)}</span>
            <span className="text-muted">{t(`Ideas.areas.${idea.area}`)}</span>
            {idea.triage === 'duplicate' && <span className="text-muted">{t('Ideas.duplicate')}</span>}
            {idea.mine && <span className="text-muted">{t('Ideas.yours')}</span>}
          </div>
          <h3 className="font-display text-lg break-words">{idea.title}</h3>
          <p className="text-sm whitespace-pre-line break-words text-muted">{idea.body}</p>
          <AttachmentList items={idea.attachments} />
          <Errors errors={vote.errors} />
        </div>
      </Card>
    </li>
  );
}
