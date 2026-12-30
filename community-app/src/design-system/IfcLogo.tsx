import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { adminStore } from '@/core/api/adminStore';
import logoHero from '@/assets/brand/ifc-logo-hero.webp';
import logoHeroBody from '@/assets/brand/ifc-logo-hero-body.webp';
import logoHeroArm from '@/assets/brand/ifc-logo-hero-arm.webp';
import logoLight from '@/assets/brand/ifc-logo-light-plain.webp';
import logoMonoSvg from '@/assets/brand/ifc-logo.svg?raw';
import { DEFAULT_THEME, type ThemeId } from '@/core/themes/themes';

// The recoloured logos for the member themes: only their addresses are bundled here, so a browser downloads only the
// file it shows (the active theme's), never all of them.
const THEMED = import.meta.glob<string>('@/assets/brand/themes/*.webp', { eager: true, query: '?url', import: 'default' });
/** The recoloured file for a theme and part (the full logo, or the hover clap's body and arm), or null to use the original. */
export function themedLogo(palette: ThemeId | null | undefined, part: 'hero' | 'body' | 'arm'): string | null {
  if (!palette || palette === DEFAULT_THEME) return null;
  const hit = Object.entries(THEMED).find(([path]) => path.endsWith(`/ifc-logo-${part}-${palette}.webp`));
  return hit ? hit[1] : null;
}

/**
 * Indie Film Collective logo: Joey's own file, used exactly as he sent it (Nov 26: "change the logo to this logo"), a gold
 * clapper over white "indie film" with a red dot and gold "COLLECTIVE", on a transparent background. Nothing in it is
 * redrawn or traced. The app's gold, --color-gold #FCC01A, is sampled from this file, so the buttons, badges and accents
 * match it. Its white words need a dark background, so on the light theme his earlier light-background logo is still
 * used until there is a light version of this one. Its gold corner brackets are taken off (Joey, Dec 2: "On the now logo,
 * remove the brackets"): ifc-logo-light-plain is his light logo with only the four brackets erased and the empty edges
 * trimmed; nothing else in it is changed. The bracketed file (ifc-logo-light.webp) is kept for going back.
 * The earlier clapper trace (ifc-logo-clapper*.svg, Nov 17) and the
 * older logos are kept for going back but not imported.
 * If an image can't load in some host page, the plain one-colour vector logo takes its place.
 *
 * Logo hover animation (Joey, 2026-11-28: "Can we make the logo animate on hover like the front site?"), behind the
 * logo_hover switch, which starts off. With `hoverClap` on the dark logo, it shows the front site's two halves of this
 * same file, cut by Joey at the clapper's hinge (ifc-logo-hero-body.webp and ifc-logo-hero-arm.webp, copied unchanged
 * from the front site's sections/hero.html assets), stacked so they look exactly like the single file, over the front
 * site's soft gold glow. When a mouse moves onto it, the arm opens and snaps shut with a glow flash (the front site's
 * arm-clap and glow-flash, 0.7s), once; it can clap again after it finishes. Only for a real mouse
 * ((hover: hover) and (pointer: fine)) and never under reduced motion. Switch off, or the light logo: the single image.
 *
 * Member themes (THEMES-001, member_themes switch, starts off). Owner, Dec 20, 2026: "Can we make the clapperboard in the
 * logo change color too depending on what the user chooses?", then "We will use the slate logo for both light and dark
 * options". With `palette` set to a theme other than Golden Hour, this same clapper logo is shown, recoloured offline by
 * scripts/themes/recolor-logo.py into src/assets/brand/themes/: its gold (the clapper and COLLECTIVE) becomes the theme's
 * accent at the same lightness, and on light themes its white "indie film" becomes the theme's text colour, so it reads
 * on a light page; the red dot, the edges and the transparency are untouched. Light themes show it instead of the light
 * logo. Golden Hour, no theme, or the switch off: the original files, exactly as before. Passes and badges never pass
 * `palette`, so they keep the gold.
 */
export const IFC_LOGO_RATIO = 760 / 790;
const LIGHT_LOGO_RATIO = 1743 / 594;
const CLAP_QUERY = '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';

function canClap(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(CLAP_QUERY).matches;
}

export function IfcLogo({ className, title = 'Indie Film Collective', onLight: onLightAsked = false, hoverClap = false, palette = null, clapKey }: {
  className?: string;
  title?: string;
  /** Use the light-background logo. */
  onLight?: boolean;
  /** The member's colour theme (member_themes): the clapper logo in its colours, on light themes too. */
  palette?: ThemeId | null;
  /** Clap like the front site's logo when a mouse moves onto it, while the logo_hover switch is on (dark logo only). */
  hoverClap?: boolean;
  /**
   * The phone menu button's clap (SIDEMENU-001, Tony Dec 29: "have it animate ... and then when somebody presses on it,
   * the side menu opens"): set, the dark logo claps once when it appears and again each time this number changes, with
   * no switch and no mouse needed. Never while the device asks for less motion (styles.css).
   */
  clapKey?: number;
}) {
  const themedHero = themedLogo(palette, 'hero');
  const onLight = onLightAsked && !themedHero;
  const [failed, setFailed] = useState(false);
  const [clapping, setClapping] = useState(false);
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(fallback.current), []);
  const stop = useCallback(() => { clearTimeout(fallback.current); setClapping(false); }, []);
  // As on the front site, the clap ends on the arm's own animationend (a plain listener, so it works in every host).
  const onArmEnd = useCallback((e: Event) => { if ((e as AnimationEvent).animationName === 'ifc-arm-clap') stop(); }, [stop]);
  const armRef = useCallback((arm: HTMLImageElement | null) => {
    if (!arm) return;
    arm.addEventListener('animationend', onArmEnd);
    return () => arm.removeEventListener('animationend', onArmEnd);
  }, [onArmEnd]);

  // The menu button's clap: once on arrival, then on each press (clapKey changes). A clap still running is left to finish.
  const tapClap = clapKey !== undefined && !onLight;
  useEffect(() => {
    if (!tapClap) return;
    setClapping(true);
    clearTimeout(fallback.current);
    fallback.current = setTimeout(stop, 1000);
  }, [tapClap, clapKey, stop]);

  if (failed) {
    return <span role="img" aria-label={title} className={className} style={{ display: 'block', color: 'var(--color-text)' }} dangerouslySetInnerHTML={{ __html: logoMonoSvg }} />;
  }

  if (tapClap || (hoverClap && !onLight && adminStore.isModuleOn('logo_hover'))) {
    const clap = () => {
      // Like the front site, a clap that is still running is never restarted.
      if (clapping || !canClap()) return;
      setClapping(true);
      // This only frees the clap if the arm's animationend never comes.
      clearTimeout(fallback.current);
      fallback.current = setTimeout(stop, 1000);
    };
    return (
      <span
        data-testid="ifc-logo-clap"
        className={clsx('ifc-logo-clap', className, clapping && 'is-clapping', tapClap && 'is-tap-clap')}
        onMouseEnter={hoverClap ? clap : undefined}
      >
        <img src={themedLogo(palette, 'body') ?? logoHeroBody} alt={title} width={760} height={790} decoding="async" onError={() => setFailed(true)} style={{ aspectRatio: String(IFC_LOGO_RATIO) }} />
        <img src={themedLogo(palette, 'arm') ?? logoHeroArm} alt="" aria-hidden="true" width={760} height={790} decoding="async" onError={() => setFailed(true)} className="ifc-logo-arm" ref={armRef} />
      </span>
    );
  }

  return (
    <img
      src={onLight ? logoLight : themedHero ?? logoHero}
      alt={title}
      width={onLight ? 433 : 760}
      height={onLight ? 148 : 790}
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
      style={{ aspectRatio: String(onLight ? LIGHT_LOGO_RATIO : IFC_LOGO_RATIO) }}
    />
  );
}
