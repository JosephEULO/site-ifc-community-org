/**
 * Preview only: three demo posts written in Spanish, Portuguese and French, with their translations, so the automatic
 * translation ("Translated from Spanish · See original") can be tried without the live translation service.
 * Not in the tests' seed data, and never on the live site (its posts are translated by Workers AI).
 */
import type { Post } from '../types';

type Lang = 'en' | 'es' | 'fr' | 'pt';
export const DEMO_TRANSLATIONS: Record<string, { from: Lang } & Partial<Record<Lang, string>>> = {
  'p-es-1': {
    from: 'es',
    en: 'Hi everyone! We\'re looking for a cinematographer for a short film we\'re shooting in Queens in January. Two days, small crew, lots of night exteriors. Is anyone free?',
    fr: 'Bonjour à tous ! Nous cherchons un chef opérateur pour un court métrage que nous tournons dans le Queens en janvier. Deux jours, petite équipe, beaucoup d’extérieurs de nuit. Quelqu’un est disponible ?',
    pt: 'Oi, pessoal! Procuramos um diretor de fotografia para uma curta-metragem que vamos filmar no Queens em janeiro. Dois dias, equipe pequena, muitas externas noturnas. Alguém está disponível?',
  },
  'p-pt-1': {
    from: 'pt',
    en: 'I finished the color grade on my documentary about the street vendors of Newark. Thanks to everyone who gave notes at the last Rough Cuts screening!',
    es: 'Terminé la corrección de color de mi documental sobre los vendedores ambulantes de Newark. ¡Gracias a todos los que dieron comentarios en la última proyección de Rough Cuts!',
    fr: 'J’ai terminé l’étalonnage de mon documentaire sur les vendeurs de rue de Newark. Merci à tous ceux qui ont donné leur avis lors de la dernière projection Rough Cuts !',
  },
  'p-fr-1': {
    from: 'fr',
    en: 'Does anyone have advice on recording clean sound in a small apartment? We shoot a dialogue scene next week and the street noise is a nightmare.',
    es: '¿Alguien tiene consejos para grabar sonido limpio en un departamento pequeño? Filmamos una escena de diálogo la próxima semana y el ruido de la calle es una pesadilla.',
    pt: 'Alguém tem dicas para gravar som limpo em um apartamento pequeno? Vamos filmar uma cena de diálogo na semana que vem e o barulho da rua é um pesadelo.',
  },
};

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

export function foreignDemoPosts(): Post[] {
  return [
    {
      id: 'p-es-1', authorId: 'm-rosa', visibility: { kind: 'public' }, createdAt: hoursAgo(2), reactions: { applause: 14, insight: 2, heart: 9 }, comments: [],
      body: '¡Hola a todos! Buscamos un director de fotografía para un cortometraje que vamos a rodar en Queens en enero. Dos días, equipo pequeño, muchos exteriores de noche. ¿Alguien está disponible?',
    },
    {
      id: 'p-pt-1', authorId: 'm-luis', visibility: { kind: 'public' }, createdAt: hoursAgo(4), reactions: { applause: 22, insight: 3, heart: 17 }, comments: [],
      body: 'Terminei a correção de cor do meu documentário sobre os vendedores ambulantes de Newark. Obrigado a todos que deram notas na última sessão do Rough Cuts!',
    },
    {
      id: 'p-fr-1', authorId: 'm-amara', visibility: { kind: 'public' }, createdAt: hoursAgo(7), reactions: { applause: 5, insight: 11, heart: 4 }, comments: [],
      body: 'Quelqu’un a des conseils pour enregistrer un son propre dans un petit appartement ? Nous tournons une scène de dialogue la semaine prochaine et le bruit de la rue est un cauchemar.',
    },
  ];
}
