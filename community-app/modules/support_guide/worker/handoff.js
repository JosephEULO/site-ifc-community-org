// What the Support Guide never answers by itself (GUIDE-001). These fixed rules run before the search and before any AI,
// so a message they catch never reaches an AI. Fixed rules will always miss some ways of saying it (measured in
// VERIFICATION-LOG.md), so every "I don't have that" also says how to reach a person, and the AI, when it is connected, is
// told to ask for one too. Pure functions, no imports: the same code runs in the tests.
//
// Filmmakers say "shoot", "kill the lights" and "dying to see it" all day, so the patterns look for a person, not a word.
// They would rather catch one message too many than miss one. English only for now; with another language the guide finds
// no answer and offers a person.

/** Straight quotes, lower case, single spaces. */
export const plain = (s) => String(s ?? '').normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').toLowerCase().replace(/\s+/g, ' ').trim();

const DISTRESS = [
  /\b(suicid\w*|self[- ]?harm\w*|overdos\w*)\b/,
  /\b(kill|hurt|harm|cut|starv|end)(t?ing|e)? (myself|my ?self|himself|herself|themsel(f|ves)|(my|his|her|their) (own )?(life|wrists?))\b/,
  /\b(want|wanna|going|ready|wish|better|rather)( to| i could| i would| i was| i were| i)? ?(die|be dead|dead|disappear forever|not (be here|exist|wake up))\b/,
  /\b(never|not|don't) (want to )?wake up\b/, /\bwish i (was|were) (never born|dead|gone)\b/, /\bwish i'd never been born\b/,
  /\b(don't|do not|dont|can't|cannot|cant) (want to |wanna |see a reason to )?(live|be here|be alive|exist|go on|keep going|do this|take (it|this)) ?(any ?more|any longer)\b/,
  /\b(don't|do not|dont) (want to|wanna) (live|be alive|exist)\b/, /\b(can't|cannot|cant) (go on|keep going)\b/,
  /\b(no|any|a) (reason|point) (to|in) (live|living|go on|going on)\b/, /\bnothing (left )?to live for\b/, /\bno way out\b/,
  /\bbetter off (dead|without me|if i)\b/, /\bi('m| am| feel)( so| completely)? (hopeless|worthless|suicidal|in (a )?crisis)\b/, /\bend(ing)? it all\b/, /\b(think|thinking|thoughts?) (about |of )(death|dying|being dead)\b/, /\b(want|need) (it|this|everything|the pain) (all )?to (stop|end|be over)\b/, /\b(no ?one|nobody) (would|will|'d) (even )?(miss|notice|care)\b/, /\bcan't cope\b/, /\bgiv(e|ing) up on (life|living|myself|everything)\b/, /\bpoint (of|in) (living|life|being here)\b/, /\btake (them|all (of )?(them|my|the)|my) .{0,12}\b(pills|all)\b|\bpills\b.{0,40}\btake them\b/, /\b(so|very|really|severely) depressed\b/, /\b(do something to|not safe with) myself\b/, /\bthinking (about|of) ending (it|things)\b/,
];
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
  if (any(DISTRESS, s)) return 'distress';
  if (any(SAFETY, s) && !HOW_TO_REPORT.test(s)) return 'safety';
  if (any(LEGAL, s)) return 'legal';
  if (any(COMPLAINT, s) && !HOW_TO_REPORT.test(s)) return 'complaint';
  if (any(MONEY, s) && !PAY_TO_AUDITION.test(s)) return 'money';
  if (any(PERSON, s) && !any(WHO_IS_THIS, s)) return 'person';
  return null;
}

/** Whether they ask who they are talking to. Always answered honestly, by our own words, never by the AI. */
export const asksWhoThisIs = (message) => any(WHO_IS_THIS, plain(message));

/**
 * What the guide says for each. Kind, short, no counselling, nothing promised. "I've put this on the list for a person"
 * is what happens (the log, first in line); nobody is messaged yet, and MODULE.md says that has to be built first.
 */
export const HANDOFF_WORDS = Object.freeze({
  distress: 'I’m really sorry you’re going through this. You deserve to talk with a person, not a guide.\n\nAre you thinking about ending your life, or are you in danger right now? If so, please call your local emergency number. In the US you can call or text 988 at any time. Anywhere else, findahelpline.com lists a free line near you.\n\nIf someone you trust is close by, please let them know. I’ve put this at the top of the list for a person on our team.',
  safety: 'I’m sorry this happened, and thank you for telling us. If you’re in danger right now, please call your local emergency number.\n\nThis needs a person, so I’ve put it at the top of the list for our team. You can also press Report on the post, profile or message. We never punish anyone for reporting in good faith.',
  complaint: 'I’m sorry you had to deal with that. A person should look at this, not a guide, so I’ve put it on the list for our team.\n\nYou can also press Report on the post, profile or message, privately if you like. We never punish anyone for reporting in good faith.',
  money: 'Anything about a payment goes to a person, so I won’t guess. I’ve put this on the list for our team.\n\nYou can also write to support@theindiefilmcollective.org. Please don’t send card numbers.',
  legal: 'That’s a legal question, so a person needs to look at it. I can’t give legal advice. I’ve put this on the list for our team.\n\nYou can also write to support@theindiefilmcollective.org. For advice about your own situation, please ask a lawyer.',
  person: 'Of course. I’ve put this on the list for a person on our team.\n\nYou can also write to support@theindiefilmcollective.org.',
});
export const WHO_WORDS = 'I’m the Support Guide, an AI assistant on the ifc member support team. I’m not a person. I answer from the collective’s own pages, and if you’d like a person, just say so.';
