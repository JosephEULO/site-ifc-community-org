// The words of the "someone reached out" emails (member_notice_emails, NOTICE-001), in every language the site's emails are
// written in: the first four here, the twelve newer ones (LANG-015, LANG-016) from words/ in the same shape. Names and fixed
// words only: never the text of a message, a comment or anyone else's post.
// All but English await a native speaker's review.
import { NEW_LANGS, PHRASES, sayIn } from '../words/index.js';

/** "Maya", "Maya and Sam", "Maya and 3 others". */
const join = (and, others) => (names) => (names.length === 1 ? names[0]
  : names.length === 2 ? `${names[0]} ${and} ${names[1]}` : `${names[0]} ${and} ${others(names.length - 1)}`);

const FIRST_FOUR = {
  en: {
    someone: 'A member',
    names: join('and', (n) => `${n} others`),
    kicker: 'While you were away',
    hi: (n) => (n ? `Hi ${n},` : 'Hi there,'),
    // One line for each kind: the subject when it stands alone, a line of the list when it doesn't. many: more than one person.
    line: {
      message: (who) => `${who} sent you a message`,
      connection_request: (who) => `${who} would like to connect with you`,
      reply: (who) => `${who} commented on your post`,
      answer: (who) => `${who} answered your question`,
      mention: (who) => `${who} mentioned you`,
      film_feedback: (who) => `${who} left feedback on your film`,
      reaction: (who) => `${who} liked your post`,
      comment_like: (who) => `${who} liked your comment`,
    },
    reachedOut: (who) => `${who} reached out to you`,
    likedYours: (who) => `${who} liked what you shared`,
    heading: { message: 'You have a *message*', connection_request: 'Someone wants to *connect*', reply: 'Your post started a *conversation*',
      answer: 'Your question has an *answer*', mention: 'You were *mentioned*', film_feedback: 'Your film has *feedback*',
      reaction: 'Your work *reached* someone', comment_like: 'Your words *reached* someone', several: 'People are *reaching out*', likes: 'Your work is *reaching* people' },
    body: {
      message: 'It’s waiting for you in the community. We keep your messages private, so the words stay on the site and never go in an email.',
      connection_request: 'A lot of good films started with two people saying hello. Take a look at their page, and say yes if it feels right.',
      reply: 'They took the time to look at your work and say something about it. Come see what they wrote, and keep the conversation going.',
      answer: 'Someone stopped to help. Come take a look, and if it’s useful, a kind thank you goes a long way.',
      mention: 'Your name came up in a conversation. Come join in whenever you have a minute.',
      film_feedback: 'That’s time and care spent on something you made. Come read it when you’re ready.',
      reaction: 'It’s a small thing, and it still matters. Something you shared stayed with someone.',
      comment_like: 'It’s a small thing, and it still matters. Something you said stayed with someone.',
      several: 'Here’s what’s waiting for you in the community. No rush. Come by whenever you have a minute.',
    },
    yourPost: (t) => `Your post: “${t}”`,
    yourComment: (t) => `Your comment: “${t}”`,
    more: (n) => (n === 1 ? 'And one more' : `And ${n} more`),
    button: { message: 'Read your message', connection_request: 'See the request', reply: 'Read the comment', answer: 'Read the answer', mention: 'Join the conversation',
      film_feedback: 'Read the feedback', reaction: 'See your post', comment_like: 'See your comment', several: 'See what’s waiting' },
    glad: 'We’re glad you’re here.',
    settings: 'Change how often', unsubscribe: 'Unsubscribe',
    footer: 'You get this because someone reached out while you were away. These emails come every few hours at most, and you can stop them anytime.',
  },
  es: {
    someone: 'Un miembro',
    names: join('y', (n) => `${n} personas más`),
    kicker: 'Mientras no estabas',
    hi: (n) => (n ? `Hola ${n}:` : 'Hola:'),
    line: {
      message: (who) => `${who} te envió un mensaje`,
      connection_request: (who) => `${who} quiere conectar contigo`,
      reply: (who, many) => `${who} ${many ? 'comentaron' : 'comentó'} en tu publicación`,
      answer: (who, many) => `${who} ${many ? 'respondieron' : 'respondió'} a tu pregunta`,
      mention: (who, many) => `${who} te ${many ? 'mencionaron' : 'mencionó'}`,
      film_feedback: (who, many) => `${who} ${many ? 'dejaron' : 'dejó'} comentarios sobre tu película`,
      reaction: (who, many) => `A ${who} ${many ? 'les' : 'le'} gustó tu publicación`,
      comment_like: (who, many) => `A ${who} ${many ? 'les' : 'le'} gustó tu comentario`,
    },
    reachedOut: (who, many) => `${who} ${many ? 'te buscaron' : 'te buscó'} en la comunidad`,
    likedYours: (who, many) => `A ${who} ${many ? 'les' : 'le'} gustó lo que compartiste`,
    heading: { message: 'Tienes un *mensaje*', connection_request: 'Alguien quiere *conectar*', reply: 'Tu publicación abrió una *conversación*',
      answer: 'Tu pregunta tiene *respuesta*', mention: 'Te *mencionaron*', film_feedback: 'Tu película tiene *comentarios*',
      reaction: 'Tu trabajo *llegó* a alguien', comment_like: 'Tus palabras *llegaron* a alguien', several: 'Hay gente que te *busca*', likes: 'Tu trabajo está *llegando* a la gente' },
    body: {
      message: 'Te espera en la comunidad. Tus mensajes son privados, así que las palabras se quedan en el sitio y nunca van en un correo.',
      connection_request: 'Muchas buenas películas empezaron con dos personas que se saludaron. Mira su página y acepta si te parece bien.',
      reply: 'Alguien se tomó el tiempo de mirar tu trabajo y decir algo. Ven a leerlo y sigue la conversación.',
      answer: 'Alguien se detuvo a ayudar. Ven a verlo y, si te sirve, un gracias amable vale mucho.',
      mention: 'Tu nombre salió en una conversación. Súmate cuando tengas un minuto.',
      film_feedback: 'Es tiempo y cariño dedicados a algo que hiciste. Léelo cuando quieras.',
      reaction: 'Es algo pequeño, y aun así importa. Algo que compartiste se quedó con alguien.',
      comment_like: 'Es algo pequeño, y aun así importa. Algo que dijiste se quedó con alguien.',
      several: 'Esto es lo que te espera en la comunidad. Sin prisa. Pasa cuando tengas un minuto.',
    },
    yourPost: (t) => `Tu publicación: «${t}»`,
    yourComment: (t) => `Tu comentario: «${t}»`,
    more: (n) => `Y ${n} más`,
    button: { message: 'Leer tu mensaje', connection_request: 'Ver la solicitud', reply: 'Leer el comentario', answer: 'Leer la respuesta', mention: 'Unirte a la conversación',
      film_feedback: 'Leer los comentarios', reaction: 'Ver tu publicación', comment_like: 'Ver tu comentario', several: 'Ver lo que te espera' },
    glad: 'Nos alegra que estés aquí.',
    settings: 'Cambiar la frecuencia', unsubscribe: 'Darte de baja',
    footer: 'Recibes esto porque alguien te buscó mientras no estabas. Estos correos llegan cada pocas horas como máximo y puedes detenerlos cuando quieras.',
  },
  fr: {
    someone: 'Un membre',
    names: join('et', (n) => `${n} autres personnes`),
    kicker: 'Pendant votre absence',
    hi: (n) => (n ? `Bonjour ${n},` : 'Bonjour,'),
    line: {
      message: (who) => `${who} vous a envoyé un message`,
      connection_request: (who) => `${who} souhaite se connecter avec vous`,
      reply: (who, many) => `${who} ${many ? 'ont' : 'a'} commenté votre publication`,
      answer: (who, many) => `${who} ${many ? 'ont' : 'a'} répondu à votre question`,
      mention: (who, many) => `${who} vous ${many ? 'ont' : 'a'} mentionné`,
      film_feedback: (who, many) => `${who} ${many ? 'ont' : 'a'} laissé un retour sur votre film`,
      reaction: (who, many) => `${who} ${many ? 'ont' : 'a'} aimé votre publication`,
      comment_like: (who, many) => `${who} ${many ? 'ont' : 'a'} aimé votre commentaire`,
    },
    reachedOut: (who, many) => `${who} ${many ? 'vous ont' : 'vous a'} fait signe`,
    likedYours: (who, many) => `${who} ${many ? 'ont' : 'a'} aimé ce que vous avez partagé`,
    heading: { message: 'Vous avez un *message*', connection_request: 'Quelqu’un veut se *connecter*', reply: 'Votre publication a lancé une *conversation*',
      answer: 'Votre question a une *réponse*', mention: 'On vous a *mentionné*', film_feedback: 'Votre film a reçu un *retour*',
      reaction: 'Votre travail a *touché* quelqu’un', comment_like: 'Vos mots ont *touché* quelqu’un', several: 'On vous a fait *signe*', likes: 'Votre travail *touche* du monde' },
    body: {
      message: 'Il vous attend dans la communauté. Vos messages sont privés : les mots restent sur le site et ne passent jamais par e-mail.',
      connection_request: 'Beaucoup de bons films ont commencé par deux personnes qui se disent bonjour. Regardez sa page, et acceptez si cela vous parle.',
      reply: 'Quelqu’un a pris le temps de regarder votre travail et d’en dire un mot. Venez le lire et poursuivre la conversation.',
      answer: 'Quelqu’un s’est arrêté pour aider. Venez voir, et si c’est utile, un merci fait toujours du bien.',
      mention: 'On a parlé de vous dans une conversation. Rejoignez-la quand vous avez une minute.',
      film_feedback: 'C’est du temps et de l’attention donnés à quelque chose que vous avez fait. Lisez-le quand vous serez prêt.',
      reaction: 'C’est peu de chose, et pourtant cela compte. Ce que vous avez partagé est resté avec quelqu’un.',
      comment_like: 'C’est peu de chose, et pourtant cela compte. Ce que vous avez dit est resté avec quelqu’un.',
      several: 'Voici ce qui vous attend dans la communauté. Rien ne presse. Passez quand vous avez une minute.',
    },
    yourPost: (t) => `Votre publication : « ${t} »`,
    yourComment: (t) => `Votre commentaire : « ${t} »`,
    more: (n) => (n === 1 ? 'Et une autre' : `Et ${n} autres`),
    button: { message: 'Lire votre message', connection_request: 'Voir la demande', reply: 'Lire le commentaire', answer: 'Lire la réponse', mention: 'Rejoindre la conversation',
      film_feedback: 'Lire le retour', reaction: 'Voir votre publication', comment_like: 'Voir votre commentaire', several: 'Voir ce qui vous attend' },
    glad: 'Nous sommes heureux de vous compter parmi nous.',
    settings: 'Changer la fréquence', unsubscribe: 'Se désabonner',
    footer: 'Vous recevez ceci parce que quelqu’un vous a fait signe pendant votre absence. Ces e-mails arrivent toutes les quelques heures au plus, et vous pouvez les arrêter à tout moment.',
  },
  pt: {
    someone: 'Um membro',
    names: join('e', (n) => `mais ${n} pessoas`),
    kicker: 'Enquanto você estava fora',
    hi: (n) => (n ? `Oi ${n},` : 'Oi,'),
    line: {
      message: (who) => `${who} enviou uma mensagem para você`,
      connection_request: (who) => `${who} quer se conectar com você`,
      reply: (who, many) => `${who} ${many ? 'comentaram' : 'comentou'} na sua publicação`,
      answer: (who, many) => `${who} ${many ? 'responderam' : 'respondeu'} à sua pergunta`,
      mention: (who, many) => `${who} ${many ? 'mencionaram' : 'mencionou'} você`,
      film_feedback: (who, many) => `${who} ${many ? 'deixaram' : 'deixou'} um comentário sobre o seu filme`,
      reaction: (who, many) => `${who} ${many ? 'curtiram' : 'curtiu'} sua publicação`,
      comment_like: (who, many) => `${who} ${many ? 'curtiram' : 'curtiu'} seu comentário`,
    },
    reachedOut: (who, many) => `${who} ${many ? 'procuraram' : 'procurou'} você na comunidade`,
    likedYours: (who, many) => `${who} ${many ? 'curtiram' : 'curtiu'} o que você compartilhou`,
    heading: { message: 'Você tem uma *mensagem*', connection_request: 'Alguém quer se *conectar*', reply: 'Sua publicação abriu uma *conversa*',
      answer: 'Sua pergunta tem *resposta*', mention: 'Você foi *mencionado*', film_feedback: 'Seu filme recebeu um *comentário*',
      reaction: 'Seu trabalho *tocou* alguém', comment_like: 'Suas palavras *tocaram* alguém', several: 'Tem gente *procurando* você', likes: 'Seu trabalho está *chegando* às pessoas' },
    body: {
      message: 'Ela está esperando por você na comunidade. Suas mensagens são privadas, então as palavras ficam no site e nunca vão em um e-mail.',
      connection_request: 'Muitos bons filmes começaram com duas pessoas dizendo oi. Dê uma olhada na página e aceite se fizer sentido para você.',
      reply: 'Alguém tirou um tempo para olhar seu trabalho e dizer algo sobre ele. Venha ler e continue a conversa.',
      answer: 'Alguém parou para ajudar. Venha ver e, se for útil, um obrigado gentil faz diferença.',
      mention: 'Seu nome apareceu em uma conversa. Participe quando tiver um minuto.',
      film_feedback: 'É tempo e cuidado dedicados a algo que você fez. Leia quando quiser.',
      reaction: 'É uma coisa pequena, e ainda assim importa. Algo que você compartilhou ficou com alguém.',
      comment_like: 'É uma coisa pequena, e ainda assim importa. Algo que você disse ficou com alguém.',
      several: 'Veja o que está esperando por você na comunidade. Sem pressa. Passe quando tiver um minuto.',
    },
    yourPost: (t) => `Sua publicação: “${t}”`,
    yourComment: (t) => `Seu comentário: “${t}”`,
    more: (n) => `E mais ${n}`,
    button: { message: 'Ler sua mensagem', connection_request: 'Ver o pedido', reply: 'Ler o comentário', answer: 'Ler a resposta', mention: 'Entrar na conversa',
      film_feedback: 'Ler o comentário', reaction: 'Ver sua publicação', comment_like: 'Ver seu comentário', several: 'Ver o que espera por você' },
    glad: 'Que bom ter você aqui.',
    settings: 'Mudar a frequência', unsubscribe: 'Cancelar inscrição',
    footer: 'Você recebe isto porque alguém procurou você enquanto você estava fora. Estes e-mails chegam no máximo a cada poucas horas, e você pode parar quando quiser.',
  },
};

/**
 * A newer language's words in the shape of the English ones, from its flat phrases ('notice.line.reply', and
 * 'notice.line.reply__many' for more than one person). What it doesn't have is said in English.
 */
function inNewLanguage(lang) {
  const phrases = PHRASES[lang];
  const en = FIRST_FOUR.en;
  const fill = (key, values) => phrases[key]?.replace(/\{\{(\w+)\}\}/g, (_all, name) => String(values[name] ?? ''));
  const told = (key, english) => (who, many) => (many && fill(`${key}__many`, { who })) || fill(key, { who }) || english(who, many);
  const { hi } = sayIn(phrases, 'mail', { hi: en.hi });
  return {
    ...sayIn(phrases, 'notice', en),
    someone: phrases['extra.someone'] ?? en.someone,
    names: (names) => (names.length === 1 ? names[0]
      : (names.length === 2 ? fill('notice.two', { a: names[0], b: names[1] }) : fill('notice.others', { a: names[0], n: names.length - 1 })) ?? en.names(names)),
    hi,
    line: Object.fromEntries(Object.entries(en.line).map(([kind, say]) => [kind, told(`notice.line.${kind}`, say)])),
    reachedOut: told('notice.reachedOut', en.reachedOut),
    likedYours: told('notice.likedYours', en.likedYours),
    yourPost: (t) => fill('notice.yourPost', { t }) ?? en.yourPost(t),
    yourComment: (t) => fill('notice.yourComment', { t }) ?? en.yourComment(t),
    more: (n) => (n === 1 ? phrases['notice.moreOne'] : fill('notice.more', { n })) ?? en.more(n),
    settings: phrases['layout.howOften'] ?? en.settings,
    unsubscribe: phrases['layout.unsubscribe'] ?? en.unsubscribe,
  };
}

export const NOTICE_WORDS = { ...FIRST_FOUR, ...Object.fromEntries(NEW_LANGS.map((l) => [l, inNewLanguage(l)])) };
/** What ends a sentence built here ("Maya liked your post."): Chinese, Japanese and Hindi have their own mark, Thai none. */
export const fullStop = (lang) => ({ zh: '。', ja: '。', hi: '।', th: '' })[lang] ?? '.';
export const noticeWords = (lang) => NOTICE_WORDS[lang] ?? NOTICE_WORDS.en;
