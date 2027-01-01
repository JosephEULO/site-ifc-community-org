import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { fmtAgo, Trans, useT } from '@/core/i18n';
import { reportReasonLabel } from '@/core/moderation/reports';
import { canModerate } from '@/core/permissions';
import { getPhotoReports, profilePhotosOn, reviewPhoto, type PhotoReportItem } from '@/core/profilePhotos';
import { Button, Card, Pill } from '@/design-system';
import { useAdminMutation } from '@/features/admin/useAdminMutation';
import { PhotoPicture } from '@/features/profiles/photos/PhotoPicture';

/**
 * Reported profile photos (kit feature profile_photos; PHOTOS-001). A reported photo stays up until a moderator looks, except
 * for the person who reported it. Hide keeps it for its member and the team only; Leave it up closes the reports. One decision
 * closes every report on the photo and goes in the audit log. Community moderators and the Super Admin only.
 */
export function PhotoReports() {
  const { viewer, account } = useViewer();
  const { t } = useT('mod_profile_photos');
  const version = useSession((s) => s.storeVersion);
  const mod = canModerate(viewer) && profilePhotosOn();
  const { data, isPending } = useQuery({ queryKey: ['photo-report-queue', account.id, version], queryFn: () => getPhotoReports(viewer), enabled: mod, placeholderData: (previous) => previous });
  if (!mod || isPending) return null;
  return (
    <section aria-labelledby="photo-reports" className="flex flex-col gap-4">
      <h2 id="photo-reports" className="font-display text-2xl">{t('queue.title')}</h2>
      {!data ? <p role="alert" className="text-sm text-danger">{t('queue.failed')}</p>
        : data.length === 0 ? <p className="text-sm text-muted">{t('queue.empty')}</p>
          : <ul className="flex flex-col gap-4">{data.map((item) => <PhotoReportCard key={item.id} item={item} />)}</ul>}
    </section>
  );
}

function PhotoReportCard({ item }: { item: PhotoReportItem }) {
  const { viewer } = useViewer();
  const { t } = useT('mod_profile_photos');
  const { t: tm } = useT('moderation');
  const decide = useAdminMutation((action: 'hide' | 'keep') => reviewPhoto(viewer, item.id, action));
  const reasons = Object.entries(item.reports.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.reason]: (acc[r.reason] ?? 0) + 1 }), {}));
  const notes = item.reports.filter((r) => r.note.trim());
  return (
    <Card as="li" className="flex flex-col gap-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Pill tone="tungsten">{tm('ProjectReports.reports', { count: item.reports.length })}</Pill>
        <span>{tm('ProjectReports.firstReported', { ago: fmtAgo(item.firstReportedAt) })}</span>
        <Pill>{item.hidden ? tm('ProjectReports.alreadyHidden') : t('queue.stillUp')}</Pill>
      </div>
      <div className="flex flex-col gap-4 sm:flex-row">
        <PhotoPicture photo={item} alt={item.description || t('queue.photo')} className="max-h-72 w-full rounded-lg bg-black object-contain sm:w-64 sm:shrink-0" />
        <div className="flex min-w-0 flex-col gap-3">
          <p className="text-sm text-muted"><Trans t={t} i18nKey="queue.byOwner" values={{ name: item.owner.displayName }} components={{ a: <Link to={`/members/${item.owner.handle}`} className="text-text hover:underline" /> }} /></p>
          {item.description && <p className="break-words border-s-2 border-line ps-3 text-sm text-text/90">{item.description}</p>}
          <div>
            <h3 className="label-caps text-tungsten">{tm('ProjectReports.reasons')}</h3>
            <ul className="mt-1 flex flex-wrap gap-2 text-sm">
              {reasons.map(([reason, count]) => <li key={reason} className="border border-line px-2 py-1">{reportReasonLabel(reason)}{count > 1 ? ` ×${count}` : ''}</li>)}
            </ul>
            {notes.length > 0 && <ul className="mt-2 flex flex-col gap-1 text-sm text-text/85">{notes.map((r, i) => <li key={i} className="break-words">“{r.note}”</li>)}</ul>}
          </div>
        </div>
      </div>
      {decide.errors.length > 0 && <p role="alert" className="text-sm text-danger">{decide.errors[0]}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="danger" disabled={decide.pending} onClick={() => decide.run('hide')}>{item.hidden ? t('queue.keepHidden') : t('queue.hide')}</Button>
        <Button type="button" variant="secondary" disabled={decide.pending} onClick={() => decide.run('keep')}>{tm('ProjectReports.leaveUp')}</Button>
      </div>
    </Card>
  );
}
