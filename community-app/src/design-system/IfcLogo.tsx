import { useState } from 'react';
import logoHero from '@/assets/brand/ifc-logo-hero.webp';
import logoLight from '@/assets/brand/ifc-logo-light.webp';
import logoMonoSvg from '@/assets/brand/ifc-logo.svg?raw';

/**
 * Indie Film Collective logo: Joey's own file, used exactly as he sent it (Nov 26: "change the logo to this logo"), a gold
 * clapper over white "indie film" with a red dot and gold "COLLECTIVE", on a transparent background. Nothing in it is
 * redrawn or traced. The app's gold, --color-gold #FCC01A, is sampled from this file, so the buttons, badges and accents
 * match it. Its white words need a dark background, so on the light theme his earlier light-background logo is still
 * used until there is a light version of this one. The earlier clapper trace (ifc-logo-clapper*.svg, Nov 17) and the
 * older logos are kept for going back but not imported.
 * If an image can't load in some host page, the plain one-colour vector logo takes its place.
 */
export const IFC_LOGO_RATIO = 760 / 790;
const LIGHT_LOGO_RATIO = 1930 / 631;

export function IfcLogo({ className, title = 'Indie Film Collective', onLight = false }: { className?: string; title?: string; /** Use the light-background logo. */ onLight?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <span role="img" aria-label={title} className={className} style={{ display: 'block', color: 'var(--color-text)' }} dangerouslySetInnerHTML={{ __html: logoMonoSvg }} />;
  }
  return (
    <img
      src={onLight ? logoLight : logoHero}
      alt={title}
      width={onLight ? 480 : 760}
      height={onLight ? 157 : 790}
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
      style={{ aspectRatio: String(onLight ? LIGHT_LOGO_RATIO : IFC_LOGO_RATIO) }}
    />
  );
}
