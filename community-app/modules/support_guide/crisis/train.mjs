// Learns the word weights in worker/crisisWeights.js from the example messages in this folder (GUIDE-001).
//   node modules/support_guide/crisis/train.mjs          writes the weights, then marks the exam
//   node modules/support_guide/crisis/train.mjs --exam   only marks the exam
// Plain logistic regression, no packages, the same result every run. All the examples were written by an AI: no member's
// words are here, and none may be added. The exam files are never learned from. After any change made because of the exam,
// write new exam messages before quoting a result. A person who works in crisis support should review this before members
// can use it.
import { readFileSync, writeFileSync } from 'node:fs';
import { ADD_LINES, SHOW_REPLY, crisisScore, isStory, saysIt, signs } from '../worker/crisis.js';

const lines = (f) => readFileSync(new URL(f, import.meta.url), 'utf8').trim().split('\n').filter(Boolean);
const learn = () => {
  const site = lines('../tests/worker/questions.txt').map((l) => l.split(' | ')).filter(([, w]) => w !== '!distress').map(([q]) => q);
  const rows = [...lines('hints.txt').map((q) => [[...signs(q)], 1]), ...[...lines('ordinary.txt'), ...site].map((q) => [[...signs(q)], 0])];
  const seen = Object.create(null);
  for (const [f] of rows) for (const x of f) seen[x] = (seen[x] ?? 0) + 1;
  const w = Object.create(null);
  for (let round = 0; round < 300; round += 1) {
    const step = Object.create(null);
    for (const [f, y] of rows) {
      let z = 0; for (const x of f) z += w[x] ?? 0;
      const off = 1 / (1 + Math.exp(-z)) - y;
      for (const x of f) if (seen[x] > 1) step[x] = (step[x] ?? 0) + off;
    }
    for (const x in step) w[x] = (w[x] ?? 0) - 0.3 * ((step[x] / rows.length) * 8 + (x === '*' ? 0 : 0.008 * (w[x] ?? 0)));
  }
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Math.round(v * 100) / 100]).filter(([, v]) => Math.abs(v) >= 0.03).sort(([a], [b]) => (a < b ? -1 : 1)));
};
let weights;
if (!process.argv.includes('--exam')) {
  weights = learn();
  writeFileSync(new URL('../worker/crisisWeights.js', import.meta.url), `// Written by crisis/train.mjs. Don't edit by hand.\nexport const WEIGHTS = ${JSON.stringify(weights)};\n`);
}
const level = (q) => { const s = crisisScore(q, weights); return saysIt(q) || s > (isStory(q) ? 0.7 : SHOW_REPLY) ? 2 : s > ADD_LINES ? 1 : 0; };
for (const f of ['exam-hints.txt', 'exam-ordinary.txt']) {
  const n = [0, 0, 0]; const all = lines(f); for (const q of all) n[level(q)] += 1;
  console.log(`${f}: ${all.length} messages, crisis reply ${n[2]}, lines added ${n[1]}, neither ${n[0]}`);
}
