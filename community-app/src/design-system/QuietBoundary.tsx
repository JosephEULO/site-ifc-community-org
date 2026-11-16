/**
 * A small crash guard (code check H2, Nov 16). A throw inside one shell widget (top bar, Live now bar, bell, chat dock,
 * presence) or one list item (a post, a member card) used to replace the whole app with the error card, menus
 * included. Now only that piece disappears (or shows its small fallback); the error still goes to the site's error
 * report, and the rest of the page keeps working.
 */
import { Component, type ReactNode } from 'react';
import { sendErrorReport } from '@/core/operations/errorReporter';

export class QuietBoundary extends Component<{ children: ReactNode; fallback?: ReactNode; name?: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) {
    console.error(`${this.props.name ?? 'Widget'} error:`, error);
    try { sendErrorReport(error); } catch { /* reporting must never throw */ }
  }
  render() { return this.state.failed ? (this.props.fallback ?? null) : this.props.children; }
}
