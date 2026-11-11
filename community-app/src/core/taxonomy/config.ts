/**
 * Professional profile taxonomy (doc 02, "Professional profile categories and role selection").
 * Categories organize presentation only: they are not membership tiers and never affect Lab access.
 *
 * This is configuration, not UI code. To add a discipline, add entries here (later: the admin
 * taxonomy editor). Screens read from these lists and need no changes.
 * DRAFT role list approved as a starting point on 2026-11-11; Joey may edit it.
 */

export interface ProfileCategory {
  id: string;
  label: string;
  description: string;
  /** CSS color token used for the category accent. */
  accentVar: string;
  order: number;
  active: boolean;
}

export interface ProfessionalRole {
  id: string;
  label: string;
  categoryId: string;
  aliases: string[];
  /** Portfolio section ids this role exposes (milestone 2). */
  portfolioSections: string[];
  active: boolean;
}

export const categories: ProfileCategory[] = [
  { id: 'actor', label: 'Actor', description: 'Performers on screen, stage and mic.', accentVar: '--color-cat-actor', order: 1, active: true },
  { id: 'artist', label: 'Artist', description: 'Writers, composers, designers and visual artists.', accentVar: '--color-cat-artist', order: 2, active: true },
  { id: 'filmmaker', label: 'Filmmaker', description: 'Directors, producers and production crew.', accentVar: '--color-cat-filmmaker', order: 3, active: true },
];

const r = (id: string, label: string, categoryId: string, portfolioSections: string[], aliases: string[] = []): ProfessionalRole => ({
  id, label, categoryId, portfolioSections, aliases, active: true,
});

export const roles: ProfessionalRole[] = [
  // Actor
  r('actor', 'Actor', 'actor', ['headshots', 'acting-reel', 'acting-credits', 'special-skills'], ['performer', 'actress']),
  r('voice-actor', 'Voice Actor', 'actor', ['audio-samples', 'acting-credits', 'special-skills'], ['voiceover', 'vo']),
  r('stunt-performer', 'Stunt Performer', 'actor', ['headshots', 'acting-reel', 'special-skills'], ['stunts']),
  r('dancer', 'Dancer or Movement Artist', 'actor', ['headshots', 'acting-reel', 'special-skills'], ['choreography', 'movement']),
  r('host', 'Host or Presenter', 'actor', ['headshots', 'acting-reel'], ['presenter', 'mc']),
  r('background', 'Background Performer', 'actor', ['headshots'], ['extra']),
  // Artist
  r('screenwriter', 'Screenwriter', 'artist', ['writing-samples', 'filmography'], ['writer', 'scriptwriter']),
  r('writer', 'Writer', 'artist', ['writing-samples'], ['author', 'playwright']),
  r('composer', 'Composer', 'artist', ['audio-samples', 'production-credits'], ['score', 'music']),
  r('musician', 'Musician', 'artist', ['audio-samples'], ['music']),
  r('photographer', 'Photographer', 'artist', ['gallery', 'equipment'], ['stills', 'photography']),
  r('illustrator', 'Illustrator or Storyboard Artist', 'artist', ['gallery'], ['storyboards']),
  r('animator', 'Animator', 'artist', ['demo-reel', 'gallery'], ['animation', 'motion graphics']),
  r('makeup-artist', 'Makeup Artist', 'artist', ['gallery', 'production-credits'], ['mua', 'sfx makeup']),
  r('costume-designer', 'Costume Designer', 'artist', ['gallery', 'production-credits'], ['wardrobe']),
  r('production-designer', 'Production Designer', 'artist', ['gallery', 'production-credits'], ['art director', 'set design']),
  // Filmmaker
  r('director', 'Director', 'filmmaker', ['filmography', 'demo-reel'], ['filmmaker']),
  r('producer', 'Producer', 'filmmaker', ['filmography', 'production-credits'], ['line producer', 'ep']),
  r('cinematographer', 'Cinematographer', 'filmmaker', ['demo-reel', 'production-credits', 'equipment'], ['dp', 'dop', 'camera']),
  r('editor', 'Editor', 'filmmaker', ['demo-reel', 'production-credits'], ['post', 'cutter']),
  r('sound', 'Sound Designer or Mixer', 'filmmaker', ['audio-samples', 'production-credits', 'equipment'], ['audio', 'boom', 'mixer']),
  r('colorist', 'Colorist', 'filmmaker', ['demo-reel', 'production-credits'], ['color grade']),
  r('gaffer', 'Gaffer', 'filmmaker', ['production-credits', 'equipment'], ['lighting', 'grip']),
  r('assistant-director', 'Assistant Director', 'filmmaker', ['production-credits'], ['ad', '1st ad']),
  r('production-manager', 'Production Manager', 'filmmaker', ['production-credits'], ['upm', 'coordinator']),
  r('vfx-artist', 'VFX Artist', 'filmmaker', ['demo-reel', 'production-credits'], ['visual effects', 'compositor']),
];

export const MAX_ROLES = 3;

/** Portfolio section definitions. Field lists are filled in during milestone 2. */
export interface PortfolioSectionDef {
  id: string;
  label: string;
  description: string;
}

export const portfolioSections: PortfolioSectionDef[] = [
  { id: 'headshots', label: 'Headshots', description: 'Current headshots with photographer credit.' },
  { id: 'acting-reel', label: 'Acting reel', description: 'A reel with captions and a still.' },
  { id: 'acting-credits', label: 'Acting credits', description: 'Production, role, director and year.' },
  { id: 'special-skills', label: 'Special skills', description: 'Accents, languages, combat, instruments.' },
  { id: 'filmography', label: 'Filmography', description: 'Titles, years, roles and festivals.' },
  { id: 'production-credits', label: 'Production credits', description: 'Title, department, position and year.' },
  { id: 'demo-reel', label: 'Demo reel', description: 'A craft reel for crew and post roles.' },
  { id: 'writing-samples', label: 'Writing samples', description: 'Title, logline, format and page count.' },
  { id: 'audio-samples', label: 'Audio samples', description: 'Tracks, voice samples or mixes.' },
  { id: 'gallery', label: 'Gallery', description: 'Images with captions.' },
  { id: 'equipment', label: 'Equipment', description: 'Gear you own or bring to set.' },
];
