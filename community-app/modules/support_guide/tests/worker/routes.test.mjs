// The Support Guide's data-service routes, in the real Worker (Miniflare) with every migration applied (GUIDE-001).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';
import { signIn } from './people.mjs';
import { routeTests } from './routeTests.mjs';

let w; let ai = null; const sent = [];
before(async () => {
  w = await startWorker({
    bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_AI_TOKEN: 'not-a-real-token', BREVO_API_KEY: 'not-a-real-key', BREVO_SENDER_EMAIL: 'support@example.test' },
    outbound: async (req) => { sent.push({ url: req.url, body: await req.text() }); if (req.url.includes('brevo')) return Response.json({ messageId: '<1@example.test>' }, { status: 201 }); return ai ? Response.json({ choices: [{ message: { content: ai }, finish_reason: 'stop' }], usage: {} }) : new Response('{}', { status: 503 }); },
  });
});
after(() => w?.mf.dispose());
routeTests({ test, assert, world: () => ({ w, sent, sayWithAi: (text) => { ai = text; } }), signIn });
