/**
 * The Studio layout's photos (Joey, 2026-11-15: "I want to use the photos in the mock up"). Cut from Joey's own
 * mockups, cleaned of the mockup text and enlarged. They are the defaults; a Super Admin can replace any of them
 * (see useStudioPhoto). No member's face from the mockups is used for a member.
 */
import casting_1 from '@/assets/studio/casting-1.webp';
import casting_2 from '@/assets/studio/casting-2.webp';
import category_chair from '@/assets/studio/category-chair.webp';
import discover_header from '@/assets/studio/discover-header.webp';
import event_1 from '@/assets/studio/event-1.webp';
import event_2 from '@/assets/studio/event-2.webp';
import event_3 from '@/assets/studio/event-3.webp';
import event_4 from '@/assets/studio/event-4.webp';
import event_5 from '@/assets/studio/event-5.webp';
import event_6 from '@/assets/studio/event-6.webp';
import event_feature from '@/assets/studio/event-feature.webp';
import featured_casting from '@/assets/studio/featured-casting.webp';
import featured_event from '@/assets/studio/featured-event.webp';
import featured_project from '@/assets/studio/featured-project.webp';
import featured_space from '@/assets/studio/featured-space.webp';
import events_header from '@/assets/studio/events-header.webp';
import home_hero from '@/assets/studio/home-hero.webp';
import host_card from '@/assets/studio/host-card.webp';
import lab_card from '@/assets/studio/lab-card.webp';
import lab_card_wide from '@/assets/studio/lab-card-wide.webp';
import learning_1 from '@/assets/studio/learning-1.webp';
import learning_2 from '@/assets/studio/learning-2.webp';
import lounge_header from '@/assets/studio/lounge-header.webp';
import members_header from '@/assets/studio/members-header.webp';
import spaces_header from '@/assets/studio/spaces-header.webp';
import projects_header from '@/assets/studio/projects-header.webp';
import events_header_v2 from '@/assets/studio/events-header-v2.webp';
import profile_cover from '@/assets/studio/profile-cover.webp';
import project_a from '@/assets/studio/project-a.webp';
import project_b from '@/assets/studio/project-b.webp';
import project_c from '@/assets/studio/project-c.webp';
import project_d from '@/assets/studio/project-d.webp';
import project_e from '@/assets/studio/project-e.webp';
import project_f from '@/assets/studio/project-f.webp';
import project_g from '@/assets/studio/project-g.webp';
import project_feature from '@/assets/studio/project-feature.webp';
import space_lounge from '@/assets/studio/space-lounge.webp';
import space_post from '@/assets/studio/space-post.webp';
import space_writers from '@/assets/studio/space-writers.webp';
import tile_events from '@/assets/studio/tile-events.webp';
import tile_lab from '@/assets/studio/tile-lab.webp';
import tile_lounge from '@/assets/studio/tile-lounge.webp';
import tile_projects from '@/assets/studio/tile-projects.webp';
import tile_roughcuts from '@/assets/studio/tile-roughcuts.webp';

export const STUDIO_PHOTOS = {
  'casting-1': { src: casting_1, alt: 'A woman in silhouette by the sea at sunset' },
  'casting-2': { src: casting_2, alt: 'A man in a misty blue light' },
  'discover-header': { src: discover_header, alt: 'A cinema camera lens in warm light', focusX: 100 },
  // Discover v2 (Joey's mockup, 2026-11-16): the Featured Right Now cards and the Browse by Category panels.
  'featured-project': { src: featured_project, alt: 'A man in silhouette on a foggy street at night' },
  'featured-event': { src: featured_event, alt: 'A cinema lens glowing in warm light' },
  'featured-space': { src: featured_space, alt: 'Typewriter keys lit in gold' },
  'featured-casting': { src: featured_casting, alt: 'A figure on a pier at sunset' },
  'category-actors': { src: casting_2, alt: 'A man in a misty blue light' },
  'category-above-the-line': { src: category_chair, alt: 'A director’s chair under a spotlight' },
  'category-below-the-line': { src: space_lounge, alt: 'A cinema camera in warm light' },
  'category-spaces': { src: space_writers, alt: 'Typewriter keys in warm light' },
  'category-projects': { src: tile_projects, alt: 'A small crew around a camera on set' },
  'category-events': { src: tile_events, alt: 'A crowd at an evening screening under string lights' },
  'category-casting': { src: casting_1, alt: 'A woman in silhouette by the sea at sunset' },
  'category-jobs': { src: project_b, alt: 'An editor in headphones in front of glowing monitors' },
  // Casting Calls and Job Board headers (Builder 2, 2026-11-16): photos from the mockups, replaceable by the Super Admin.
  'casting-header': { src: featured_casting, alt: 'A figure on a pier at sunset', focusX: 100 },
  'jobs-header': { src: tile_projects, alt: 'A small crew around a camera on set', focusX: 100 },
  'event-1': { src: event_1, alt: 'A city skyline at dusk' },
  'event-2': { src: event_2, alt: 'An empty screening room with red seats' },
  'event-3': { src: event_3, alt: 'A close view of a camera lens' },
  'event-4': { src: event_4, alt: 'A camera monitor in warm light' },
  'event-5': { src: event_5, alt: 'A camera operator in silhouette' },
  'event-6': { src: event_6, alt: 'An audience watching a big screen' },
  'event-feature': { src: event_feature, alt: 'An audience watching a film in a dark theatre' },
  'events-header': { src: events_header, alt: 'A director’s chair marked Indie Film Collective under stage lights', focusX: 100 },
  'home-hero': { src: home_hero, alt: 'A filmmaker behind a cinema camera at dusk, with a city skyline behind' },
  'host-card': { src: host_card, alt: 'A clapperboard' },
  'lab-card': { src: lab_card, alt: 'A director’s chair marked Indie Film Lab' },
  'lab-card-wide': { src: lab_card_wide, alt: 'A film light glowing in a dark studio' },
  'learning-1': { src: learning_1, alt: 'A clapperboard close up' },
  'learning-2': { src: learning_2, alt: 'An editing timeline' },
  'members-header': { src: members_header, alt: 'A camera operator in silhouette on a warm-lit set', focusX: 100 },
  'spaces-header': { src: spaces_header, alt: 'A director’s chair marked The Collective on a warm-lit set', focusX: 100 },
  'projects-header': { src: projects_header, alt: 'A camera monitor framing a lone figure on a warm-lit set', focusX: 100 },
  'events-header-v2': { src: events_header_v2, alt: 'An audience watching a film on a big screen', focusX: 70 },
  'lounge-header': { src: lounge_header, alt: 'A camera monitor and a director’s chair on a warm-lit set', focusX: 100 },
  'profile-cover': { src: profile_cover, alt: 'A film crew at work in a field at sunset' },
  'project-a': { src: project_a, alt: 'A figure under an elevated train at night' },
  'project-b': { src: project_b, alt: 'An editor in headphones in front of glowing monitors' },
  'project-c': { src: project_c, alt: 'Two figures in silhouette at sunset' },
  'project-d': { src: project_d, alt: 'A figure in a misty forest at night' },
  'project-e': { src: project_e, alt: 'A woman in headphones on a subway train' },
  'project-f': { src: project_f, alt: 'Figures in silhouette against a city skyline at dusk' },
  'project-g': { src: project_g, alt: 'Two people talking at sunset' },
  'project-feature': { src: project_feature, alt: 'A filmmaker looking out over a city at sunset' },
  'space-lounge': { src: space_lounge, alt: 'A cinema camera in warm light' },
  'space-post': { src: space_post, alt: 'Colour-grading monitors' },
  'space-writers': { src: space_writers, alt: 'Typewriter keys in warm light' },
  'tile-events': { src: tile_events, alt: 'A crowd at an evening screening under string lights' },
  'tile-lab': { src: tile_lab, alt: 'A screening room with an audience watching a film' },
  'tile-lounge': { src: tile_lounge, alt: 'A clapperboard in warm light' },
  'tile-projects': { src: tile_projects, alt: 'A small crew around a camera on set' },
  'tile-roughcuts': { src: tile_roughcuts, alt: 'An editing timeline on a monitor' },
} as const satisfies Record<string, { src: string; alt: string; focusX?: number }>;

export type StudioPhotoId = keyof typeof STUDIO_PHOTOS;

/** Pools for things that have no picture of their own yet, picked steadily by id so a card keeps its photo. */
export const PHOTO_POOLS = {
  event: ['event-1', 'event-2', 'event-3', 'event-4', 'event-5', 'event-6'],
  project: ['project-a', 'project-b', 'project-c', 'project-d', 'project-e', 'project-feature'],
  space: ['space-lounge', 'space-writers', 'space-post', 'tile-projects', 'tile-events'],
  casting: ['casting-1', 'casting-2'],
  learning: ['learning-1', 'learning-2', 'tile-lab'],
  // Discover's Active Projects rows (Joey's mockup, 2026-11-16).
  activeProject: ['project-f', 'project-g', 'project-a', 'project-c', 'project-d', 'project-e'],
} as const satisfies Record<string, readonly StudioPhotoId[]>;

export function poolPhoto(pool: keyof typeof PHOTO_POOLS, id: string): StudioPhotoId {
  const list = PHOTO_POOLS[pool];
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return list[h % list.length]!;
}
