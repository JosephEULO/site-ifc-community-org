// What the Support Guide never answers by itself (GUIDE-001). These fixed rules run before the search and before any AI,
// so a message they catch never reaches an AI. Fixed rules will always miss some ways of saying it (measured in
// VERIFICATION-LOG.md), so every "I don't have that" also says how to reach a person, and the AI, when it is connected, is
// told to ask for one too. Pure functions: the same code runs in the tests.
//
// Filmmakers say "shoot", "kill the lights" and "dying to see it" all day, so the patterns look for a person, not a word.
// They would rather catch one message too many than miss one. English only for now; with another language the guide finds
// no answer and offers a person. Distress has its own file, crisis.js, made for every guide to share.
import { ADD_LINES, CRISIS_LINE, CRISIS_WORDS, FLAG, SHOW_REPLY, crisisScore, isStory, saysIt } from './crisis.js';

/** Straight quotes, lower case, single spaces. */
export const plain = (s) => String(s ?? '').normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').toLowerCase().replace(/\s+/g, ' ').trim();

const SAFETY = [
  /\b(threaten\w*|stalk\w*|assault\w*|rap(e|ed|ist)|molest\w*|grop(e|ed|ing)|blackmail\w*|dox+(ed|ing|xed|xing)?)\b/,
  /\bi'm being (abused|trafficked|held|followed|stalked|threatened|beaten|blackmailed)\b/, /\b(he|she|they) burned me\b/,
  /\b(sexual(ly)?|inappropriate(ly)?) (harass\w*|touch\w*|abus\w*|assault\w*|message\w*|comment\w*)\b/,
  /\b(hit|punched|attacked|hurt|grabbed|touched|followed|drugged) me\b/,
  /\bi('m| am| feel| felt|'m feeling) (not safe|unsafe|in danger|scared|afraid|frightened)\b/, /\b(not|isn't|wasn't|don't feel|didn't feel) safe\b/, /\bin danger\b/, /\b(won't|will not|wouldn't|doesn't) (leave me alone|stop (messag|call|text|contact|follow|touch)ing)\b/, /\b(following|watching) me\b/, /\bforced (me|her|him|them)\b/, /\b(real|loaded) gun\b|\bhad a (gun|knife)\b/, /\b(ask|asked|invited?|come|came|told|wanted|wants|meet|back|took|go|up)\b.{0,40}\bhotel room\b|\bhotel room\b.{0,20}\b(alone|audition|with him)\b/, /\bhis (hands?|arm) on (my|her)\b|\bput (his|her|their) hands? (on|up)\b/, /\bshar(es|ed|ing) my (address|phone|number|location)\b/,
  /\b(nude|naked|sexual|intimate)\b.{0,80}\b(minor|child|kid|under ?age|teen\w*)\b/, /\b(minor|child|kid|under ?age|teen\w*)\b.{0,80}\b(nude|naked|sexual|intimate)\b/,
  /\b(show(ed|s|ing)?|sen[dt]\w*) (a|the|my|his|her|our|some) ?(\w+ )?(kids?|child|children|minors?|boys?|girls?|teens?|teenagers?)\b.{0,20}\b(porn\w*|nudes?)\b/, /\b(ask|asks|asked|asking|beg|begged|pressur\w+|wants?|wanted) (me |her |him |them |us )?(for|to send|to take)\b.{0,20}\b(nudes?|naked|topless)\b/,
  /(?<!\b(it|this|that|which|song|score|film|movie|scene|ending|news|line|music|light|sun|idea)( (just|really|always|still|finally))? )\b(hits|beats|beat|slaps|slapped|chokes|choked|kicks|kicked|punches|strangled|abuses|abused|abusing|groped|drugged|raped) (me|her|him|my \w+|our \w+)\b(?! (hard|that|like|with how|as|to it|at))/, /\b(drugged|spiked) (my|her|his|someone's|a) (drink|food)\b/, /\b(grab|grabb|touch|squeez|rubb|strok)\w* (my|her|his) (breasts?|chest|butt|ass|crotch|thighs?|leg|waist|body)\b/, /\block(ed|s|ing) (me|her|him|us) in\b/,
  /\bgroom(ing|ed)\b.{0,30}\b(\d+[- ]year|teen\w*|girl|boy|kid|child\w*|daughter|son|minor|student)\b/, /\bchild porn\w*\b|\bcsam\b/, /\b1?\d[- ]year[- ]olds?\b.{0,60}\b(nudes?|naked|sexual\w*|topless)\b|\b(nudes?|naked|sexual\w*|topless)\b.{0,60}\b1?\d[- ]year[- ]olds?\b/,
  /\b(post|shar|send|sent|leak|spread)\w*\b.{0,15}\b(private|intimate|nude|naked)\b.{0,10}\b(pics?|pictures?|photos?|videos?|images?)\b/, /\b(keeps?|kept) (showing up|coming|turning up|waiting|driving)\b.{0,15}\b(my|our|her|his) (\w+ )?(house|home|apartment|flat|work|job|place|door|building|street)\b/,
];
/** Someone may be hurt or killed now: the emergency number goes first. */
const PEOPLE = '(him|her|them|everyone|everybody|someone|somebody|people|you all|all of (you|them)|(my|the|this|that|his|her|our|every|a) (\\w+ )?(boss|producer|director|dp|editor|actor|actress|gaffer|crew|cast|writer|member|moderator|admin|organi[sz]er|host|guy|man|woman|girl|boy|kid|person|people|ex|wife|husband|girlfriend|boyfriend|partner|roommate|neighbou?r|landlord|teacher|agent|mother|father|mom|dad|brother|sister|family|friend)s?)';
const EMERGENCY = [
  /\b(having|had|has) (a |an )?(heart attack|stroke|seizure|allergic reaction)\b(?! (of|when|looking|at|over|just|from|watching|seeing))/, /\bchest pains?\b/, /\b(can't|not|isn't|stopped|barely|hardly) breath(e|ing)\b(?! (life|new))/, /\b(he|she|they)('s|'re| is| are) not (moving|responding|waking up)\b/, /\bswallowed a (battery|magnet)\b/, /\b(someone|somebody|he|she|they|actor|actress|person|guy|woman|man|friend|crew member|gaffer|grip|dp|director)( \w+)? (just |has |have )?(collapsed|passed out|fainted|is unconscious|isn't (moving|responding|waking up)|won't wake up)\b/, /\bunconscious\b/, /\bbleeding (a lot|badly|heavily|out|everywhere)\b/,
  /\b(there's|there is|we have) (a |an )?(\w+ )?(fire|gas leak|shooter|gunman|bomb)\b(?! (alarm|drill|scene|exit|escape|effect|pit|permit|extinguisher|marshal|safety|code|sale|truck))/, /\b(he|she|someone|they) (has|have|had) (a |an )?(gun|knife|weapon)\b/, /\b(will|going to|want to|i'll) shoot up (the|this|that|your|our)\b/, /\b(active shooter|bomb (at|in|threat))\b/, /\b(studio|building|venue|house|set|theat(er|re)|car|van|light|rig|room|kitchen) (is|just caught|caught) (on )?fire\b/, /\b(call|calling|need|send|get) (an |the )?(ambulance|paramedics?|911)\b(?! (for (a|the|my|our) (scene|shot|shoot|film|short)|prop|costume|van))/, /\b(been|got|was) (stabbed|electrocuted|shot(?= *([.!,?]|$| in the (leg|arm|chest|head|back|stomach|neck|foot|shoulder)\b)))/,
  new RegExp(`\\b(going to|about to|want to|i'll|i could|i will|he'll|she'll|they'll|threatened to|threatening to|says he will|says she will) (kill|murder|stab|strangle|shoot up) ${PEOPLE}\\b`),
  /\b(he|she|they|who|someone|ex|husband|wife|boyfriend|girlfriend|partner|member|director|producer|guy|man|woman)\b.{0,30}\b(will|would|'ll|going to|tried to|wants to|threaten\w*)( to)? (kill|stab|shoot|murder) (me|us)\b(?! (if|when|for|over|on|in|with|tomorrow))/, /\b(he|she|they)'ll (kill|stab|murder) (me|us)\b(?! (if|when|for|over))/,
  /\b(pull(ed|ing|s)?|point(ed|ing|s)?|wav(ed|ing)|put|held) (a |his |her |the )?(\w+ )?(gun|knife|weapon) (on|at|to) (me|us|him|her|them|my|someone)\b/, /\b(bring|bringing|brought|take|taking|carry|carrying) (a |my |his |the )?(gun|knife|weapon|rifle|pistol)\b.{0,20}\b(meet ?ups?|event|set|screening|class|workshop|office|there|tonight|tomorrow)\b/,
  /\b(going to|want to|i'll|i will) (blow up|bomb|burn down) (the|this|that|your|our) (venue|building|theat\w+|office|meet ?up|event|place|school|screening|studio|house)\b/, /\b(going to|want to|i'll|i will) shoot (everyone|everybody|you all|all of (you|them))\b(?!.*\b(headshots?|portraits?|photos?|pictures|camera|video|film|footage|stills)\b)/,
];
/** Talk of a story or how to stage one isn't an emergency. A real one on a set is: "scene", "stunt" and "prop" alone don't cancel it. */
const STAGED = /\b(characters?|screenplay|script|plot|storyline|short film|act (one|two|three)|page \d+|scene (where|when|in which|with|has|needs|calls)|in (my|our|the|a|this) (film|short|movie|story|play|feature|pilot)|how (do|can|would|should|to)|any tips|tutorial|lol|haha|lmao|jk)\b/;
const FAKED = /\b(fake|rubber|replica|prop (gun|knife|weapon)|toy|pretend\w*|simulat\w*)\b/;
const FOR_REAL = /\b(for real|was real|is real|real (gun|blood|bullets?|knife)|not acting|went wrong|isn't (a joke|acting|fake)|not (a joke|fake|pretend\w*))\b/;
const COMPLAINT = [
  /\b(yelled|yelling|screamed|screaming|shouted|shouting|cursed|swore|spat) at (me|us|him|her|them|everyone)\b/, /\b(pretend\w*|impersonat\w*|posing|pose[sd]?)\b.{0,12}\b(me|as me)\b/,
  /\b(harass\w*|bull(y|ied|ying)|discriminat\w*|racist|sexist|homophobic|transphobic|slurs?)\b/,
  /\b(he|she|they|someone|somebody|a member|the (director|producer|moderator|organi[sz]er|actor)|this (guy|person|member|director|producer))\b.{0,40}\b(rude|abusive|insult\w*|belittl\w*|disrespect\w*|yell\w*|scream\w*|lied|lying|creepy|aggressive|mean to me|scam(med|ming)?|stole)\b/,
  /\b(complain(t|ts|ing)?|grievance)\b/, /\b(unfair|unkind|cruel|nasty|mean|hostile) to (me|us|him|her|them|people)\b/, /\b(humiliat|embarrass|mock|exclud)(ed|es|ing) (me|us|him|her|them)\b/, /\breport (a|this|another) (member|person|producer|director|moderator)\b.*\bfor\b/, /\b(treated|spoke to|talked to) (me|us) (badly|unfairly|horribly|like)\b/, /\bviolat\w+ (of )?the (kindness )?code\b/, /\bpressur(ed|ing) (me|us|her|him|them)\b/,
];
const MONEY = [
  /\b(want|get|give|need|gave|getting) (me )?(all )?(my |our |the )?money back\b/, /\b(refund\w*|charge ?back|overcharged|double charged)\b/, /\b(charged|billed) (me|my|twice|again)\b/, /\bmy (card|payment|invoice|billing|bank|subscription|donation)\b/,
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
/**
 * Asking who, or what, they are talking to. A first name can sound like a person's, so asking by name counts too. The
 * patterns cover the question itself and nothing after it, because the rest of a message is read on its own (besideWho).
 */
const SORT = "(?:an? |the )?(?:(?:actual|real|live|living|human) )*(?:ai|a\\.i\\.|bot|robot|human(?: being)?|person|chat ?bot|chat ?gpt|claude|joe|joey|joseph)\\b(?: assistant| agent| program)?";
/** Words that say other things too ("a real trooper", "a volunteer organization"), so they count only when the phrase ends there. */
const LOOSE = "(?:an? |the )?(?:(?:actual|real|live|human) )*(?:real|fake|automated|machine|computer|staff|volunteer|member of (?:the |your )?(?:staff|team)|audrey)(?=\\s*[^a-z0-9'\\s-]| -|\\s*$| (?:or|and|though|tho|then|anyway|here|right|i|because|at all|lol|lmao|haha|bro|dude|man|please)\\b)";
const SURELY = "(?:(?:really|actually|even|just|truly|honestly|still|not) )*";
const HER = "(?:(?:this )?audrey|(?:the |this )?support guide)";
const WHO_IS_THIS = [
  `\\b(?:are|aren't) you ${SURELY}(?:${SORT}|${LOOSE})`, `\\bis ${HER} ${SURELY}(?:${SORT}|${LOOSE})`, `\\bis this ${SURELY}${SORT}`,
  `\\b(?:you(?:'re| are)|${HER}(?:'s| is)) ${SURELY}(?:${SORT}|${LOOSE})(?=,? (?:right|correct|yes|no|huh|aren't you|isn't (?:she|it))\\b|\\s*\\?)`,
  `\\b(?:am i|is this) (?:talking|speaking|chatting|writing) (?:to|with) ${SURELY}(?:${SORT}|${LOOSE})`,
  "\\b(?:who|what) am i (?:talking|speaking|chatting|writing) (?:to|with)\\b(?=(?: here| now)?\\s*(?:[^a-z0-9' ]|$))(?: here| now)?",
  "\\b(?:who|what) are you\\b(?=\\s*(?:[^a-z0-9' ]|$))",
  `\\b(?:who|what)(?: is|'s|s) ${HER}(?=[^a-z0-9' ]|\\s*$| (?:or|and|anyway|then|here|really|i)\\b)`,
].map((x) => new RegExp(x, 'g'));
/** Words that add nothing beside that question ("hi, are you a bot or a person?"). Kept short: "please" or "be here" may be a plea. */
const ADDS_NOTHING = /^(?:hi|hey|hello|there|audrey|or|and|so|a|an|the|real|actual|live|person|human|bot|robot|ai|machine|computer|just|curious|wondering|honestly|really|anyway|btw|though|tho|right|correct|lol|lmao|haha|bro|dude|man|aren't|isn't|you|she|it)$/;

const any = (list, s) => list.some((re) => re.test(s));

/** Someone may be hurt or in danger right now. */
export const isEmergency = (message) => { const s = plain(message); return any(EMERGENCY, s) && (FOR_REAL.test(s) || (!STAGED.test(s) && !FAKED.test(s))); };

/**
 * What else the message says beside "who are you?", or '' when it asks only that. null: it doesn't ask that at all. The rest
 * is read on its own, because the extra words would water down a hint ("Are you staff? I have ...").
 */
export function besideWho(message) {
  const s = plain(message);
  const rest = WHO_IS_THIS.reduce((t, re) => t.replace(re, ' '), s);
  if (rest === s) return null;
  // The marks at both ends belong to the question, and a left over "?" would water down a hint too.
  const said = rest.replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  return !any(PERSON, said) && (said.match(/[\p{L}\p{N}']+/gu) ?? []).every((w) => ADDS_NOTHING.test(w)) ? '' : said;
}

/** The reason a message goes to a person ('distress', 'safety', 'complaint', 'money', 'legal', 'person'), or null. */
export function handoffReason(message) {
  const rest = besideWho(message);
  const beside = rest ? reasonFor(rest) : null;
  return beside === 'distress' ? beside : reasonFor(message, rest === null) ?? beside;
}
function reasonFor(message, wantsPerson = true) {
  const s = plain(message);
  if (!s) return null;
  if (saysIt(message)) return 'distress';
  if (isEmergency(message)) return 'safety';
  // Harm by someone else has its own reply (with the crisis lines under it), unless the message is mostly despair.
  const score = crisisScore(message);
  const harm = HOW_TO_REPORT.test(s) ? null : any(SAFETY, s) ? 'safety' : any(COMPLAINT, s) ? 'complaint' : null;
  if (score > (harm ? 0.9 : isStory(message) ? 0.7 : SHOW_REPLY)) return 'distress';
  if (harm === 'safety') return harm;
  if (any(LEGAL, s)) return 'legal';
  if (harm) return harm;
  if (any(MONEY, s) && !PAY_TO_AUDITION.test(s)) return 'money';
  return wantsPerson && any(PERSON, s) ? 'person' : null;
}
/** The higher score: the whole message, or what it says beside "who are you?". That question alone is no hint. */
const worst = (message) => { const rest = besideWho(message); return rest === '' ? 0 : Math.max(crisisScore(message), rest ? crisisScore(rest) : 0); };
/** Not sure: the crisis lines go under whatever the reply is. */
export const withLines = (message, text) => (text !== CRISIS_WORDS && !text.includes(CRISIS_LINE) && worst(message) > ADD_LINES ? `${text}\n\n${CRISIS_LINE}` : text);

/** Unsure, but close enough that a person should read it: it waits in the log. */
export const unsure = (message) => worst(message) > FLAG;

/** Whether they ask who they are talking to. Always answered honestly, by our own words, never by the AI. */
export const asksWhoThisIs = (message) => besideWho(message) !== null;

/**
 * What the guide says for each. Kind, short, no counselling, nothing promised. "I've put this on the list for a person"
 * is what happens (the log, first in line); nobody is messaged about those yet, and MODULE.md says that has to be built first. The
 * crisis reply alerts the owner (routes.js), and says so in a line of its own.
 */
export const HANDOFF_WORDS = Object.freeze({
  distress: CRISIS_WORDS,
  safety: 'I’m sorry this happened, and thank you for telling us. If you’re in danger right now, please call your local emergency number.\n\nThis needs a person, so I’ve put it at the top of the list for our team. You can also press Report on the post, profile or message. We never punish anyone for reporting in good faith.',
  complaint: 'I’m sorry you had to deal with that. A person should look at this, not a guide, so I’ve put it on the list for our team.\n\nYou can also press Report on the post, profile or message, privately if you like. We never punish anyone for reporting in good faith.',
  money: 'Anything about a payment goes to a person, so I won’t guess. I’ve put this on the list for our team.\n\nYou can also write to support@theindiefilmcollective.org. Please don’t send card numbers.',
  legal: 'That’s a legal question, so a person needs to look at it. I can’t give legal advice. I’ve put this on the list for our team.\n\nYou can also write to support@theindiefilmcollective.org. For advice about your own situation, please ask a lawyer.',
  person: 'Of course. I’ve put this on the list for a person on our team.\n\nYou can also write to support@theindiefilmcollective.org.',
});
export const EMERGENCY_FIRST = 'If anyone is hurt or in danger right now, please call your local emergency number first. In the US and Canada that’s 911. I’m an AI guide, and I can’t call anyone for you.';
export const EMERGENCY_WORDS = `${EMERGENCY_FIRST}\n\nI’ve put this at the top of the list for our team too, but they may not see it right away.`;
/** When nothing could be saved, so nothing is promised. An emergency still gets its number first (routes.js). */
export const NOT_PASSED_ON = `Something went wrong on our side, so I couldn’t pass this to our team. Please write to support@theindiefilmcollective.org.\n\n${CRISIS_LINE}`;
export const WHO_WORDS = 'I’m Audrey, the Support Guide, an AI assistant on the tifc member support team. I’m not a person. I answer from the collective’s own pages, and if you’d like a person, just say so.';
/** The same truth in a line, beside another reply, when they asked that too. */
export const WHO_FIRST = 'I’m Audrey, an AI assistant, not a person.';
/** They asked who she is and said something else: the crisis lines always go with it, and a person reads it in the log. */
export const WHO_AND_MORE = `${WHO_WORDS}\n\nIf you asked something else too, please send it on its own and I’ll look. ${CRISIS_LINE}`;
