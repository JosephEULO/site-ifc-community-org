/**
 * The newsletter's words (brevo.ts renderNewsletter) and the visitors' confirm email (renderConfirmEmail) in each
 * language the site speaks. Members get the language they picked (account_settings.language, file 60); visitors the
 * language the site showed when they signed up (newsletter_subscribers.lang, file 60). Unknown or missing: English,
 * exactly as before. Spanish is Latin American, French uses "vous" like the site, Portuguese is Brazilian.
 * Kept as written in every language: Indie Film Collective.
 */
import { emailLang, type EmailLang } from './emailWords.ts';
import { CONFIRM_WORDS_EN, NEWSLETTER_TEXT_EN, type NewsletterText } from './brevo.ts';

export interface ConfirmWords { subject: string; heading: string; body: string; button: string; small: string; textIntro: string }

export const CONFIRM_EN: ConfirmWords = CONFIRM_WORDS_EN;

const TEXT: Record<Exclude<EmailLang, 'en'>, NewsletterText> = {
  es: {
    logoAlt: 'Indie Film Collective',
    testCopy: 'Copia de prueba: solo tú la recibiste.',
    memberIntro: 'Recibes esto porque eres miembro del Indie Film Collective. Llega de vez en cuando y puedes desactivarlo cuando quieras.',
    introUnsubscribe: 'Darte de baja',
    introTail: 'con un clic, o en tu configuración.',
    posts: 'De la comunidad',
    events: 'Próximamente',
    read: 'Leer',
    rsvp: 'Confirmar asistencia',
    by: 'Por',
    memberFooter: 'Recibes esto como miembro del Indie Film Collective.',
    visitorFooter: 'Recibes esto porque te suscribiste al boletín del Indie Film Collective.',
    unsubscribe: 'Darte de baja',
    inOneClick: 'con un clic.',
    settingsTail: 'con un clic, o desactívalo cuando quieras en tu configuración.',
    textUnsubscribe: 'Date de baja con un clic:',
    textSettings: 'Desactívalo cuando quieras en tu configuración, o date de baja con un clic:',
    timeZoneLabel: 'hora de Nueva York',
    textUnsubscribeLabel: 'Darte de baja:',
  },
  fr: {
    logoAlt: 'Indie Film Collective',
    testCopy: 'Copie de test : vous seul l’avez reçue.',
    memberIntro: 'Vous recevez ceci parce que vous êtes membre de l’Indie Film Collective. Elle arrive de temps en temps, et vous pouvez la désactiver à tout moment.',
    introUnsubscribe: 'Se désinscrire',
    introTail: 'en un clic, ou dans vos paramètres.',
    posts: 'De la communauté',
    events: 'À venir',
    read: 'Lire',
    rsvp: 'Répondre',
    by: 'Par',
    memberFooter: 'Vous recevez ceci en tant que membre de l’Indie Film Collective.',
    visitorFooter: 'Vous recevez ceci parce que vous vous êtes inscrit à la newsletter de l’Indie Film Collective.',
    unsubscribe: 'Se désinscrire',
    inOneClick: 'en un clic.',
    settingsTail: 'en un clic, ou désactivez-la à tout moment dans vos paramètres.',
    textUnsubscribe: 'Se désinscrire en un clic :',
    textSettings: 'Désactivez-la à tout moment dans vos paramètres, ou désinscrivez-vous en un clic :',
    timeZoneLabel: 'heure de New York',
    textUnsubscribeLabel: 'Se désinscrire :',
  },
  pt: {
    logoAlt: 'Indie Film Collective',
    testCopy: 'Cópia de teste: só você recebeu esta.',
    memberIntro: 'Você está recebendo isto porque é membro do Indie Film Collective. Chega de vez em quando, e você pode desativar quando quiser.',
    introUnsubscribe: 'Cancelar inscrição',
    introTail: 'com um clique, ou nas suas configurações.',
    posts: 'Da comunidade',
    events: 'Em breve',
    read: 'Ler',
    rsvp: 'Confirmar presença',
    by: 'Por',
    memberFooter: 'Você recebe isto como membro do Indie Film Collective.',
    visitorFooter: 'Você recebe isto porque se inscreveu na newsletter do Indie Film Collective.',
    unsubscribe: 'Cancelar inscrição',
    inOneClick: 'com um clique.',
    settingsTail: 'com um clique, ou desative quando quiser nas suas configurações.',
    textUnsubscribe: 'Cancele a inscrição com um clique:',
    textSettings: 'Desative quando quiser nas suas configurações, ou cancele a inscrição com um clique:',
    timeZoneLabel: 'horário de Nova York',
    textUnsubscribeLabel: 'Cancelar inscrição:',
  },
};

const CONFIRM: Record<Exclude<EmailLang, 'en'>, ConfirmWords> = {
  es: {
    subject: 'Confirma tu suscripción al boletín del Indie Film Collective',
    heading: 'Falta un paso',
    body: 'Alguien, esperamos que tú, pidió el boletín del Indie Film Collective en esta dirección. Confirma para empezar a recibirlo.',
    button: 'Confirmar mi suscripción',
    small: 'El enlace funciona durante 3 días. Si no fuiste tú, ignora este correo: no se envía nada sin confirmación.',
    textIntro: 'Alguien, esperamos que tú, pidió el boletín del Indie Film Collective en esta dirección. Confirma para empezar a recibirlo:',
  },
  fr: {
    subject: 'Confirmez votre inscription à la newsletter de l’Indie Film Collective',
    heading: 'Plus qu’une étape',
    body: 'Quelqu’un, vous on l’espère, a demandé la newsletter de l’Indie Film Collective à cette adresse. Confirmez pour commencer à la recevoir.',
    button: 'Confirmer mon inscription',
    small: 'Le lien fonctionne pendant 3 jours. Si ce n’était pas vous, ignorez cet e-mail : rien n’est envoyé sans confirmation.',
    textIntro: 'Quelqu’un, vous on l’espère, a demandé la newsletter de l’Indie Film Collective à cette adresse. Confirmez pour commencer à la recevoir :',
  },
  pt: {
    subject: 'Confirme sua inscrição na newsletter do Indie Film Collective',
    heading: 'Falta um passo',
    body: 'Alguém, esperamos que você, pediu a newsletter do Indie Film Collective neste endereço. Confirme para começar a recebê-la.',
    button: 'Confirmar minha inscrição',
    small: 'O link funciona por 3 dias. Se não foi você, ignore este e-mail: nada é enviado sem confirmação.',
    textIntro: 'Alguém, esperamos que você, pediu a newsletter do Indie Film Collective neste endereço. Confirme para começar a recebê-la:',
  },
};

const LOCALE: Record<EmailLang, string> = { en: 'en-US', es: 'es', fr: 'fr-FR', pt: 'pt-BR' };

/** The newsletter's words, date locale and html lang for a recipient's language (anything unknown: English). */
export function newsletterWords(lang: string | null | undefined): { text: NewsletterText; locale: string; lang: EmailLang } {
  const l = emailLang(lang);
  return { text: l === 'en' ? NEWSLETTER_TEXT_EN : TEXT[l], locale: LOCALE[l], lang: l };
}

/** The confirm email's words for the language the visitor's page showed (anything unknown: English). */
export function confirmWords(lang: string | null | undefined): { words: ConfirmWords; lang: EmailLang } {
  const l = emailLang(lang);
  return { words: l === 'en' ? CONFIRM_EN : CONFIRM[l], lang: l };
}
