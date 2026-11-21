// PREVIEW ONLY: the bar across the top of the sample preview.
import React, { useEffect, useState } from 'react';
import { preview, PEOPLE } from './boot';
import { Avatar } from '../components/ui';
import { fmtWhen } from '../lib/format';
import type { Route } from '../App';

function usePreview() { const [, set] = useState(0); useEffect(() => preview.onChange(() => set(x => x + 1)), []); return preview; }

export function Bar({ route }: { route: Route }) {
  const p = usePreview();
  const slug = route.view === 'challenge' ? route.slug : null;
  return (
    <div className="pv-bar" role="region" aria-label="Preview controls">
      <div className="wrap pv-in">
        <span className="pv-tag">Preview · sample data</span>
        <label className="pv-ctl"><span>Viewing as</span>
          <select id="pv-who" value={p.who || ''} onChange={e => p.signIn(e.target.value || null)}>
            <option value="">Signed out</option>
            {PEOPLE.map(x => <option key={x.key} value={x.key}>{x.display_name} · {x.about}</option>)}
          </select>
        </label>
        {slug && (
          <div className="pv-ctl pv-stages" role="group" aria-label="Jump this challenge to a stage">
            <span>Stage</span>
            {p.stages.map(s => <button key={s.key} className={'pv-chip' + ((p.stageOf[slug] || 'signup') === s.key ? ' on' : '')} onClick={() => p.jump(slug, s.key)}>{s.label}</button>)}
          </div>
        )}
        <span className="pv-clock">Clock: {fmtWhen(p.now)}</span>
        <button className="pv-chip" onClick={() => p.reset()}>Reset sample data</button>
      </div>
    </div>
  );
}

export function SignIn({ done }: { done: () => void }) {
  return (
    <div className="signin">
      <p>The real page sends you to the community sign-in, and your name and avatar come from your community profile. In this preview, pick a sample person.</p>
      <div className="signin-list">
        {PEOPLE.map(x => (
          <button key={x.key} className="signin-person" onClick={() => { preview.signIn(x.key); done(); }}>
            <Avatar name={x.display_name} size={40} /><span><b>{x.display_name}</b><small>{x.about}</small></span>
          </button>
        ))}
      </div>
    </div>
  );
}
