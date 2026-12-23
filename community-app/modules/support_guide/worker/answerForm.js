// What a knowledge base answer must hold before it is saved (GUIDE-001). Pure, no imports.
const STATUSES = ['draft', 'approved', 'retired'];
const chars = (s) => [...s].length;

/** An answer as the form sends it, cleaned, with everything wrong with it in plain words. */
export function cleanAnswer(d) {
  const text = (k) => (typeof d?.[k] === 'string' ? d[k].trim() : '');
  const x = { topic: text('topic') || 'Other', question: text('question').replace(/\s+/g, ' '), answer: text('answer'), sourceLabel: text('sourceLabel'), sourceUrl: text('sourceUrl'), isFix: d?.isFix === true, status: text('status') || 'draft',
    otherWords: (Array.isArray(d?.otherWords) ? d.otherWords : []).filter((w) => typeof w === 'string' && w.trim()).map((w) => w.trim().slice(0, 120)).slice(0, 30) };
  const problems = [];
  if (chars(x.question) < 3 || chars(x.question) > 200) problems.push('Give the question 3 to 200 characters.');
  if (chars(x.answer) < 3 || chars(x.answer) > 1200) problems.push('Give the answer 3 to 1,200 characters.');
  if (chars(x.topic) > 60) problems.push('Keep the topic to 60 characters.');
  if (!STATUSES.includes(x.status)) problems.push('Pick draft, approved or retired.');
  if (!/^https:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i.test(x.sourceUrl) || chars(x.sourceUrl) > 300) problems.push('Add the page it comes from, starting with https://');
  if (!x.sourceLabel || chars(x.sourceLabel) > 120) problems.push('Name the page it comes from.');
  return { x, problems };
}
