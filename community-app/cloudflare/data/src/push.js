// Queueing a phone or browser notification for each new notification: the Supabase triggers private.queue_push (after
// insert on notifications) and private.push_in_member_language (before insert on push_outbox), with private.push_text
// and private.push_text_in, from 20261117510000_push_notifications.sql and 20261117600000_languages.sql. Piece 11 of
// moving the app to Cloudflare.
//
// D1 has no triggers here, so the push is one more statement in the same batch as the notification it is about:
// pushForNotificationStatements(env, notification) answers [] or [one insert into push_outbox]. Every rule is checked
// inside that one statement, so it is right at the moment the batch runs, as the trigger was:
//   * never for a reaction or a report outcome;
//   * only while the push module is on: its switch (a missing row is off) and its two keys (ONESIGNAL_APP_ID and
//     ONESIGNAL_API_KEY in the data service's environment; checked here, in JavaScript, because SQL can't see them);
//   * only when the recipient turned push on in Settings and isn't deleted or in the trash;
//   * not when either person blocked the other;
//   * one push for a burst: none when the same kind from the same person (or from nobody) was pushed to them in the last
//     two minutes;
//   * the link is the notification's own, else /posts/<post id>, else /notifications; one longer than 200 characters or
//     with anything but letters, digits and / _ ? = & - becomes /notifications;
//   * the words are push_text's (names and fixed words only, never a post's or message's text), in the member's language
//     while the Languages module is on (a missing row is on), and English otherwise or for a language without words here.
//
// Two ways to call it:
//   * pushForNotificationStatements(env) with no notification: the statement reads the rows the statement just before
//     it in the batch inserted into notifications (SQLite's last_insert_rowid() and changes()). So it must come right
//     after that insert, in the same env.DB.batch([...]). An insert that wrote nothing queues nothing; one that wrote
//     several rows (an insert ... select) gets a push considered for each.
//   * pushForNotificationStatements(env, { id }) for a notification already in the table.
import { serviceModuleReady } from './modules/services.js';
import { withNewLanguages, phraseWithNewLanguages } from './words/index.js';

/** queue_push: the kinds that never make a push. */
export const NO_PUSH_KINDS = ['reaction', 'report_outcome'];
export const PUSH_HEADING = 'Indie Film Collective';

/** private.push_text and private.push_text_in: each kind's words; who is the actor's name. The twelve newer languages (LANG-015, LANG-016) are in words/. */
export const PUSH_TEXT = withNewLanguages({
  en: {
    mention: (who) => who + ' mentioned you',
    everyone: (who) => who + ' posted to everyone',
    reply: (who) => who + ' replied to your post',
    answer: (who) => who + ' answered your question',
    best_answer: () => 'Your answer was picked as the best one',
    message: (who) => 'New message from ' + who,
    connection_request: (who) => who + ' wants to connect with you',
    connection_accepted: (who) => who + ' accepted your connection request',
    event_update: () => 'An event you\'re going to has changed',
    waitlist_spot: () => 'A spot opened up for you at an event',
    space_post: (who) => who + ' posted in one of your Spaces',
    space_invite: (who) => who + ' invited you to a Space',
    space_request: () => 'Someone asked to join your Space',
    space_request_answer: () => 'Your request to join a Space was answered',
    join_request: () => 'Someone asked to join your project',
    join_answer: () => 'Your request to join a project was answered',
    application: () => 'You have a new application',
    application_update: () => 'Your application has an update',
    film_feedback: (who) => who + ' left feedback on your film',
    film_review: (who) => who + ' reviewed your film',
    film_award: () => 'Your film won an award',
    live_now: (who) => who + ' is live now',
    listing_contact: (who) => who + ' got in touch about your listing',
    invite_accepted: (who) => who + ' accepted your invite',
    guide_crisis: () => 'Urgent: a message to the Support Guide needs you',
    other: () => 'You have a new notification',
  },
  es: {
    mention: (who) => who + ' te mencionó',
    everyone: (who) => who + ' publicó para todos',
    reply: (who) => who + ' respondió a tu publicación',
    answer: (who) => who + ' respondió a tu pregunta',
    best_answer: () => 'Tu respuesta fue elegida como la mejor',
    message: (who) => 'Nuevo mensaje de ' + who,
    connection_request: (who) => who + ' quiere conectar contigo',
    connection_accepted: (who) => who + ' aceptó tu solicitud de conexión',
    event_update: () => 'Cambió un evento al que vas',
    waitlist_spot: () => 'Se liberó un lugar para ti en un evento',
    space_post: (who) => who + ' publicó en uno de tus Espacios',
    space_invite: (who) => who + ' te invitó a un Espacio',
    space_request: () => 'Alguien pidió unirse a tu Espacio',
    space_request_answer: () => 'Respondieron tu solicitud para unirte a un Espacio',
    join_request: () => 'Alguien pidió unirse a tu proyecto',
    join_answer: () => 'Respondieron tu solicitud para unirte a un proyecto',
    application: () => 'Tienes una nueva postulación',
    application_update: () => 'Hay novedades en tu postulación',
    film_feedback: (who) => who + ' dejó comentarios sobre tu película',
    film_review: (who) => who + ' reseñó tu película',
    film_award: () => 'Tu película ganó un premio',
    live_now: (who) => who + ' está en vivo ahora',
    listing_contact: (who) => who + ' te escribió por tu anuncio',
    invite_accepted: (who) => who + ' aceptó tu invitación',
    guide_crisis: () => 'Urgente: un mensaje a la Guía de soporte te necesita',
    other: () => 'Tienes una nueva notificación',
  },
  fr: {
    mention: (who) => who + ' vous a mentionné',
    everyone: (who) => who + ' a publié pour tout le monde',
    reply: (who) => who + ' a répondu à votre publication',
    answer: (who) => who + ' a répondu à votre question',
    best_answer: () => 'Votre réponse a été choisie comme la meilleure',
    message: (who) => 'Nouveau message de ' + who,
    connection_request: (who) => who + ' souhaite se connecter avec vous',
    connection_accepted: (who) => who + ' a accepté votre demande de connexion',
    event_update: () => 'Un événement auquel vous participez a changé',
    waitlist_spot: () => 'Une place s\'est libérée pour vous à un événement',
    space_post: (who) => who + ' a publié dans l\'un de vos Espaces',
    space_invite: (who) => who + ' vous a invité dans un Espace',
    space_request: () => 'Quelqu\'un demande à rejoindre votre Espace',
    space_request_answer: () => 'Votre demande pour rejoindre un Espace a reçu une réponse',
    join_request: () => 'Quelqu\'un demande à rejoindre votre projet',
    join_answer: () => 'Votre demande pour rejoindre un projet a reçu une réponse',
    application: () => 'Vous avez une nouvelle candidature',
    application_update: () => 'Du nouveau sur votre candidature',
    film_feedback: (who) => who + ' a laissé un retour sur votre film',
    film_review: (who) => who + ' a critiqué votre film',
    film_award: () => 'Votre film a remporté un prix',
    live_now: (who) => who + ' est en direct',
    listing_contact: (who) => who + ' vous a écrit au sujet de votre annonce',
    invite_accepted: (who) => who + ' a accepté votre invitation',
    guide_crisis: () => 'Urgent : un message au Guide d\'assistance vous attend',
    other: () => 'Vous avez une nouvelle notification',
  },
  pt: {
    mention: (who) => who + ' mencionou você',
    everyone: (who) => who + ' publicou para todos',
    reply: (who) => who + ' respondeu à sua publicação',
    answer: (who) => who + ' respondeu à sua pergunta',
    best_answer: () => 'Sua resposta foi escolhida como a melhor',
    message: (who) => 'Nova mensagem de ' + who,
    connection_request: (who) => who + ' quer se conectar com você',
    connection_accepted: (who) => who + ' aceitou seu pedido de conexão',
    event_update: () => 'Um evento em que você vai mudou',
    waitlist_spot: () => 'Abriu uma vaga para você em um evento',
    space_post: (who) => who + ' publicou em um dos seus Espaços',
    space_invite: (who) => who + ' convidou você para um Espaço',
    space_request: () => 'Alguém pediu para entrar no seu Espaço',
    space_request_answer: () => 'Seu pedido para entrar em um Espaço foi respondido',
    join_request: () => 'Alguém pediu para entrar no seu projeto',
    join_answer: () => 'Seu pedido para entrar em um projeto foi respondido',
    application: () => 'Você tem uma nova candidatura',
    application_update: () => 'Sua candidatura tem uma novidade',
    film_feedback: (who) => who + ' deixou um comentário sobre seu filme',
    film_review: (who) => who + ' avaliou seu filme',
    film_award: () => 'Seu filme ganhou um prêmio',
    live_now: (who) => who + ' está ao vivo agora',
    listing_contact: (who) => who + ' entrou em contato sobre seu anúncio',
    invite_accepted: (who) => who + ' aceitou seu convite',
    guide_crisis: () => 'Urgente: uma mensagem ao Guia de suporte precisa de você',
    other: () => 'Você tem uma nova notificação',
  },
}, 'push');
/** Who an unknown or deleted actor is, and the tag an AI account always carries, in each language. */
const SOMEONE = phraseWithNewLanguages({ en: 'Someone', es: 'Alguien', fr: 'Quelqu\'un', pt: 'Alguém' }, 'extra.someone');
const AI_TAG = phraseWithNewLanguages({ en: ' (AI)', es: ' (IA)', fr: ' (IA)', pt: ' (IA)' }, 'extra.aiTag');

/** Postgres left(): characters, not UTF-16 units. */
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');

/**
 * push_text / push_text_in in JavaScript, for one kind, an actor ({ display_name, is_ai } or null for none or deleted)
 * and a language. The SQL below says the same words; this is for tests and anything that needs the words without D1.
 */
export function pushText(kind, actor, lang = 'en') {
  const l = PUSH_TEXT[lang] ? lang : 'en';
  const who = actor ? left(actor.display_name, 55) + (actor.is_ai ? AI_TAG[l] : '') : SOMEONE[l];
  return left((PUSH_TEXT[l][kind] ?? PUSH_TEXT[l].other)(who), 120);
}

// The same words for the SQL. Built once from PUSH_TEXT, so there is one copy of the wording. Fifteen languages written out
// as SQL would be a 50 KB statement for every notification (D1 allows 100 KB), so the words travel beside the statement as
// one bound JSON value, { language: { kind, …, other, someone, ai } }, and the SQL picks the one line it needs.
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const WHO = '\u0001'; // where the actor's name goes; char(1) in the SQL
const LANGS = Object.keys(PUSH_TEXT);
const KINDS = Object.keys(PUSH_TEXT.en).filter((k) => k !== 'other');
const WORDS_JSON = JSON.stringify(Object.fromEntries(LANGS.map((l) => [l, {
  ...Object.fromEntries([...KINDS, 'other'].map((k) => [k, PUSH_TEXT[l][k](WHO)])), someone: SOMEONE[l], ai: AI_TAG[l],
}])));
/** The member's language while the Languages module is on (a missing row is on) and there are words in it; else English. */
const LANG_SQL = `case when coalesce((select m.enabled from community_modules m where m.id = 'languages'), 1) = 1
      and s.language in (${LANGS.map(q).join(', ')}) then s.language else 'en' end`;
// Only known languages and kinds are ever put in a path, so the path is always a plain one.
const wordSql = (key) => `json_extract(?3, '$.' || ${LANG_SQL} || '.' || ${key})`;
const WHO_SQL = `coalesce(substr(a.display_name, 1, 55) || case when a.is_ai = 1 then ${wordSql("'ai'")} else '' end, ${wordSql("'someone'")})`;
const BODY_SQL = `substr(replace(${wordSql(`case when n.kind in (${KINDS.map(q).join(', ')}) then n.kind else 'other' end`)}, char(1), ${WHO_SQL}), 1, 120)`;
// queue_push's link: the notification's own, a post's page, or Notifications; anything that isn't a plain site path
// (^/[A-Za-z0-9/_?=&-]*$, at most 200 characters) becomes Notifications. D1 has no regular expressions: GLOB says the same.
const DEST_SQL = `coalesce(n.link, case when n.post_id is not null then '/posts/' || n.post_id end, '/notifications')`;
const LINK_SQL = `case when length(${DEST_SQL}) <= 200 and substr(${DEST_SQL}, 1, 1) = '/' and ${DEST_SQL} not glob '*[^-A-Za-z0-9/_?=&]*'
    then ${DEST_SQL} else '/notifications' end`;

/** The rules of queue_push for the notifications chosen by `which` (a condition on n). */
const insertSql = (which) => `with b as materialized (select last_insert_rowid() as hi, changes() as k)
  insert into push_outbox (profile_id, notification_id, heading, body, link, created_at)
  select n.profile_id, n.id, ${q(PUSH_HEADING)}, ${BODY_SQL}, ${LINK_SQL}, ?1
  from notifications n
    left join account_settings s on s.profile_id = n.profile_id
    left join profiles a on a.id = n.actor_id and a.deleted_at is null
  where ${which}
    and n.kind not in (${NO_PUSH_KINDS.map(q).join(', ')})
    and coalesce((select m.enabled from community_modules m where m.id = 'push_notifications'), 0) = 1
    and coalesce(s.push_opt_in, 0) = 1
    and exists (select 1 from profiles p where p.id = n.profile_id and p.deleted_at is null and p.trashed_at is null)
    and (n.actor_id is null or not exists (select 1 from member_blocks x
      where (x.blocker_id = n.profile_id and x.blocked_id = n.actor_id) or (x.blocker_id = n.actor_id and x.blocked_id = n.profile_id)))
    and not exists (select 1 from push_outbox o join notifications o2 on o2.id = o.notification_id
      where o.profile_id = n.profile_id and o2.kind = n.kind and o2.actor_id is n.actor_id and o.created_at > ?2)`;
const JUST_INSERTED = insertSql('n.id > (select hi - k from b) and n.id <= (select hi from b)');
const BY_ID = insertSql('n.id = ?4');
/** How big a push statement and its words are, for the test that keeps them well inside D1's limits. */
export const PUSH_SIZES = { sql: () => Math.max(JUST_INSERTED.length, BY_ID.length), words: () => new TextEncoder().encode(WORDS_JSON).length };

/**
 * The push for a notification, as statements for the same env.DB.batch([...]): [] when the push module's keys aren't
 * set or the kind never pushes, otherwise one insert whose own conditions decide whether a push is queued.
 * With no notification (or one without an id): for the row(s) the statement right before it just inserted.
 */
export function pushForNotificationStatements(env, notification = null) {
  if (!serviceModuleReady(env, 'push_notifications')) return [];
  if (notification?.kind && NO_PUSH_KINDS.includes(notification.kind)) return [];
  const now = Date.now();
  const at = new Date(now).toISOString();
  const twoMinutesAgo = new Date(now - 2 * 60e3).toISOString();
  const id = notification?.id;
  return id === undefined || id === null
    ? [env.DB.prepare(JUST_INSERTED).bind(at, twoMinutesAgo, WORDS_JSON)]
    : [env.DB.prepare(BY_ID).bind(at, twoMinutesAgo, WORDS_JSON, Number(id))];
}
