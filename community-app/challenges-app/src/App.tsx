import React, { useEffect, useState } from 'react';
import { SessionProvider, useSession } from './session';
import { Avatar, Modal, ToastHost } from './components/ui';
import { Hub } from './pages/Hub';
import { ChallengePage } from './pages/Challenge';
import { MePage } from './pages/Me';
import { OrganizerPage } from './pages/Organizer';
import logoH from './assets/ifc-logo-horizontal.webp';
import type { Kind } from './api/types';

// Views are plain #names: #film (home), #script, #actor, #craft, #c-<slug>, #me, #organizer.
export type Route = { view: 'hub'; kind: Kind } | { view: 'challenge'; slug: string } | { view: 'me' } | { view: 'organizer' };
export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#/, '');
  if (h === 'script' || h === 'actor' || h === 'craft' || h === 'film') return { view: 'hub', kind: h };
  if (h.startsWith('c-')) return { view: 'challenge', slug: h.slice(2) };
  if (h === 'me') return { view: 'me' };
  if (h === 'organizer') return { view: 'organizer' };
  return { view: 'hub', kind: 'film' };
}
export const go = (name: string) => { location.hash = name; window.scrollTo({ top: 0 }); };

function useRoute() {
  const [r, setR] = useState(() => parseRoute(location.hash));
  useEffect(() => { const f = () => setR(parseRoute(location.hash)); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return r;
}

function Header({ route }: { route: Route }) {
  const s = useSession();
  const [open, setOpen] = useState(false);
  const current = route.view === 'hub' ? route.kind : null;
  const tab = (k: Kind, label: string) => <a href={'#' + k} className={'nav-link' + (current === k ? ' on' : '')} aria-current={current === k ? 'page' : undefined}>{label}</a>;
  return (
    <header className="top">
      <div className="wrap top-in">
        <a className="wordmark" href="#film" aria-label="IFC Challenges home"><img className="ifc-logo-h" src={logoH} alt="Indie Film Collective" /><span className="wm-word">Challenges</span></a>
        <nav className="nav" aria-label="Challenges">
          {tab('film', 'Film')}{tab('script', 'Script')}{tab('actor', 'Actor')}{tab('craft', 'Craft')}
          <a className="nav-link ext" href="https://festivals.theindiefilmcollective.org" target="_blank" rel="noopener">Festivals ↗</a>
        </nav>
        <div className="who">
          {s.me ? (
            <div className="menu-wrap">
              <button className="me-btn" onClick={() => setOpen(o => !o)} aria-expanded={open}><Avatar name={s.me.display_name} url={s.me.avatar_url} size={32} /><span className="me-name">{s.me.display_name}</span></button>
              {open && (
                <div className="menu" onClick={() => setOpen(false)}>
                  <a href="#me">My challenges, teams and invites</a>
                  {s.isOrganizer && <a href="#organizer">Organizer</a>}
                  <a href="https://community.theindiefilmcollective.org" target="_blank" rel="noopener">Edit my community profile ↗</a>
                  <button onClick={s.signOut}>Sign out</button>
                </div>
              )}
            </div>
          ) : <button className="btn btn-gold btn-sm" onClick={s.signIn}>Sign in</button>}
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <p className="foot-motto">Lights<span>.</span> Camera<span>.</span> Community<span>.</span></p>
        <nav className="foot-cols" aria-label="Footer">
          <div><b>Challenges</b><a href="#film">Film Challenges</a><a href="#script">Script Challenges</a><a href="#actor">Actor Challenges</a><a href="#craft">Craft Challenges</a></div>
          <div><b>Watch</b><a href="https://festivals.theindiefilmcollective.org" target="_blank" rel="noopener">Festivals ↗</a><a href="https://festivals.theindiefilmcollective.org" target="_blank" rel="noopener">Rough cuts ↗</a></div>
          <div><b>Community</b><a href="https://community.theindiefilmcollective.org" target="_blank" rel="noopener">Community site ↗</a><a href="https://www.theindiefilmcollective.org" target="_blank" rel="noopener">theindiefilmcollective.org ↗</a></div>
        </nav>
        <p className="foot-legal">© 2026 Indie Film Collective · 501(c)(3) recognition pending · challenges.theindiefilmcollective.org</p>
      </div>
    </footer>
  );
}

function Shell({ preview }: { preview?: any }) {
  const route = useRoute();
  return (
    <>
      {preview && <preview.Bar route={route} />}
      <Header route={route} />
      <main id="main">
        {route.view === 'hub' && <Hub kind={route.kind} />}
        {route.view === 'challenge' && <ChallengePage slug={route.slug} />}
        {route.view === 'me' && <MePage />}
        {route.view === 'organizer' && <OrganizerPage />}
      </main>
      <Footer />
    </>
  );
}

export function App({ mode, preview }: { mode: 'real' | 'preview'; preview?: any }) {
  const [asking, setAsking] = useState(false);
  return (
    <ToastHost>
      <SessionProvider mode={mode} previewApi={preview?.api} onAskSignIn={() => setAsking(true)}>
        <Shell preview={preview} />
        {asking && preview && <Modal title="Sign in with your IFC account" onClose={() => setAsking(false)}><preview.SignIn done={() => setAsking(false)} /></Modal>}
      </SessionProvider>
    </ToastHost>
  );
}
