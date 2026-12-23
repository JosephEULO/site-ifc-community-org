// The one AI the member support team's guides may use (GUIDE-001): Cloudflare Workers AI, because it is free each day and
// Cloudflare doesn't train on what it is sent. Never the other free AIs in aiFailover.js: some of them learn from what they
// are sent, and a member's question is theirs. Keys are read by credentialsFor and never leave the call.
import { credentialsFor, DEFAULT_MODELS } from './modules/aiFailover.js';
import { generate } from './modules/guides.js';

/** Whether Cloudflare's AI has what it needs on this Worker. */
export const cloudflareAiReady = (env) => credentialsFor(env, 'workers_ai') !== null;

/** Nobody waits longer than this for the AI: the saved answer goes out instead. */
export const AI_WAIT_MS = 8000;
/** Asks Cloudflare's AI and returns its words, or null when it isn't connected, doesn't answer in time or stops early. */
export async function askCloudflareAi(env, { system, question, maxTokens = 400, waitMs = AI_WAIT_MS }) {
  const creds = credentialsFor(env, 'workers_ai');
  if (!creds) return null;
  let timer;
  const late = new Promise((done) => { timer = setTimeout(() => done(null), waitMs); });
  try {
    const r = await Promise.race([late, generate('workers_ai', DEFAULT_MODELS.workers_ai, creds.apiKey, { system, messages: [{ role: 'user', content: question }], maxTokens }, creds)]);
    return r?.stop === 'end' && r.text ? r.text : null;
  } catch { return null; } finally { clearTimeout(timer); }
}
