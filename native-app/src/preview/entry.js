// Starts the same app inside a page whose address isn't the app's (a file, a shared preview). The router begins at Home and
// its moves stay out of the page's address, which such a page may not change.
import '@expo/metro-runtime';
import { ExpoRoot } from 'expo-router';
import { ctx } from 'expo-router/_ctx';
import { renderRootComponent } from 'expo-router/build/renderRootComponent';
import { createElement } from 'react';

for (const move of ['pushState', 'replaceState']) {
  const real = window.history[move].bind(window.history);
  window.history[move] = (state, title) => { try { real(state, title); } catch { /* the page is not allowed to keep a history */ } };
}
renderRootComponent(() => createElement(ExpoRoot, { context: ctx, location: '/' }));
