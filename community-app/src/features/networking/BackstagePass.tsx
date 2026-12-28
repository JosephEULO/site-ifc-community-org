import clsx from 'clsx';
import type { CSSProperties } from 'react';
import { useT } from '@/core/i18n';
import { glowLabel, inkOn, type RoleColorGroup } from '@/core/roleColors';
import { IfcLogo } from '@/design-system';
import { QrCode } from './qr';
import type { PassPerson } from './people';
import './pass.css';

export type PassSize = 's43' | 's34' | 's46';

export interface PassEvent {
  name: string;
  when: string;
  /** Where the back's QR code leads: the event's page or its networking Space. */
  link?: string;
}

/** Long names and roles shrink to fit instead of breaking mid-word ("Cinematographer" stays one word). */
export function fitScale(text: string, fits: number, floor = 0.55, lines = 2.2): number {
  const longest = Math.max(1, ...text.split(/\s+/).map((w) => w.length));
  return Math.max(floor, Math.min(1, fits / longest, (fits * lines) / Math.max(1, text.length)));
}

/** On a 4 x 3 pass the role keeps to one line where it can, so the band stays short and the name keeps its room. */
const ROLE_LINES: Record<PassSize, number> = { s43: 1.3, s34: 2.2, s46: 2.2 };

/** Names may shrink further than roles, so a long single-word surname stays whole on a 4 x 3 pass (code check, Low 3). */
export const NAME_FLOOR = 0.42;
const NAME_FITS: Record<PassSize, number> = { s43: 10, s34: 12, s46: 11 };
const ROLE_FITS: Record<PassSize, number> = { s43: 11, s34: 11, s46: 11 };

export interface PassOptions {
  size: PassSize;
  ink: boolean;
  showMore: boolean;
  showChapter: boolean;
  showNumber: boolean;
}

/** The band's colors. No group yet: neutral gray, so the pass still prints and Admin can place the role later. */
export function bandStyle(group: RoleColorGroup | null): CSSProperties {
  const color = group?.color ?? '#8A8A8A';
  return {
    '--band': color,
    '--band-ink': inkOn(color),
    // The plate behind the words matches the text: light behind dark text, dark behind light text.
    '--plate': inkOn(color) === '#111111' ? 'rgb(255 255 255 / 0.72)' : 'rgb(0 0 0 / 0.5)',
  } as CSSProperties;
}

/** The front of a backstage pass (Joey's spec, Nov 20): logo, event, name, solid role band with code and necklace color, QR. */
export function PassFront({ person, group, event, options, number, rounded }: {
  person: PassPerson; group: RoleColorGroup | null; event: PassEvent; options: PassOptions; number: string; rounded?: boolean;
}) {
  const { t } = useT('networking');
  const [primary, ...more] = person.roles;
  const glow = group ? glowLabel(group) : '';
  const moreLine = options.showMore && more.length ? t('Pass.also', { roles: more.map((r) => r.text).join(' · ') }) : '';
  const chapter = options.showChapter ? person.chapter : '';
  const passNo = options.showNumber ? number : '';
  const meta = (
    <div className="meta">
      {chapter}
      {chapter && passNo ? ' · ' : null}
      {passNo && <span className="num">{passNo}</span>}
    </div>
  );
  const qr = person.qrUrl ? (
    <div className="qrbox">
      <div className="qr"><QrCode value={person.qrUrl} label={t('Pass.qrProfile', { name: person.name })} /></div>
      <div className="qrcap">{t('Pass.scanToConnect')}</div>
    </div>
  ) : null;
  const band = (
    <div className="band" style={bandStyle(group)}>
      <span className="code">{group?.code ?? '—'}</span>
      <span className="role" style={{ '--fit': fitScale(primary?.text ?? t('Pass.noRole'), ROLE_FITS[options.size], 0.55, ROLE_LINES[options.size]) } as CSSProperties}>{primary?.text ?? t('Pass.noRole')}</span>
      {glow && <span className="glow">{t('Pass.necklace', { color: glow })}</span>}
    </div>
  );
  const head = (
    <div className="head">
      <IfcLogo className="logo" onLight={options.ink} />
      <div className="kicker">{t('Pass.kicker')}</div>
    </div>
  );
  return (
    <div className={clsx('ifc-pass', options.size, options.ink && 'ink', rounded && 'rounded')}>
      <div className="slate" />
      <div className="hole" />
      {options.size === 's43' ? (
        <div className="inner">
          {head}
          {/* The QR shrinks to the room above the band rather than sliding under it (Governor, report 42). */}
          <div className="top">
            <div className="who">
              <div className="evt">{[event.name, event.when].filter(Boolean).join(' · ')}</div>
              <div className="name" style={{ '--fit': fitScale(person.name, NAME_FITS[options.size], NAME_FLOOR) } as CSSProperties}>{person.name}</div>
            </div>
            {qr}
          </div>
          {band}
          <div className="bottom">
            <div className="more">{moreLine}</div>
            {meta}
          </div>
        </div>
      ) : (
        <div className="inner">
          {head}
          <div className="evt">{event.name}{event.when ? <><br />{event.when}</> : null}</div>
          <div className="name" style={{ '--fit': fitScale(person.name, NAME_FITS[options.size], NAME_FLOOR) } as CSSProperties}>{person.name}</div>
          {band}
          <div className="lower">
            <div>
              {moreLine && <div className="more">{moreLine}</div>}
              {meta}
            </div>
            {qr}
          </div>
        </div>
      )}
    </div>
  );
}

/** The back: the event's QR code (when there's a link), so people keep talking after the night. */
export function PassBack({ event, options, rounded }: { event: PassEvent; options: PassOptions; rounded?: boolean }) {
  const { t } = useT('networking');
  return (
    <div className={clsx('ifc-pass back', options.size, options.ink && 'ink', rounded && 'rounded')}>
      <div className="slate" />
      <div className="hole" />
      <div className="inner">
        <div className="big">{t('Pass.backTitle')}</div>
        {event.link ? (
          <div className="qr"><QrCode value={event.link} label={t('Pass.qrEvent', { event: event.name })} /></div>
        ) : (
          <IfcLogo className="logo" onLight={options.ink} />
        )}
        <div className="sub">{event.link ? t('Pass.backBody', { event: event.name }) : event.name}</div>
        <div className="tag">{t('Pass.tagline')}</div>
      </div>
    </div>
  );
}
