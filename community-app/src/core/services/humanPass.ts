/**
 * Posts and comments while Turnstile is on: before writing, a member without a fresh pass sends the check's token to the
 * verify-human function (on the Cloudflare functions Worker), which asks Cloudflare and gives a 30-minute pass. The
 * database refuses the post without one (20261117310000_turnstile_human_pass.sql), so this only saves a failed try.
 */
import { BACKEND } from '../api/backend';
import { supabase } from '../api/supabaseClient';
import { currentServiceConfig } from './config';
import { HUMAN_CHECK_FIRST, humanPassValid, setHumanPass, takeHumanToken, type HumanAction } from './turnstile';

export interface HumanCheckStatus { required: boolean; validUntil: string | null }

export async function humanCheckStatus(): Promise<HumanCheckStatus> {
  if (BACKEND !== 'supabase' || !currentServiceConfig().turnstile.on) return { required: false, validUntil: null };
  const { data } = await supabase().rpc('human_check_status');
  const d = (data ?? {}) as { required?: unknown; validUntil?: unknown };
  const validUntil = typeof d.validUntil === 'string' ? d.validUntil : null;
  setHumanPass(validUntil);
  return { required: d.required === true, validUntil };
}

/** Null when the member may write now; otherwise what to tell them. */
export async function ensureHumanPass(action: Extract<HumanAction, 'post' | 'comment'>): Promise<string | null> {
  if (BACKEND !== 'supabase' || !currentServiceConfig().turnstile.on || humanPassValid()) return null;
  const token = takeHumanToken(action);
  if (!token) {
    const status = await humanCheckStatus();
    return !status.required || humanPassValid() ? null : HUMAN_CHECK_FIRST;
  }
  const { data, error } = await supabase().functions.invoke('verify-human', { body: { token, action } });
  if (error) {
    let message = 'The check didn’t go through. Try it again.';
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') message = ((await ctx.json()) as { error?: string }).error ?? message;
    } catch { /* keep the plain message */ }
    return message;
  }
  setHumanPass((data as { validUntil?: string } | null)?.validUntil ?? null);
  return null;
}
