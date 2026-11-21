import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initRealSession } from './lib/session';
import './styles.css';

const root = createRoot(document.getElementById('root')!);
async function start() {
  if (import.meta.env.MODE === 'preview') {
    root.render(<div className="booting">Loading the sample preview…</div>);
    const m = await import('./preview/boot');
    await m.bootPreview();
    const ui = await import('./preview/PreviewBar');
    root.render(<App mode="preview" preview={{ api: m.preview, Bar: ui.Bar, SignIn: ui.SignIn }} />);
  } else {
    initRealSession();
    root.render(<App mode="real" />);
  }
}
start();
