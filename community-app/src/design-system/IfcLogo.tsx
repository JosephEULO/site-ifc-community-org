import { useState } from 'react';
import logoColor from '@/assets/brand/ifc-logo-color.webp';
import logoBlack from '@/assets/brand/ifc-logo-black.webp';
import logoMonoSvg from '@/assets/brand/ifc-logo.svg?raw';

/**
 * Indie Film Collective logo: Joey's full-colour artwork, flat version (white "indie film",
 * red dot, gold "COLLECTIVE", gold viewfinder corners, tagline). Earlier versions are kept as
 * ifc-logo-color-gradient* and ifc-logo-color-flat-v1*. The bundled file is a cleaned,
 * resized copy of his PNG (480px wide: twice the largest size it is shown at); the cleaned full-size master is src/assets/brand/ifc-logo-color-master.png.
 * The preview build inlines it into the page. If an image can't load in some host page,
 * the plain one-colour vector logo (traced from his black version) takes its place.
 * On the light theme, his all-black version is used (resized from ifc-logo-black.png).
 */
export const IFC_LOGO_RATIO = 1934 / 657;
const BLACK_LOGO_RATIO = 480 / 137;

export function IfcLogo({ className, title = 'Indie Film Collective', onLight = false }: { className?: string; title?: string; /** Use the black logo for a light background. */ onLight?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <span role="img" aria-label={title} className={className} style={{ display: 'block', color: 'var(--color-text)' }} dangerouslySetInnerHTML={{ __html: logoMonoSvg }} />;
  }
  return (
    <img
      src={onLight ? logoBlack : logoColor}
      alt={title}
      width={480}
      height={onLight ? 137 : 163}
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
      style={{ aspectRatio: String(onLight ? BLACK_LOGO_RATIO : IFC_LOGO_RATIO) }}
    />
  );
}
