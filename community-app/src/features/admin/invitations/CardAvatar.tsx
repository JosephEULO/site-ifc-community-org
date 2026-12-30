import { useEffect, useRef, useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { onboardingCardPhoto, type OnboardingSignup } from '@/core/onboardingSignups';
import { Avatar } from '@/design-system';
import { cardPhotoUrl } from '../cardPhotoCache';

type Size = 'feature' | 'md' | 'sm';
/**
 * Front door v2 (front_door_v2): the card's avatar, in the community's avatar shape (the same Avatar every member has, a
 * rounded square). In order: the member's own community picture once they have joined; else the website card's private
 * photo, fetched with the Super Admin's sign-in as a blob (never an address anyone could reuse, never the storage key)
 * once its card scrolls into view and then kept for the session (cardPhotoCache.ts);
 * else initials (also while the photo loads).
 */
export function CardAvatar({ card: c, name, size = 'feature' }: { card: OnboardingSignup; name: string; size?: Size }) {
  if (c.member) return <span data-avatar="member" className="shrink-0"><Avatar member={{ id: c.member.id, handle: c.member.handle, displayName: c.member.displayName, avatar: c.member.avatar }} size={size} liveAs={null} onlineDot={false} /></span>;
  return <CardPhoto card={c} name={name} size={size} />;
}

function CardPhoto({ card: c, name, size }: { card: OnboardingSignup; name: string; size: Size }) {
  const { viewer, account } = useViewer();
  const [src, setSrc] = useState<string | undefined>(undefined);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  // Asked for only when the card scrolls into view (all at once where the browser can't tell), then kept for the session.
  useEffect(() => {
    if (!c.hasPhoto || seen) return undefined;
    if (typeof IntersectionObserver !== 'function' || !box.current) { setSeen(true); return undefined; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(box.current);
    return () => io.disconnect();
  }, [c.hasPhoto, seen]);
  // signup_card_edit: a photo the Super Admin replaced or removed is asked for again (the key carries when the card was edited).
  const edited = c.edited?.editedAt;
  useEffect(() => {
    if (!c.hasPhoto) { setSrc(undefined); return undefined; }
    if (!seen) return undefined;
    let gone = false;
    void cardPhotoUrl(`${account.id}:${c.id}${edited ? `:${edited}` : ''}`, () => onboardingCardPhoto(viewer, c.id)).then((url) => { if (!gone && url) setSrc(url); });
    return () => { gone = true; };
  }, [c.id, c.hasPhoto, seen, viewer, account.id, edited]);
  return <span ref={box} data-avatar={src ? 'photo' : 'initials'} className="shrink-0"><Avatar member={{ displayName: name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: name, src } }} size={size} liveAs={null} onlineDot={false} /></span>;
}

