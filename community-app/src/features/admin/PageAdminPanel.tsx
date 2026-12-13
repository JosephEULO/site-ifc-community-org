/**
 * The Admin tab (Joey, 2026-11-12): one panel for every page with a banner. Spaces show it as a tab;
 * Events, Projects, Home and the Indie Film Lab page show it in an "Admin" section that opens and
 * closes. It holds the banner, slides and picture buttons that used to sit on the banner itself, the
 * picture-over-banner switch, and a way into the About editor. Pages pass only the parts they have,
 * and render it only for people who may change that page.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { WriteResult } from '@/core/profile/schema';
import type { MockStill } from '@/core/types';
import { Button, Card, ErrorList, Icon, Switch } from '@/design-system';
import { PictureEditButton, type PictureEditorProps, type PictureOwner } from '@/features/media/PictureEditor';
import { HeroSlidesButton, type HeroSlidesButtonProps } from '@/features/hero/HeroSlidesEditor';
import { useT } from '@/core/i18n';

export interface PageAdminPanelProps {
  /** Whose page, for labels: "Crew Call’s", "the Home page’s". */
  ownerLabel: string;
  /** Heading level of the panel's title (sections use the next level). */
  level?: 2 | 3;
  banner?: { current: MockStill; shade?: number; onSave: PictureEditorProps['onSave']; onSaveShade?: PictureEditorProps['onSaveShade'] };
  /** Edit slides. The Slider Revolution field inside stays Super Admin only. */
  slides?: Omit<HeroSlidesButtonProps, 'trigger' | 'ownerLabel' | 'className'>;
  picture?: { current: MockStill; initials: string; onSave: PictureEditorProps['onSave']; /** Members' pictures are round; everything else is square. */ shape?: 'round' | 'square' };
  /** Whose banner and picture these are, so uploads go where the database lets this person change them. */
  pictureOwner?: PictureOwner;
  /** Only for pages that draw their own picture over the banner. */
  pictureToggle?: { checked: boolean; label: string; hint?: string; onChange: (on: boolean) => Promise<WriteResult<boolean>> };
  /** Opens the About editor where the About text lives. */
  about?: { onEdit: () => void };
  /** More controls that belong to this page (e.g. the Lab card picture on Home). */
  children?: ReactNode;
  /** In place of "Admin" and its line, where the panel isn't an admin tool (a member's own Edit Profile). */
  title?: string;
  intro?: string;
  /** The heading's id, for links straight to the panel. */
  headingId?: string;
}

function Section({ title, level, children }: { title: string; level: 3 | 4; children: ReactNode }) {
  const id = useId();
  const H = level === 3 ? 'h3' : 'h4';
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <H id={id} className="label-caps text-tungsten">{title}</H>
      {children}
    </section>
  );
}

function PictureToggle({ toggle }: { toggle: NonNullable<PageAdminPanelProps['pictureToggle']> }) {
  const { t } = useT('admin');
  const hintId = useId();
  const [checked, setChecked] = useState(toggle.checked);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  useEffect(() => setChecked(toggle.checked), [toggle.checked]);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-4">
        <span className="min-w-0 text-sm">
          <span className="block font-medium">{toggle.label}</span>
          {toggle.hint && <span id={hintId} className="mt-0.5 block text-xs text-muted">{toggle.hint}</span>}
        </span>
        <Switch
          checked={checked}
          label={toggle.label}
          describedBy={toggle.hint ? hintId : undefined}
          disabled={busy}
          onChange={async (next) => {
            setBusy(true);
            setErrors([]);
            setChecked(next);
            const result = await toggle.onChange(next);
            setBusy(false);
            if (!result.ok) { setChecked(!next); setErrors(result.errors); setStatus(''); return; }
            setStatus(next ? t('PictureToggle.shown') : t('PictureToggle.hidden'));
          }}
        />
      </div>
      <p role="status" className="text-xs text-muted">{status}</p>
      {errors.length > 0 && <ErrorList errors={errors} />}
    </div>
  );
}

export function PageAdminPanel({ ownerLabel, level = 2, banner, slides, picture, pictureOwner, pictureToggle, about, children, title, intro, headingId }: PageAdminPanelProps) {
  const { t } = useT('admin');
  const generatedId = useId();
  const titleId = headingId ?? generatedId;
  const H = level === 2 ? 'h2' : 'h3';
  const inner = (level + 1) as 3 | 4;
  return (
    <section aria-labelledby={titleId}>
      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <div>
          <H id={titleId} className="flex scroll-mt-24 items-center gap-2 font-display text-2xl"><Icon name={title ? 'image' : 'admin'} className="size-5 text-tungsten" />{title ?? t('PageAdminPanel.title')}</H>
          <p className="mt-1 text-sm text-muted">{intro ?? t('PageAdminPanel.intro')}</p>
        </div>
        {(banner || slides) && (
          <Section title={t('PageAdminPanel.banner')} level={inner}>
            <div className="flex flex-wrap gap-2">
              {banner && <PictureEditButton slot="banner" trigger="button" ownerLabel={ownerLabel} owner={pictureOwner} current={banner.current} shadeValue={banner.shade} onSave={banner.onSave} onSaveShade={banner.onSaveShade} />}
              {slides && <HeroSlidesButton {...slides} trigger="button" ownerLabel={ownerLabel} />}
            </div>
            {banner?.onSaveShade && <p className="text-xs text-muted">{t('PageAdminPanel.gradient')}</p>}
          </Section>
        )}
        {(picture || pictureToggle) && (
          <Section title={t('PageAdminPanel.picture')} level={inner}>
            {picture && (
              <div className="flex flex-wrap gap-2">
                <PictureEditButton slot="avatar" trigger="button" ownerLabel={ownerLabel} owner={pictureOwner} initials={picture.initials} current={picture.current} shape={picture.shape ?? 'square'} onSave={picture.onSave} />
              </div>
            )}
            {pictureToggle && <PictureToggle toggle={pictureToggle} />}
          </Section>
        )}
        {about && (
          <Section title={t('PageAdminPanel.about')} level={inner}>
            <div><Button type="button" variant="secondary" className="px-3 py-2" onClick={about.onEdit}>{t('EditableAbout.edit')}</Button></div>
          </Section>
        )}
        {children}
      </Card>
    </section>
  );
}

/**
 * An "Admin" section that opens and closes, for pages where a tab doesn't fit (Home, the Lab page,
 * each event and project card). Closed until asked for, so the page reads cleanly.
 */
/** `actions` sit on the same row, right after the Admin button (Joey, 2026-11-15: "move Arrange Cards next to Admin"). */
export function AdminSection({ context, children, className, actions }: { context?: string; children: ReactNode; className?: string; actions?: ReactNode }) {
  const { t } = useT('admin');
  const [open, setOpen] = useState(false);
  const regionId = useId();
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen((o) => !o)}
        className="label-caps inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-text transition hover:border-tungsten motion-reduce:transition-none"
      >
        <Icon name="admin" className="size-4 text-tungsten" />{t('PageAdminPanel.title')}{context && <span className="sr-only">: {context}</span>}
        <span aria-hidden className="text-muted">{open ? '−' : '+'}</span>
      </button>
      {actions}
      </div>
      <div id={regionId} hidden={!open} className="mt-3">
        {open && children}
      </div>
    </div>
  );
}
