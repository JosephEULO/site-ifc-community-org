import { useState } from 'react';
import logoColor from '@/assets/brand/ifc-logo-color.webp';
import logoLight from '@/assets/brand/ifc-logo-light.webp';
import logoMonoSvg from '@/assets/brand/ifc-logo.svg?raw';

/**
 * Indie Film Collective logo: Joey's full-colour artwork, flat version (white "indie film",
 * red dot, gold "COLLECTIVE", gold viewfinder corners, tagline). Earlier versions are kept as
 * ifc-logo-color-gradient* and ifc-logo-color-flat-v1*. The bundled file is a cleaned,
 * resized copy of his PNG (480px wide: twice the largest size it is shown at); the cleaned full-size master is src/assets/brand/ifc-logo-color-master.png.
 * The preview build inlines it into the page. If an image can't load in some host page,
 * the plain one-colour vector logo (traced from his black version) takes its place.
 * On the light theme, his light-background version is used (black "indie film", red dot, gold
 * "COLLECTIVE" and corners): his file with its white background made transparent, cropped and
 * resized to 480px. Full-size master: src/assets/brand/ifc-logo-light-master.png.
 */
export const IFC_LOGO_RATIO = 1934 / 657;
const LIGHT_LOGO_RATIO = 1930 / 631;

export function IfcLogo({ className, title = 'Indie Film Collective', onLight = false }: { className?: string; title?: string; /** Use the light-background logo. */ onLight?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <span role="img" aria-label={title} className={className} style={{ display: 'block', color: 'var(--color-text)' }} dangerouslySetInnerHTML={{ __html: logoMonoSvg }} />;
  }
  return (
    <img
      src={onLight ? logoLight : logoColor}
      alt={title}
      width={480}
      height={onLight ? 157 : 163}
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
      style={{ aspectRatio: String(onLight ? LIGHT_LOGO_RATIO : IFC_LOGO_RATIO) }}
    />
  );
}
