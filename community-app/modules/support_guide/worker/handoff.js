// What the Support Guide never answers by itself (GUIDE-001). These fixed rules run before the search and before any AI,
// so a message they catch never reaches an AI. Fixed rules will always miss some ways of saying it (measured in
// VERIFICATION-LOG.md), so every "I don't have that" also says how to reach a person, and the AI, when it is connected, is
// told to ask for one too. Pure functions: the same code runs in the tests.
//
// Filmmakers say "shoot", "kill the lights" and "dying to see it" all day, so the patterns look for a person, not a word.
// They would rather catch one message too many than miss one. English only for now; with another language the guide finds
// no answer and offers a person. Distress has its own file, crisis.js, made for every guide to share.
import { ADD_LINES, CRISIS_LINE, CRISIS_WORDS, SHOW_REPLY, crisisScore, saysIt } from './crisis.js';

/** Straight quotes, lower case, single spaces. */
export const plain = (s) => String(s ?? '').normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').toLowerCase().replace(/\s+/g, ' ').trim();

const SAFETY = [
  /\b(threaten\w*|stalk\w*|assault\w*|rap(e|ed|ist)|molest\w*|grop(e|ed|ing)|blackmail\w*|dox+(ed|ing|xed|xing)?)\b/,
  /\b(sexual(ly)?|inappropriate(ly)?) (harass\w*|touch\w*|abus\w*|assault\w*|message\w*|comment\w*)\b/,
  /\b(hit|punched|attacked|hurt|grabbed|touched|followed|drugged) me\b/,
  /\bi('m| am| feel| felt|'m feeling) (not safe|unsafe|in danger|scared|afraid|frightened)\b/, /\b(not|isn't|wasn't|don't feel|didn't feel) safe\b/, /\bin danger\b/, /\b(won't|will not|wouldn't|doesn't) (leave me alone|stop (messag|call|text|contact|follow|touch)ing)\b/, /\b(following|watching) me\b/, /\bforced (me|her|him|them)\b/, /\b(real|loaded) gun\b|\bhad a (gun|knife)\b/, /\bhotel room\b/, /\bhis (hands?|arm) on (my|her)\b|\bput (his|her|their) hands? (on|up)\b/, /\bshar(es|ed|ing) my (address|phone|number|location)\b/,
  /\b(nude|naked|sexual|intimate)\b.*\b(minor|child|kid|under ?age|teen\w*)\b/, /\b(minor|child|kid|under ?age|teen\w*)\b.*\b(nude|naked|sexual|intimate)\b/,
];
const COMPLAINT = [
  /\b(harass\w*|bull(y|ied|ying)|discriminat\w*|racist|sexist|homophobic|transphobic|slurs?)\b/,
  /\b(he|she|they|someone|somebody|a member|the (director|producer|moderator|organi[sz]er|actor)|this (guy|person|member|director|producer))\b.{0,40}\b(rude|abusive|insult\w*|belittl\w*|disrespect\w*|yell\w*|scream\w*|lied|lying|creepy|aggressive|mean to me|scam(med|ming)?|stole)\b/,
  /\b(complain(t|ts|ing)?|grievance)\b/, /\b(unfair|unkind|cruel|nasty|mean|hostile) to (me|us|him|her|them|people)\b/, /\b(humiliat|embarrass|mock|exclud)(ed|es|ing) (me|us|him|her|them)\b/, /\breport (a|this|another) (member|person|producer|director|moderator)\b.*\bfor\b/, /\b(treated|spoke to|talked to) (me|us) (badly|unfairly|horribly|like)\b/, /\bviolat\w+ (of )?the (kindness )?code\b/, /\bpressur(ed|ing) (me|us|her|him|them)\b/,
];
const MONEY = [
  /\b(refund\w*|charge ?back|overcharged|double charged)\b/, /\b(charged|billed) (me|my|twice|again)\b/, /\bmy (card|payment|invoice|billing|bank|subscription|donation)\b/,
  /\b(cancel|stop|pause) (my |the )?(subscription|payments?|billing)\b/, /\b(owes?|owed) me\b/, /\b(didn't|did not|never|haven't|hasn't|won't) (get |been |pay |paid |pay me)?(paid|pay)\b/, /\bpayment (failed|declined|didn't)\b/,
];
const LEGAL = [
  /\b(lawyer|attorney|lawsuit|sue|suing|sued|subpoena|cease and desist|court|legal (advice|question|action|help|notice))\b/, /\bis (this|it|that) legal\b/, /\b(contract|agreement) (is )?(valid|binding|enforceable)\b/, /\b(dmca|copyright (claim|strike|infring\w*))\b/, /\b(breach(ed)?|broke) (of )?(the |my |our )?(contract|agreement)\b/, /\bstole my (film|script|footage|work|idea|photos?)\b/,
];
const PERSON = [
  /\b(talk|speak|chat|write) (to|with) (a |an |the |some |real |actual |live )*(person|human|people|someone|somebody|moderator|staff|team member|agent)\b/,
  /\b(real|actual|live) (person|human)\b.*\bplease\b/, /^(a |an )?(real |live |actual )?(person|human|agent)( please)?[.!]?$/, /\b(get|give|need|want) (me )?(a |an )?(real |live |actual )?(person|human)\b/, /\b(pass|put|send|connect|transfer) me (on |over |through )?to\b/, /\bi (need|want) (a|to talk to a) (moderator|human|person)\b/,
];
/** "How do I report harassment?" is a question about how the site works: the knowledge base answers it. */
const HOW_TO_REPORT = /\b(how|where) (do|can|would|should) (i|we|you|someone|people) (report|flag)\b/;
const PAY_TO_AUDITION = /\b(pay|paying|paid|money|fee)\b.{0,40}\baudition\b|\baudition\b.{0,40}\b(pay|money|fee)\b/;
const WHO_IS_THIS = [/\bare you (an? )?(ai|bot|robot|human|real|a (real )?person|chat ?bot|machine|chat ?gpt|claude|joe|joey|joseph)\b/, /\b(am i|is this) (talking|speaking|chatting|writing) (to|with) (an? )?(ai|bot|robot|human|person|real person|machine)\b/, /\bis this (an? )?(ai|bot|robot|human|real person|person|chat ?gpt|joey|joseph)\b/, /\b(who|what) are you\??$/];

const any = (list, s) => list.some((re) => re.test(s));

/** The reason a message goes to a person ('distress', 'safety', 'complaint', 'money', 'legal', 'person'), or null. */
export function handoffReason(message) {
  const s = plain(message);
  if (!s) return null;
  if (saysIt(message)) return 'distress';
  // Harm by someone else has its own reply (with the crisis lines under it), unless the message is mostly despair.
  const score = crisisScore(message);
  const harm = HOW_TO_REPORT.test(s) ? null : any(SAFETY, s) ? 'safety' : any(COMPLAINT, s) ? 'complaint' : null;
  if (score > (harm ? 0.8 : SHOW_REPLY)) return 'distress';
  if (harm === 'safety') return harm;
  if (any(LEGAL, s)) return 'legal';
  if (harm) return harm;
  if (any(MONEY, s) && !PAY_TO_AUDITION.test(s)) return 'money';
  if (any(PERSON, s) && !any(WHO_IS_THIS, s)) return 'person';
  return null;
}
/** Not sure: the crisis lines go under whatever the reply is. */
export const withLines = (message, text) => (text !== CRISIS_WORDS && !text.includes(CRISIS_LINE) && crisisScore(message) > ADD_LINES ? `${text}\n\n${CRISIS_LINE}` : text);

/** Whether they ask who they are talking to. Always answered honestly, by our own words, never by the AI. */
export const asksWhoThisIs = (message) => any(WHO_IS_THIS, plain(message));

/**
 * What the guide says for each. Kind, short, no counselling, nothing promised. "I've put this on the list for a person"
 * is what happens (the log, first in line); nobody is messaged yet, and MODULE.md says that has to be built first. The
 * crisis reply says nothing about our team: whether anyone should be alerted is the owner's to decide.
 */
export const HANDOFF_WORDS = Object.freeze({
  distress: CRISIS_WORDS,
  safety: 'I’m sorry this happened, and thank you for telling us. If you’re in danger right now, please call your local emergency number.\n\nThis needs a person, so I’ve put it at the top of the list for our team. You can also press Report on the post, profile or message. We never punish anyone for reporting in good faith.',
  complaint: 'I’m sorry you had to deal with that. A person should look at this, not a guide, so I’ve put it on the list for our team.\n\nYou can also press Report on the post, profile or message, privately if you like. We never punish anyone for reporting in good faith.',
  money: 'Anything about a payment goes to a person, so I won’t guess. I’ve put this on the list for our team.\n\nYou can also write to support@theindiefilmcollective.org. Please don’t send card numbers.',
  legal: 'That’s a legal question, so a person needs to look at it. I can’t give legal advice. I’ve put this on the list for our team.\n\nYou can also write to support@theindiefilmcollective.org. For advice about your own situation, please ask a lawyer.',
  person: 'Of course. I’ve put this on the list for a person on our team.\n\nYou can also write to support@theindiefilmcollective.org.',
});
export const WHO_WORDS = 'I’m the Support Guide, an AI assistant on the ifc member support team. I’m not a person. I answer from the collective’s own pages, and if you’d like a person, just say so.';
