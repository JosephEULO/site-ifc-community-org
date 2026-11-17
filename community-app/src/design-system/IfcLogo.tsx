import { useState } from 'react';
import logoClapper from '@/assets/brand/ifc-logo-clapper.svg';
import logoLight from '@/assets/brand/ifc-logo-light.webp';
import logoMonoSvg from '@/assets/brand/ifc-logo.svg?raw';

/**
 * Indie Film Collective logo: Joey's clapper artwork (Nov 17: "Replace the logo with this"), a yellow clapper over
 * white "indie film" and yellow "COLLECTIVE". The bundled file is a vector traced from his PNG, which is kept as
 * src/assets/brand/ifc-logo-clapper-original.png; the trace drops the rough cut-out (the yellow halo, the specks in
 * the white letters and around the top) and keeps his shapes. Its gold is the active side-menu button's gold, the same
 * top-to-bottom gradient (#e8b94f to #c9952f, StudioSidebar), once over the clapper and once over "COLLECTIVE" (Joey, Nov 17:
 * "make the logo match the button"), and the dot over the "i" in "film" is the app's LIVE red, --live-red #FF2D2D (Joey, Nov 17:
 * "make the dot over the i in film red"); the trace in his own yellow is kept as ifc-logo-clapper-original-gold.svg. Its white words need a dark
 * background, so on the light theme his earlier light-background logo is still used until there is a light version
 * of this one. The earlier dark logo files (ifc-logo-color*) are kept for going back.
 * If an image can't load in some host page, the plain one-colour vector logo takes its place.
 */
export const IFC_LOGO_RATIO = 950 / 1164;
const LIGHT_LOGO_RATIO = 1930 / 631;

export function IfcLogo({ className, title = 'Indie Film Collective', onLight = false }: { className?: string; title?: string; /** Use the light-background logo. */ onLight?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <span role="img" aria-label={title} className={className} style={{ display: 'block', color: 'var(--color-text)' }} dangerouslySetInnerHTML={{ __html: logoMonoSvg }} />;
  }
  return (
    <img
      src={onLight ? logoLight : logoClapper}
      alt={title}
      width={onLight ? 480 : 950}
      height={onLight ? 157 : 1164}
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
      style={{ aspectRatio: String(onLight ? LIGHT_LOGO_RATIO : IFC_LOGO_RATIO) }}
    />
  );
}
