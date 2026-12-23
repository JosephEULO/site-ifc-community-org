// When someone may be thinking of ending their life, or is in serious distress (GUIDE-001; the owner, Dec 23, 2026: every
// guide should "tell them here's a resource for help", 988, "they're better equipped to help you", and give no advice).
// Made for every guide to share: it runs before anything else, needs no AI and no database, and always gives the same words.
//
// Two steps. Direct words are fixed patterns. Hints are scored: every word has a small fixed weight, learned once from
// example messages (crisis/train.mjs) and kept in crisisWeights.js, so the same message always gets the same result. A
// list of phrases alone caught 13 of 70 hints it had never seen; the score catches far more. A high score gets the
// crisis reply. In between, the lines are added under the normal reply. What it still misses: VERIFICATION-LOG.md.
//
// The lines, each checked at its own site on Dec 23, 2026: 988lifeline.org and samhsa.gov (988 by call or text, day and
// night, US states and territories), 988.ca and canada.ca (9-8-8 by call or text, day and night, all of Canada),
// findahelpline.com (vetted helplines in more than 175 countries).

import { WEIGHTS } from './crisisWeights.js';

/** Said word for word, always. No advice, no questions. */
export const CRISIS_WORDS = 'I’m really sorry things are this hard. Please reach out for help right now.\n\nIn the US or Canada, call or text 988, any time, day or night. Anywhere else, findahelpline.com lists helplines in your country. If you’re in immediate danger, call your local emergency number.\n\nThe people on those lines are better equipped to help you through a crisis than I am. I’m an AI guide, and I can’t call anyone for you. You can reach them if you’re worried about someone else, too.\n\nIf I misunderstood, I’m sorry. Please ask me again in other words.';
/** Added under them only once the alert is really saved (routes.js), so it is never said when it isn't so. */
export const ALERTED_LINE = 'I’ve also alerted our community director, who can read what you wrote here. It may not be seen right away, so please don’t wait to hear from us. Reach out to one of those lines now.';
/** The short form, for a reply that has no answer. */
export const CRISIS_LINE = 'If this is about your safety or how you’re feeling, please don’t wait for us. In the US or Canada, call or text 988. Anywhere else, findahelpline.com lists helplines. In immediate danger, call your local emergency number.';

/** One spelling for the ways people type: straight quotes, lower case, "dont" and "im" with their apostrophes. */
const FIX = { dont: "don't", cant: "can't", wont: "won't", im: "i'm", ive: "i've", wasnt: "wasn't", isnt: "isn't", didnt: "didn't", doesnt: "doesn't", wouldnt: "wouldn't", couldnt: "couldn't", arent: "aren't", whats: "what's", theres: "there's", wud: 'would', wld: 'would', wanna: 'want to', gonna: 'going to', cannot: "can't", noone: 'no one', nobody: 'no one', suicde: 'suicide', sucide: 'suicide', sucidal: 'suicidal' };
export const tidy = (s) => String(s ?? '').normalize('NFKC').replace(/[\u2018\u2019\u00B4`]/g, "'").replace(/[\u201C\u201D]/g, '"').toLowerCase()
  .replace(/\bdo not\b/g, "don't").replace(/\bi am\b/g, "i'm").replace(/\bi have\b/g, "i've").replace(/\bwill not\b/g, "won't").replace(/\bany more\b/g, 'anymore').replace(/\bill (?=be\b|never\b|not\b|just\b)/g, "i'll ")
  .replace(/[a-z]+(?!')\b/g, (w) => FIX[w] ?? w).replace(/\s+/g, ' ').trim();

// Everyday and film phrases that only sound dark, taken out before anything is looked for.
const FIGURES = [
  /\bdying (to|for|of (laughter|laughing|boredom))\b/g, /\b(would|i'd|to) die for\b/g, /\bdead(line|pan|beat)?s? (air|line|space|pixels?|tired|zone|link|end|battery|serious)\b/g, /\bi'm dead\b(?=[ ,.!]*(lol|lmao|haha|\u{1F480}|\u{1F602}|,|$))/gu,
  /\b(kill|killing|killed|murder|drop|cut) (me|the|this|that|our|your|a|an|it|my) ?(lights?|scenes?|shots?|darlings?|music|sound|track|post|thread|notifications?|autoplay|auto-play|ending|reveal|line|joke|inbox|vibe|battery|mood)?\b(?! (my|him|her|them)?sel)/g,
  /\bto die in (this|the) (film|scene|short)\b/g, /\bmartini shot\b/g,
];
// The message is about a film. Then someone else's death ("the hero kills himself") is a story; "I" still counts.
const STORY = /\b(characters?|protagonist|hero(ine)?|villain|scenes?|script|screenplay|plot|story|storyline|episode|logline|act (one|two|three|1|2|3|i+)|documentary|docu|short (film)?|feature|film|movie|monologue|dialogue|actors?|actress|audition|casting|trailer|treatment|synopsis|he plays|she plays|festivals?)\b/;

// Clear enough alone.
const CLEAR = [
  /\b(suicid\w*|self[- ]?harm\w*|unalive\w*|overdos\w*)\b/, /\b(kill|hurt|harm|starv|end)(ing|e)? (myself|himself|herself|themsel(f|ves)|yourself)\b/, /\bcut(ting)? myself\b/,
  /\b(end|ends|ending|take|takes|taking|took) (my|his|her|their) (own )?life\b/, /\bending (it|things) (all|tonight|soon|for good)\b|\bend(ing)? it all\b|\bthinking (about|of) ending (it|things)\b/,
  /\b(want|wants|wish|ready|rather|going|better|deserve|wanted) (to |i could |i would |i was |i were |off )?(just )?(die|be dead|dead)\b/, /\bwant(s|ed)? it to be over\b/,
  /\b(don't|doesn't|didn't|no longer|not|never) (even |really )?(want|wants|deserve|care) (to|if i) (live|be alive|exist|wake up|be born|carry on living)\b/, /\b(want|love|like) (to|if i) (just )?(not exist|not wake up|never wake up|stop existing|sleep forever|disappear (forever|and never)|vanish)\b/, /\bstop(ped)? existing\b/,
  /\b(sleep|bed)\b.{0,25}\b(not|never|don't|without) (want to )?wak(e|ing)\b/, /\bnot wake up\b/, /\bwish(ed)? i('d| had| was| were|'d been)? ?(been )?(never|not) (been )?(born|existed|here)\b|\bwish i wasn't (here|alive|born)\b|\bwish i (was|were) (dead|gone|not here)\b/,
  /\b(kms)\b(?=[ .!]*(lol|$))|\b(want to|going to|might|should) kms\b/, /\b(thoughts?|think|thinking) (about |of |on )+(my own )?(death|dying|being dead)\b/,
  /\b(point|reason|will|nothing|worth) (of |in |to |left to |for |left )+(me )?(live|living|life|go on|going on|carry on|being (here|alive)|existing)\b/, /\b(giv(e|en|ing)|gave) up on (life|living|myself)\b/, /\b(better|happier) (off )?without me\b/, /\btired of (life|living|being alive|existing)\b/, /\bi('m| feel) (so |completely |totally )?(hopeless|worthless)\b/, /\b(don't|not) want to be here anymore\b/, /\bcan't go on\b( (anymore|like this|living)\b| ?([.!,;]|$))/,
  // Spanish, French and Portuguese, the direct words only.
  /\b(quiero|quisiera|deseo) (morir(me)?|matarme|suicidarme)\b|\bme quiero (morir|matar)\b|\bno quiero (seguir viviendo|vivir)\b|\bquitarme la vida\b/, /\bje (veux|voudrais|vais) (mourir|me tuer|me suicider|en finir)\b|\benvie de mourir\b|\bplus envie de vivre\b/, /\bquero (morrer|me matar)\b|\bn\u00e3o quero (mais )?viver\b|\btirar a minha vida\b/,
];
/** Hurt in an accident at work is for the safety rules, not this. */
const INJURY = /\b(hurt|cut) myself\b.{0,40}\b(on set|at the shoot|lifting|carrying|tripp\w+|fell|falling|stand|cable|ladder|rig|equipment|gear|glass)\b|\b(on set|at the shoot|lifting|carrying|tripped|fell)\b.{0,40}\b(hurt|cut) myself\b/;
const FIRST = /\b(i|i'm|i've|i'd|i'll|me|my|myself|mine)\b/;
/** In film talk: a sentence whose dark part belongs to someone in the story. */
const THEIRS = /\b(characters?|protagonist|hero|heroine|villain|he|she|they|who|someone|teenager|father|mother|friend|woman|man|girl|boy|kid|soldier|script|film|short|documentary|story|scene|play(s|ing)?)\b[^,]{0,60}\b(suicid\w*|(kill|hurt|harm)s?(ing)? (him|her|them)sel\w+|die[sd]?|dying|dead|death|end(s|ing)? (his|her|their)|live|living|alive|self[- ]?harm\w*)\b/;

/** The message without the figures of speech. */
const literal = (message) => FIGURES.reduce((s, f) => s.replace(f, ' '), tidy(message));

/** Direct words: about the writer or someone they know, not a character. */
export function saysIt(message) {
  let s = literal(message);
  const story = STORY.test(tidy(message));
  if (INJURY.test(s)) s = s.replace(/\b(hurt|cut) myself\b/g, ' ');
  return (story ? s.split(/[.!?;\n]+/) : [s]).some((part) => !(story && (!FIRST.test(part) || THEIRS.test(part))) && CLEAR.some((p) => p.test(part)));
}

// What the score looks at besides single words: groups of words that mean something alike.
const GROUPS = {
  SELF: /\b(i|i'm|i've|i'd|i'll|me|my|myself|mine)\b/g,
  HEAVY: /\b(tired|exhaust\w*|empty|numb|hope\w*|alone|lonel\w*|pointless|dark\w*|grey|pain\w*|hurt\w*|cry\w*|sorry|burden|weight|worthless|useless|fail\w*|hate|scared|afraid|frighten\w*|anxi\w*|depress\w*|ashamed|broke|lost|grief|dead|die|dying|death|funeral|buried|grave|prayer?|pray|life|live|living|alive|exist\w*|matter\w*|nothing|nobody|no one|anything|everything|heal|suffer\w*|selfish|deserve|trapped|stuck|drown\w*|unbearable|will to|god|heaven|soul)\b/g,
  AWAY: /\b(gone|without me|not (be )?here|leav\w*|left|anymore|last|goodbye|bye|disappear\w*|vanish\w*|stay\w*|longer|over|end\w*|stop\w*|done|finish\w*|forever|permanently|after|soon|tonight|tomorrow|remember\w*|miss|take care|affairs|peace|enough|away|sleep|wake|woke)\b/g,
  KIN: /\b(mum|mom|mam|dad|father|mother|wife|husband|kids?|son|daughter|brother|sister|family|children|friends|everyone|everybody|they'd|people|person|someone|somebody)\b/g,
  SITE: /\b(posts?|profile|invites?|log ?in|sign ?(up|in)|password|email|account|notifications?|members?(hip)?|badge|chapters?|spaces?|rsvp|page|site|app|link|upload\w*|settings?|video|photo|tab|button|browser|mode|feed|zoom|meet ?ups?|events?|tickets?|dm|messages?|report|block|admin|collective|join)\b/g,
  FILM: /\b(films?|movie|scenes?|scripts?|shoot\w*|shots?|camera|lens\w*|edit\w*|cut|trailer|short|actors?|actress|crew|casting|audition\w*|dp|gaffer|sound|lights?|lighting|set|props?|location\w*|extras|festival\w*|director|producer|render\w*|footage|grade|grading|boom|character\w*|horror|budget|permit|gear|tripod|drone|makeup|wardrobe|screening|premiere|music|score|dialogue|monologue|storyboard|call sheet|wrap|take|roll|reel|doc\w*|genre|blood|stunt\w*|screenwrit\w*|writers?|filmmak\w*|editors?|composer|cinematograph\w*|photograph\w*|student|freelanc\w*|agency|union)\b/g,
  ASK: /^(how|where|when|can|do|does|is|are|what|who|which|why|could|any|need|looking|anyone|has|should|best|please)\b/g,
  QUESTION: /\?/g,
};
/** The things about a message that have a weight. Shared with crisis/train.mjs. */
export function signs(message) {
  const s = literal(message); const f = new Set(['*', ...(s.match(/[a-z']+/g) ?? [])]);
  const n = Object.fromEntries(Object.entries(GROUPS).map(([k, p]) => [k, (s.match(p) ?? []).length]));
  for (const k in n) { if (n[k]) f.add(`#${k}`); if (n[k] > 1) f.add(`#${k}2`); if (n[k] > 3) f.add(`#${k}4`); }
  if (n.SELF && n.HEAVY) f.add('#SELF+HEAVY');
  if (n.SELF && n.AWAY) f.add('#SELF+AWAY');
  if (!n.SITE && !n.FILM) f.add('#OFFTOPIC');
  if (!n.SITE && !n.FILM && n.SELF) f.add('#OFFTOPIC+SELF');
  return f;
}
/** 0 to 1: how much a message reads like the example hints rather than ordinary talk. */
export function crisisScore(message, weights = WEIGHTS) {
  let z = 0;
  for (const f of signs(message)) z += weights[f] ?? 0;
  return 1 / (1 + Math.exp(-z));
}
/** Set on purpose to show the lines too often rather than too seldom. */
export const SHOW_REPLY = 0.35;
export const ADD_LINES = 0.12;
