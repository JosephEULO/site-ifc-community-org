import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { countdown, initials } from '../lib/format';
import IFC_LAUREL from '../lib/ifc-laurel.js';
import logoFull from '../assets/ifc-logo-full-color.webp';

// Avatars are squares with rounded corners, everywhere (Joey, Nov 18).
export function Avatar({ name, url, size = 36 }: { name: string; url?: string | null; size?: number }) {
  return url
    ? <img className="avatar" src={url} alt="" width={size} height={size} style={{ width: size, height: size }} />
    : <span className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials(name)}</span>;
}

export function Countdown({ to, now, label }: { to: number; now: number; label: string }) {
  return (
    <div className="countdown" role="timer" aria-label={label}>
      <span className="cd-label">{label}</span>
      <span className="tc">{countdown(to - now)}</span>
    </div>
  );
}

export function Pill({ tone = 'muted', children }: { tone?: 'gold' | 'live' | 'muted' | 'warn' | 'ok'; children: React.ReactNode }) {
  return <span className={'pill pill-' + tone}>{children}</span>;
}

export function Section({ id, eyebrow, title, sub, children, aside }: { id?: string; eyebrow?: string; title: string; sub?: React.ReactNode; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="sec" id={id}>
      <div className="sec-head">
        <div>
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          <h2>{title}</h2>
          {sub && <p className="sec-sub">{sub}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) { return <p className="empty">{children}</p>; }

// The laurel art comes from ifc-laurel.js unchanged, with Joey's logo (never redrawn).
export function Laurel({ lines, kicker, fest, year, metal, crest }: { lines: string[]; kicker?: string; fest: string; year: string; metal: 'gold' | 'silver' | 'bronze'; crest?: boolean }) {
  const svg = useMemo(() => (IFC_LAUREL as any)({ fest, year, mode: 'gold', logo: 'full', design: 'classic', lines, kicker, metal, style: crest ? 'crest' : undefined }, { fullColor: logoFull, fullBlack: logoFull }), [lines.join('|'), kicker, fest, year, metal, crest]);
  return <div className="laurel" dangerouslySetInnerHTML={{ __html: svg }} />;
}

// ---- toasts ----
const ToastCtx = createContext<(msg: string, tone?: 'ok' | 'err') => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string; tone: string }[]>([]);
  const push = (msg: string, tone: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setItems(x => [...x, { id, msg, tone }]);
    setTimeout(() => setItems(x => x.filter(i => i.id !== id)), 4200);
  };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{items.map(i => <div key={i.id} className={'toast toast-' + i.tone}>{i.msg}</div>)}</div>
    </ToastCtx.Provider>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close">×</button></div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="field"><span className="field-label">{label}</span>{children}{hint && <span className="field-hint">{hint}</span>}</label>;
}
