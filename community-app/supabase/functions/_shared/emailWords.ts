/**
 * The words of every email (email.ts) in each language the site speaks: English, Spanish, French and Portuguese
 * (Brazilian). The database puts the recipient's language in the outbox row's data (EmailData.lang); an unknown or
 * missing language is English. English here is exactly the wording the emails had before (email.test.ts checks it).
 *
 * Plain TypeScript with no imports (no i18next on the server), shared by the app and the Deno functions.
 * Translated by Claude (Nov 16 2026), carefully but not by a native speaker: see src/locales/review/shell.md.
 * Kept in English in every language: Indie Film Collective, Indie Film Lab, Rough Cuts, the level names (Collective+ Emerging, Talent, Creator; Studio), Stripe.
 */

export type EmailLang = 'en' | 'es' | 'fr' | 'pt';
export const EMAIL_LANGS: readonly EmailLang[] = ['en', 'es', 'fr', 'pt'];

/** "es", "es-MX", "pt_BR" → the language; anything else → English. */
export function emailLang(lang: string | null | undefined): EmailLang {
  const code = String(lang ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return (EMAIL_LANGS as readonly string[]).includes(code) ? (code as EmailLang) : 'en';
}

export interface EmailWords {
  /** For dates ("Friday, November 20"). */
  locale: string;
  /** The greeting; name is the first name, or null when there is none. */
  hi(name: string | null): string;
  tierNames: Record<string, string>;
  /** Used for the tier's name when it isn't known ("Your free membership trial…"). */
  membershipWord: string;
  signOff: string;
  footer: string;
  membershipSignOff: string;
  membershipFooter: string;
  inviteFooter: string;
  teamSignOff: string;
  teamFooter: string;
  digestFooter: string;
  /** Guide emails: says an AI wrote it (shown while the guide's "AI" tag is on). */
  guideFooter: string;
  guideFooterNoTag: string;
  unsubscribeInOneClick(url: string): string;
  guide: { defaultName: string; aiTag: string; signOffLine: string; subjectWelcome: string; subjectCheckin: string; subjectNote: string; community(url: string): string };
  invite: { subject: string; subjectAgain: string; defaultInviter: string; added(inviter: string): string; choose(url: string): string; once: string };
  bug: { subject(reporter: string | null): string; reported(reporter: string | null, where: string | null): string; see(url: string): string };
  digest: { subject: string; intro: string; topPosts: string; comingUp: string; rsvp(url: string): string; discover(url: string): string };
  support: { subject(member: string | null): string; waiting(member: string | null, subject: string | null): string; reply(url: string): string };
  health: { subject: string; found: string; see(url: string): string };
  trial: { subject: string; ends(tier: string, when: string | null): string; change(url: string): string; thanks: string };
  payment: { subject: string; didnt: string; keep(until: string | null, url: string): string; after: string };
  lab: {
    receivedAgainSubject: string; receivedAgainThanks: string; seeWhere(url: string): string;
    receivedSubject: string; receivedThanks: string; receivedNotYet: string; receivedMeantime: string;
    infoSubject: string; infoThanks: string; infoAdd(url: string): string; infoOnce: string;
    approvedSubject: string; approvedNews: string; approvedIn(url: string): string; approvedFind: string;
    endedSubject: string; endedNote: string; stillMember: string;
    declinedSubject: string; declinedThanks: string; stillMemberHope: string;
  };
}

const en: EmailWords = {
  locale: 'en-US',
  hi: (name) => `Hi ${name || 'there'},`,
  tierNames: { storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator', talent_creator: 'Collective+ Talent & Creator', studio: 'Studio' },
  membershipWord: 'membership',
  signOff: 'Joseph Eulo\nIndie Film Lab',
  footer: 'You’re getting this because you applied to Indie Film Lab. Emails about your application are always sent; they can’t be switched off.',
  membershipSignOff: 'Joseph Eulo\nThe Indie Film Collective',
  membershipFooter: 'You’re getting this because you have a paid membership with the Indie Film Collective. Billing emails are always sent.',
  inviteFooter: 'You’re getting this because the Indie Film Collective’s founder added you as a member. If you weren’t expecting it, you can ignore this email.',
  teamSignOff: 'The Indie Film Collective',
  teamFooter: 'You’re getting this because you’re on the Indie Film Collective’s support team.',
  digestFooter: 'You’re getting this because your Email summary is set to Weekly. Change it in Settings, Notifications.',
  guideFooter: 'This email was written by the Collective’s AI community guide, not a person. You’re getting it because “Let the guide email me” is on in Settings, Community guide.',
  guideFooterNoTag: 'This email is from the Collective’s community guide. You’re getting it because “Let the guide email me” is on in Settings, Community guide.',
  unsubscribeInOneClick: (url) => `Unsubscribe in one click: ${url}`,
  guide: {
    defaultName: 'Community guide',
    aiTag: ' (AI)',
    signOffLine: 'The Indie Film Collective’s community guide',
    subjectWelcome: 'Welcome to the Indie Film Collective',
    subjectCheckin: 'We’ve missed you at the Indie Film Collective',
    subjectNote: 'A note from the Indie Film Collective',
    community: (url) => `The community: ${url}`,
  },
  invite: {
    subject: 'You’re invited to the Indie Film Collective',
    subjectAgain: 'Your invite to the Indie Film Collective (sent again)',
    defaultInviter: 'Joseph Eulo',
    added: (inviter) => `${inviter} has added you to the Indie Film Collective, a community for independent filmmakers. Your profile is ready for you.`,
    choose: (url) => `Choose your password here: ${url}`,
    once: 'This link works once and for 7 days. Nobody else sees or sets your password.',
  },
  bug: {
    subject: (reporter) => `Bug report from ${reporter || 'a member'}`,
    reported: (reporter, where) => `${reporter || 'A member'} reported a problem${where ? ` (where: ${where})` : ''}:`,
    see: (url) => `See it in Admin, Support: ${url}`,
  },
  digest: {
    subject: 'This week in the Indie Film Collective',
    intro: 'Here’s what you might have missed this week.',
    topPosts: 'Top posts',
    comingUp: 'Coming up',
    rsvp: (url) => `RSVP on the Events page: ${url}`,
    discover: (url) => `See everything new on Discover: ${url}`,
  },
  support: {
    subject: (member) => `${member || 'A member'} would like a person in Support`,
    waiting: (member, subject) => `${member || 'A member'} is waiting for a person to reply in their Support chat${subject ? ` about “${subject}”` : ''}.`,
    reply: (url) => `Reply in Admin, Support: ${url}`,
  },
  health: {
    subject: 'The community site needs a look',
    found: 'The daily check found:',
    see: (url) => `See Admin, Health: ${url}`,
  },
  trial: {
    subject: 'Your free trial ends in 3 days',
    ends: (tier, when) => `Your free ${tier} trial ends${when ? ` on ${when}` : ' in 3 days'}. After that, the card you added is charged the ${tier} price each month, and nothing changes for you.`,
    change: (url) => `To change tier or cancel before then, open Manage billing: ${url}`,
    thanks: 'Thanks for trying it. I hope it’s been useful.',
  },
  payment: {
    subject: 'Your membership payment didn’t go through',
    didnt: 'Your latest membership payment didn’t go through. Stripe will try the card again on its own.',
    keep: (until, url) => `You keep everything${until ? ` until ${until}` : ' for now'}. To update your card, open Manage billing: ${url}`,
    after: 'If it isn’t sorted by then, your account moves to the free Community level. Nothing is deleted, and you can upgrade again any time.',
  },
  lab: {
    receivedAgainSubject: 'Your updated Indie Film Lab application is in',
    receivedAgainThanks: 'Thanks for sending the extra details. Your application is back with me, and I’ll email you again once I’ve decided.',
    seeWhere: (url) => `You can see where it stands at any time: ${url}`,
    receivedSubject: 'We got your Indie Film Lab application',
    receivedThanks: 'Thanks for applying to Indie Film Lab. Your application is in, and I read every one myself.',
    receivedNotYet: 'Sending it doesn’t open the Lab yet. I’ll email you again once I’ve made a decision, or if I need to know a little more.',
    receivedMeantime: 'In the meantime, the rest of the Collective is open to you.',
    infoSubject: 'A question about your Indie Film Lab application',
    infoThanks: 'Thanks for applying to Indie Film Lab. Before I decide, I’d like to know a little more:',
    infoAdd: (url) => `You can add it to your application here: ${url}`,
    infoOnce: 'Once you send it again, it comes straight back to me.',
    approvedSubject: 'You’re in: welcome to Indie Film Lab',
    approvedNews: 'Good news: I’ve approved your application, and Indie Film Lab is open to you now.',
    approvedIn: (url) => `Come on in: ${url}`,
    approvedFind: 'You’ll find the Lab’s discussions, workshops, monthly challenges and Rough Cuts screenings there. Say hello when you arrive.',
    endedSubject: 'Your Indie Film Lab access has changed',
    endedNote: 'I’m writing to let you know that your access to Indie Film Lab has ended.',
    stillMember: 'You’re still a full member of the Indie Film Collective, with all of its Spaces and events.',
    declinedSubject: 'About your Indie Film Lab application',
    declinedThanks: 'Thank you for applying to Indie Film Lab and for telling me about your work. I’m not able to offer you a place this time.',
    stillMemberHope: 'You’re still a full member of the Indie Film Collective, with all of its Spaces and events, and I hope to see you there.',
  },
};

const es: EmailWords = {
  locale: 'es',
  hi: (name) => (name ? `Hola, ${name}:` : 'Hola:'),
  tierNames: { storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator', talent_creator: 'Collective+ Talent & Creator', studio: 'Studio' },
  membershipWord: 'membresía',
  signOff: 'Joseph Eulo\nIndie Film Lab',
  footer: 'Recibes este correo porque solicitaste unirte a Indie Film Lab. Los correos sobre tu solicitud siempre se envían; no se pueden desactivar.',
  membershipSignOff: 'Joseph Eulo\nIndie Film Collective',
  membershipFooter: 'Recibes este correo porque tienes una membresía de pago en el Indie Film Collective. Los correos de facturación siempre se envían.',
  inviteFooter: 'Recibes este correo porque el fundador del Indie Film Collective te agregó como miembro. Si no lo esperabas, puedes ignorar este correo.',
  teamSignOff: 'Indie Film Collective',
  teamFooter: 'Recibes este correo porque formas parte del equipo de soporte del Indie Film Collective.',
  digestFooter: 'Recibes este correo porque tu resumen por correo está configurado como semanal. Cámbialo en Configuración, Notificaciones.',
  guideFooter: 'Este correo lo escribió el guía de la comunidad del Collective, que es una IA, no una persona. Lo recibes porque “Dejar que el guía me escriba” está activado en Configuración, Guía de la comunidad.',
  guideFooterNoTag: 'Este correo es del guía de la comunidad del Collective. Lo recibes porque “Dejar que el guía me escriba” está activado en Configuración, Guía de la comunidad.',
  unsubscribeInOneClick: (url) => `Date de baja con un clic: ${url}`,
  guide: {
    defaultName: 'Guía de la comunidad',
    aiTag: ' (IA)',
    signOffLine: 'Guía de la comunidad del Indie Film Collective',
    subjectWelcome: 'Te damos la bienvenida al Indie Film Collective',
    subjectCheckin: 'Te extrañamos en el Indie Film Collective',
    subjectNote: 'Una nota del Indie Film Collective',
    community: (url) => `La comunidad: ${url}`,
  },
  invite: {
    subject: 'Te invitamos al Indie Film Collective',
    subjectAgain: 'Tu invitación al Indie Film Collective (enviada de nuevo)',
    defaultInviter: 'Joseph Eulo',
    added: (inviter) => `${inviter} te agregó al Indie Film Collective, una comunidad de cineastas independientes. Tu perfil ya está listo.`,
    choose: (url) => `Elige tu contraseña aquí: ${url}`,
    once: 'Este enlace funciona una sola vez y durante 7 días. Nadie más ve ni elige tu contraseña.',
  },
  bug: {
    subject: (reporter) => `Informe de error de ${reporter || 'un miembro'}`,
    reported: (reporter, where) => `${reporter || 'Un miembro'} informó de un problema${where ? ` (dónde: ${where})` : ''}:`,
    see: (url) => `Míralo en Admin, Soporte: ${url}`,
  },
  digest: {
    subject: 'Esta semana en el Indie Film Collective',
    intro: 'Esto es lo que quizá te perdiste esta semana.',
    topPosts: 'Publicaciones destacadas',
    comingUp: 'Próximamente',
    rsvp: (url) => `Confirma tu asistencia en la página de Eventos: ${url}`,
    discover: (url) => `Mira todo lo nuevo en Descubrir: ${url}`,
  },
  support: {
    subject: (member) => `${member || 'Un miembro'} quiere hablar con una persona en Soporte`,
    waiting: (member, subject) => `${member || 'Un miembro'} espera que una persona responda en su chat de Soporte${subject ? ` sobre “${subject}”` : ''}.`,
    reply: (url) => `Responde en Admin, Soporte: ${url}`,
  },
  health: {
    subject: 'El sitio de la comunidad necesita una revisión',
    found: 'La revisión diaria encontró:',
    see: (url) => `Mira Admin, Estado: ${url}`,
  },
  trial: {
    subject: 'Tu prueba gratuita termina en 3 días',
    ends: (tier, when) => `Tu prueba gratuita de ${tier} termina${when ? ` el ${when}` : ' en 3 días'}. Después, se cobrará cada mes el precio de ${tier} a la tarjeta que agregaste, y para ti no cambia nada.`,
    change: (url) => `Para cambiar de nivel o cancelar antes, abre Administrar facturación: ${url}`,
    thanks: 'Gracias por probarlo. Espero que te haya sido útil.',
  },
  payment: {
    subject: 'El pago de tu membresía no se completó',
    didnt: 'El último pago de tu membresía no se completó. Stripe volverá a intentar el cobro a la tarjeta por su cuenta.',
    keep: (until, url) => `Conservas todo${until ? ` hasta el ${until}` : ' por ahora'}. Para actualizar tu tarjeta, abre Administrar facturación: ${url}`,
    after: 'Si no se resuelve para entonces, tu cuenta pasará al nivel gratuito Comunidad. No se borra nada y puedes volver a mejorar tu plan cuando quieras.',
  },
  lab: {
    receivedAgainSubject: 'Recibimos tu solicitud actualizada a Indie Film Lab',
    receivedAgainThanks: 'Gracias por enviar los detalles adicionales. Tu solicitud vuelve a estar conmigo y te escribiré de nuevo cuando haya decidido.',
    seeWhere: (url) => `Puedes ver en qué punto está cuando quieras: ${url}`,
    receivedSubject: 'Recibimos tu solicitud a Indie Film Lab',
    receivedThanks: 'Gracias por solicitar unirte a Indie Film Lab. Tu solicitud ya está aquí y leo cada una personalmente.',
    receivedNotYet: 'Enviarla todavía no abre el Lab. Te escribiré de nuevo cuando haya tomado una decisión, o si necesito saber un poco más.',
    receivedMeantime: 'Mientras tanto, el resto del Collective está abierto para ti.',
    infoSubject: 'Una pregunta sobre tu solicitud a Indie Film Lab',
    infoThanks: 'Gracias por solicitar unirte a Indie Film Lab. Antes de decidir, me gustaría saber un poco más:',
    infoAdd: (url) => `Puedes agregarlo a tu solicitud aquí: ${url}`,
    infoOnce: 'En cuanto la envíes de nuevo, vuelve directamente a mí.',
    approvedSubject: 'Ya estás dentro: te damos la bienvenida a Indie Film Lab',
    approvedNews: 'Buenas noticias: he aprobado tu solicitud e Indie Film Lab ya está abierto para ti.',
    approvedIn: (url) => `Pasa: ${url}`,
    approvedFind: 'Allí encontrarás los debates, talleres, retos mensuales y proyecciones de Rough Cuts del Lab. Saluda cuando llegues.',
    endedSubject: 'Tu acceso a Indie Film Lab ha cambiado',
    endedNote: 'Te escribo para avisarte de que tu acceso a Indie Film Lab ha terminado.',
    stillMember: 'Sigues siendo miembro de pleno derecho del Indie Film Collective, con todos sus Espacios y eventos.',
    declinedSubject: 'Sobre tu solicitud a Indie Film Lab',
    declinedThanks: 'Gracias por solicitar unirte a Indie Film Lab y por contarme sobre tu trabajo. Esta vez no puedo ofrecerte un lugar.',
    stillMemberHope: 'Sigues siendo miembro de pleno derecho del Indie Film Collective, con todos sus Espacios y eventos, y espero verte allí.',
  },
};

const fr: EmailWords = {
  locale: 'fr-FR',
  hi: (name) => (name ? `Bonjour ${name},` : 'Bonjour,'),
  tierNames: { storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator', talent_creator: 'Collective+ Talent & Creator', studio: 'Studio' },
  membershipWord: 'abonnement',
  signOff: 'Joseph Eulo\nIndie Film Lab',
  footer: 'Vous recevez ce message parce que vous avez postulé à Indie Film Lab. Les e-mails concernant votre candidature sont toujours envoyés ; ils ne peuvent pas être désactivés.',
  membershipSignOff: 'Joseph Eulo\nIndie Film Collective',
  membershipFooter: 'Vous recevez ce message parce que vous avez un abonnement payant à l’Indie Film Collective. Les e-mails de facturation sont toujours envoyés.',
  inviteFooter: 'Vous recevez ce message parce que le fondateur de l’Indie Film Collective vous a ajouté comme membre. Si vous ne vous y attendiez pas, vous pouvez ignorer cet e-mail.',
  teamSignOff: 'Indie Film Collective',
  teamFooter: 'Vous recevez ce message parce que vous faites partie de l’équipe d’assistance de l’Indie Film Collective.',
  digestFooter: 'Vous recevez ce message parce que votre résumé par e-mail est réglé sur Hebdomadaire. Modifiez-le dans Paramètres, Notifications.',
  guideFooter: 'Cet e-mail a été écrit par le guide de la communauté du Collective, une IA, et non par une personne. Vous le recevez parce que « Autoriser le guide à m’écrire » est activé dans Paramètres, Guide de la communauté.',
  guideFooterNoTag: 'Cet e-mail vient du guide de la communauté du Collective. Vous le recevez parce que « Autoriser le guide à m’écrire » est activé dans Paramètres, Guide de la communauté.',
  unsubscribeInOneClick: (url) => `Se désabonner en un clic : ${url}`,
  guide: {
    defaultName: 'Guide de la communauté',
    aiTag: ' (IA)',
    signOffLine: 'Le guide de la communauté de l’Indie Film Collective',
    subjectWelcome: 'Bienvenue à l’Indie Film Collective',
    subjectCheckin: 'Vous nous avez manqué à l’Indie Film Collective',
    subjectNote: 'Un mot de l’Indie Film Collective',
    community: (url) => `La communauté : ${url}`,
  },
  invite: {
    subject: 'Vous êtes invité à rejoindre l’Indie Film Collective',
    subjectAgain: 'Votre invitation à l’Indie Film Collective (renvoyée)',
    defaultInviter: 'Joseph Eulo',
    added: (inviter) => `${inviter} vous a ajouté à l’Indie Film Collective, une communauté de cinéastes indépendants. Votre profil vous attend.`,
    choose: (url) => `Choisissez votre mot de passe ici : ${url}`,
    once: 'Ce lien ne fonctionne qu’une fois et pendant 7 jours. Personne d’autre ne voit ni ne choisit votre mot de passe.',
  },
  bug: {
    subject: (reporter) => `Signalement de bug de ${reporter || 'un membre'}`,
    reported: (reporter, where) => `${reporter || 'Un membre'} a signalé un problème${where ? ` (où : ${where})` : ''} :`,
    see: (url) => `Voir dans Admin, Assistance : ${url}`,
  },
  digest: {
    subject: 'Cette semaine à l’Indie Film Collective',
    intro: 'Voici ce que vous avez peut-être manqué cette semaine.',
    topPosts: 'Publications à la une',
    comingUp: 'À venir',
    rsvp: (url) => `Répondez sur la page Événements : ${url}`,
    discover: (url) => `Toutes les nouveautés sur Découvrir : ${url}`,
  },
  support: {
    subject: (member) => `${member || 'Un membre'} souhaite parler à une personne dans l’Assistance`,
    waiting: (member, subject) => `${member || 'Un membre'} attend qu’une personne réponde dans son chat d’assistance${subject ? ` au sujet de « ${subject} »` : ''}.`,
    reply: (url) => `Répondre dans Admin, Assistance : ${url}`,
  },
  health: {
    subject: 'Le site de la communauté a besoin d’un coup d’œil',
    found: 'La vérification quotidienne a trouvé :',
    see: (url) => `Voir Admin, État : ${url}`,
  },
  trial: {
    subject: 'Votre essai gratuit se termine dans 3 jours',
    ends: (tier, when) => `Votre essai gratuit ${tier} se termine${when ? ` le ${when}` : ' dans 3 jours'}. Ensuite, la carte que vous avez ajoutée sera débitée du prix ${tier} chaque mois, et rien ne change pour vous.`,
    change: (url) => `Pour changer de formule ou annuler d’ici là, ouvrez Gérer la facturation : ${url}`,
    thanks: 'Merci de l’avoir essayé. J’espère qu’il vous a été utile.',
  },
  payment: {
    subject: 'Le paiement de votre abonnement n’a pas abouti',
    didnt: 'Le dernier paiement de votre abonnement n’a pas abouti. Stripe réessaiera automatiquement la carte.',
    keep: (until, url) => `Vous conservez tout${until ? ` jusqu’au ${until}` : ' pour le moment'}. Pour mettre à jour votre carte, ouvrez Gérer la facturation : ${url}`,
    after: 'Si ce n’est pas réglé d’ici là, votre compte passera à la formule gratuite Communauté. Rien n’est supprimé, et vous pourrez reprendre une formule supérieure à tout moment.',
  },
  lab: {
    receivedAgainSubject: 'Votre candidature mise à jour à Indie Film Lab est bien arrivée',
    receivedAgainThanks: 'Merci pour ces précisions. Votre candidature m’est revenue, et je vous écrirai de nouveau dès que j’aurai pris ma décision.',
    seeWhere: (url) => `Vous pouvez voir où elle en est à tout moment : ${url}`,
    receivedSubject: 'Nous avons bien reçu votre candidature à Indie Film Lab',
    receivedThanks: 'Merci d’avoir postulé à Indie Film Lab. Votre candidature est bien arrivée, et je les lis toutes moi-même.',
    receivedNotYet: 'L’envoyer n’ouvre pas encore le Lab. Je vous écrirai de nouveau dès que j’aurai pris une décision, ou si j’ai besoin d’en savoir un peu plus.',
    receivedMeantime: 'En attendant, le reste du Collective vous est ouvert.',
    infoSubject: 'Une question sur votre candidature à Indie Film Lab',
    infoThanks: 'Merci d’avoir postulé à Indie Film Lab. Avant de décider, j’aimerais en savoir un peu plus :',
    infoAdd: (url) => `Vous pouvez l’ajouter à votre candidature ici : ${url}`,
    infoOnce: 'Dès que vous la renverrez, elle me reviendra directement.',
    approvedSubject: 'C’est bon : bienvenue à Indie Film Lab',
    approvedNews: 'Bonne nouvelle : j’ai accepté votre candidature, et Indie Film Lab vous est désormais ouvert.',
    approvedIn: (url) => `Entrez : ${url}`,
    approvedFind: 'Vous y trouverez les discussions, ateliers, défis mensuels et projections Rough Cuts du Lab. Venez dire bonjour en arrivant.',
    endedSubject: 'Votre accès à Indie Film Lab a changé',
    endedNote: 'Je vous écris pour vous informer que votre accès à Indie Film Lab a pris fin.',
    stillMember: 'Vous restez membre à part entière de l’Indie Film Collective, avec tous ses Espaces et événements.',
    declinedSubject: 'À propos de votre candidature à Indie Film Lab',
    declinedThanks: 'Merci d’avoir postulé à Indie Film Lab et de m’avoir présenté votre travail. Je ne peux pas vous proposer de place cette fois-ci.',
    stillMemberHope: 'Vous restez membre à part entière de l’Indie Film Collective, avec tous ses Espaces et événements, et j’espère vous y voir.',
  },
};

const pt: EmailWords = {
  locale: 'pt-BR',
  hi: (name) => (name ? `Olá, ${name},` : 'Olá,'),
  tierNames: { storyteller: 'Collective+ Emerging', talent: 'Collective+ Talent', filmmaker: 'Collective+ Creator', talent_creator: 'Collective+ Talent & Creator', studio: 'Studio' },
  membershipWord: 'assinatura',
  signOff: 'Joseph Eulo\nIndie Film Lab',
  footer: 'Você está recebendo este e-mail porque se candidatou ao Indie Film Lab. Os e-mails sobre a sua candidatura são sempre enviados; não é possível desativá-los.',
  membershipSignOff: 'Joseph Eulo\nIndie Film Collective',
  membershipFooter: 'Você está recebendo este e-mail porque tem uma assinatura paga do Indie Film Collective. Os e-mails de cobrança são sempre enviados.',
  inviteFooter: 'Você está recebendo este e-mail porque o fundador do Indie Film Collective adicionou você como membro. Se não estava esperando, pode ignorar este e-mail.',
  teamSignOff: 'Indie Film Collective',
  teamFooter: 'Você está recebendo este e-mail porque faz parte da equipe de suporte do Indie Film Collective.',
  digestFooter: 'Você está recebendo este e-mail porque o seu resumo por e-mail está definido como semanal. Altere em Configurações, Notificações.',
  guideFooter: 'Este e-mail foi escrito pelo guia da comunidade do Collective, que é uma IA, não uma pessoa. Você está recebendo porque “Deixar o guia me enviar e-mails” está ativado em Configurações, Guia da comunidade.',
  guideFooterNoTag: 'Este e-mail é do guia da comunidade do Collective. Você está recebendo porque “Deixar o guia me enviar e-mails” está ativado em Configurações, Guia da comunidade.',
  unsubscribeInOneClick: (url) => `Cancele a inscrição com um clique: ${url}`,
  guide: {
    defaultName: 'Guia da comunidade',
    aiTag: ' (IA)',
    signOffLine: 'Guia da comunidade do Indie Film Collective',
    subjectWelcome: 'Boas-vindas ao Indie Film Collective',
    subjectCheckin: 'Sentimos sua falta no Indie Film Collective',
    subjectNote: 'Um recado do Indie Film Collective',
    community: (url) => `A comunidade: ${url}`,
  },
  invite: {
    subject: 'Você foi convidado para o Indie Film Collective',
    subjectAgain: 'Seu convite para o Indie Film Collective (enviado de novo)',
    defaultInviter: 'Joseph Eulo',
    added: (inviter) => `${inviter} adicionou você ao Indie Film Collective, uma comunidade de cineastas independentes. Seu perfil já está pronto.`,
    choose: (url) => `Escolha sua senha aqui: ${url}`,
    once: 'Este link funciona uma única vez e por 7 dias. Ninguém mais vê ou define a sua senha.',
  },
  bug: {
    subject: (reporter) => `Relato de erro de ${reporter || 'um membro'}`,
    reported: (reporter, where) => `${reporter || 'Um membro'} relatou um problema${where ? ` (onde: ${where})` : ''}:`,
    see: (url) => `Veja em Admin, Suporte: ${url}`,
  },
  digest: {
    subject: 'Esta semana no Indie Film Collective',
    intro: 'Veja o que você pode ter perdido esta semana.',
    topPosts: 'Publicações em destaque',
    comingUp: 'Em breve',
    rsvp: (url) => `Confirme presença na página de Eventos: ${url}`,
    discover: (url) => `Veja todas as novidades em Descobrir: ${url}`,
  },
  support: {
    subject: (member) => `${member || 'Um membro'} quer falar com uma pessoa no Suporte`,
    waiting: (member, subject) => `${member || 'Um membro'} está esperando uma pessoa responder no chat de Suporte${subject ? ` sobre “${subject}”` : ''}.`,
    reply: (url) => `Responda em Admin, Suporte: ${url}`,
  },
  health: {
    subject: 'O site da comunidade precisa de atenção',
    found: 'A verificação diária encontrou:',
    see: (url) => `Veja Admin, Saúde: ${url}`,
  },
  trial: {
    subject: 'Seu teste grátis termina em 3 dias',
    ends: (tier, when) => `Seu teste grátis do ${tier} termina${when ? ` em ${when}` : ' em 3 dias'}. Depois disso, o cartão que você adicionou será cobrado pelo preço do ${tier} todo mês, e nada muda para você.`,
    change: (url) => `Para mudar de plano ou cancelar antes disso, abra Gerenciar cobrança: ${url}`,
    thanks: 'Obrigado por experimentar. Espero que tenha sido útil.',
  },
  payment: {
    subject: 'O pagamento da sua assinatura não foi concluído',
    didnt: 'O último pagamento da sua assinatura não foi concluído. A Stripe vai tentar cobrar o cartão de novo automaticamente.',
    keep: (until, url) => `Você mantém tudo${until ? ` até ${until}` : ' por enquanto'}. Para atualizar seu cartão, abra Gerenciar cobrança: ${url}`,
    after: 'Se não for resolvido até lá, sua conta passa para o plano gratuito Comunidade. Nada é apagado, e você pode fazer upgrade de novo quando quiser.',
  },
  lab: {
    receivedAgainSubject: 'Recebemos sua candidatura atualizada ao Indie Film Lab',
    receivedAgainThanks: 'Obrigado por enviar os detalhes extras. Sua candidatura voltou para mim, e vou escrever de novo assim que eu decidir.',
    seeWhere: (url) => `Você pode ver em que pé ela está a qualquer momento: ${url}`,
    receivedSubject: 'Recebemos sua candidatura ao Indie Film Lab',
    receivedThanks: 'Obrigado por se candidatar ao Indie Film Lab. Sua candidatura chegou, e eu mesmo leio cada uma.',
    receivedNotYet: 'Enviá-la ainda não abre o Lab. Vou escrever de novo assim que tomar uma decisão, ou se precisar saber um pouco mais.',
    receivedMeantime: 'Enquanto isso, o resto do Collective está aberto para você.',
    infoSubject: 'Uma pergunta sobre sua candidatura ao Indie Film Lab',
    infoThanks: 'Obrigado por se candidatar ao Indie Film Lab. Antes de decidir, gostaria de saber um pouco mais:',
    infoAdd: (url) => `Você pode acrescentar isso à sua candidatura aqui: ${url}`,
    infoOnce: 'Assim que você enviar de novo, ela volta direto para mim.',
    approvedSubject: 'Você entrou: boas-vindas ao Indie Film Lab',
    approvedNews: 'Boa notícia: aprovei sua candidatura, e o Indie Film Lab já está aberto para você.',
    approvedIn: (url) => `Pode entrar: ${url}`,
    approvedFind: 'Lá você encontra as discussões, oficinas, desafios mensais e sessões do Rough Cuts do Lab. Diga olá quando chegar.',
    endedSubject: 'Seu acesso ao Indie Film Lab mudou',
    endedNote: 'Estou escrevendo para avisar que o seu acesso ao Indie Film Lab terminou.',
    stillMember: 'Você continua sendo membro pleno do Indie Film Collective, com todos os seus Espaços e eventos.',
    declinedSubject: 'Sobre sua candidatura ao Indie Film Lab',
    declinedThanks: 'Obrigado por se candidatar ao Indie Film Lab e por me contar sobre o seu trabalho. Desta vez não posso oferecer uma vaga.',
    stillMemberHope: 'Você continua sendo membro pleno do Indie Film Collective, com todos os seus Espaços e eventos, e espero ver você lá.',
  },
};

const WORDS: Record<EmailLang, EmailWords> = { en, es, fr, pt };

/** The words for a recipient's language (English when it's unknown or missing). */
export function emailWords(lang: string | null | undefined): EmailWords {
  return WORDS[emailLang(lang)];
}
