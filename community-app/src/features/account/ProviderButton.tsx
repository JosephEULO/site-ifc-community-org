/**
 * The official sign-in buttons (Joey picked design F, Dec 4, 2026: "we're going to use the same buttons on every site").
 * Each brand's button follows its own published rules: Apple's white button with Apple's logo, Google's dark button with
 * the four-color G in Roboto Medium, Facebook blue with the white "f". The logos are local files in
 * src/assets/sign-in (never redrawn or recolored). The passkey button is ours: dark inside, gold outline and text.
 * All are full width, at least 48px tall with 10px corners, the same size as "Email me a code" in the design. Long labels
 * (the passkey one in Spanish, French or Portuguese on a phone) wrap onto a second line instead of running off (Governor M1).
 */
import clsx from 'clsx';
import { useEffect } from 'react';
import appleLogo from '@/assets/sign-in/apple-logo.svg';
import facebookF from '@/assets/sign-in/facebook-f.svg';
import googleG from '@/assets/sign-in/google-g.svg';
import type { OAuthProvider } from '@/core/auth/account';

type Kind = OAuthProvider | 'passkey';

const shared =
  'relative flex min-h-12 w-full items-center justify-center gap-2.5 rounded-[10px] py-2 text-center leading-tight transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tungsten disabled:cursor-not-allowed disabled:opacity-60';

const looks: Record<Kind, string> = {
  // Apple's white button. On a light page Apple asks for its "white with outline" version, so the edge shows.
  apple: "px-3 bg-white text-black text-[17px] font-medium hover:brightness-95 [[data-theme=light]_&]:border [[data-theme=light]_&]:border-black",
  // Google's dark theme: #131314 fill, #8E918F edge, #E3E3E3 text, Roboto Medium.
  google: "px-3 border border-[#8E918F] bg-[#131314] text-[#E3E3E3] text-base font-medium tracking-[0.25px] hover:brightness-110",
  // Facebook blue with white text.
  facebook: 'px-3 bg-[#1877F2] text-white text-base font-bold hover:brightness-110',
  // Our passkey button: dark inside so it reads as a different choice from the solid gold "Email me a code".
  passkey: 'px-12 border-[1.5px] border-gold bg-[#0B0A08] text-gold text-base font-bold hover:bg-[#1a1608]',
};

export const providerButtonClass = (kind: Kind) => clsx(shared, looks[kind]);

/** Each brand's typeface: Apple's system font, Google's Roboto Medium (loaded by useBrandFonts), Helvetica for Facebook. */
const fonts: Partial<Record<Kind, string>> = {
  apple: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', Helvetica, Arial, sans-serif",
  google: 'Roboto, Arial, sans-serif',
  facebook: 'Helvetica, Arial, sans-serif',
};
export const providerButtonStyle = (kind: Kind): React.CSSProperties | undefined => (fonts[kind] ? { fontFamily: fonts[kind] } : undefined);

/** Roboto Medium for Google's button, fetched only on screens that show the sign-in buttons (Code check L3). */
export function useBrandFonts() {
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById('ifc-brand-fonts')) return;
    const link = document.createElement('link');
    link.id = 'ifc-brand-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Roboto:wght@500&display=swap';
    document.head.appendChild(link);
  }, []);
}

const marks: Partial<Record<OAuthProvider, { src: string; className: string }>> = {
  apple: { src: appleLogo, className: 'h-5 w-[17px]' },
  google: { src: googleG, className: 'size-5' },
  facebook: { src: facebookF, className: 'size-5' },
};

/** The brand's own logo, before the words (each brand's rule), hidden from screen readers since the words say it. */
export function BrandMark({ provider }: { provider: OAuthProvider }) {
  const m = marks[provider];
  return m ? <img src={m.src} alt="" aria-hidden data-brand={provider} className={clsx('flex-none', m.className)} draggable={false} /> : null;
}

/** Fingerprint / face-scan, in gold, for the passkey button. */
export function PasskeyIcons() {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <span className="inline-flex flex-none items-center gap-[3px]" aria-hidden>
      <svg viewBox="0 0 24 24" className="size-5" {...p}>
        <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" /><path d="M14 13.12c0 2.38 0 6.38-1 8.88" /><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
        <path d="M2 12a10 10 0 0 1 18-6" /><path d="M2 16h.01" /><path d="M21.8 16c.2-2 .131-5.354 0-6" />
        <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" /><path d="M8.65 22c.21-.66.45-1.32.57-2" /><path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
      </svg>
      <span className="text-base font-normal opacity-85">/</span>
      <svg viewBox="0 0 24 24" className="size-5" {...p}>
        <path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" /><path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" />
        <path d="M8 14s1.5 2 4 2 4-2 4-2" /><path d="M9 9h.01" /><path d="M15 9h.01" />
      </svg>
    </span>
  );
}
