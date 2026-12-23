/** What the call window and the window for leaving a message after it (MSG-007) share: their place, shape and camera. */

/** A phone or a tablet, by its main input: a sideways tablet is as wide as a laptop, and a touchscreen laptop is a computer. */
const isHandheld = () => typeof window.matchMedia === 'function' && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
/** A computer's camera is asked for 16:9, never required to have it, so no camera is refused. A phone's keeps its own shape. */
export const cameraShape = (): MediaTrackConstraints => (isHandheld() ? {} : { aspectRatio: { ideal: 16 / 9 } });

/**
 * The video window on a computer is 16:9 (owner, Dec 22, 2026: "can you make the video call window 16:9 ?"): 800 px wide
 * where there is room, else as large as the screen allows either way. Phones and tablets keep the upright window (owner:
 * "leave it portrait on slate and movile"), sideways too, narrowed to keep its shape when the screen is short. Its place is
 * the middle of the screen, until it is moved. In a very narrow browser window 16:9 is too short for several people or for the
 * list of members to add, so then it is at least --call-least high. While somebody shares their screen --call-max makes it larger.
 */
export const VIDEO_WINDOW = `@container inset-0 m-auto h-[var(--call-h)] w-[var(--call-w)] rounded-2xl border border-line
  [--call-w:min(var(--call-max,50rem),calc(100vw-1.5rem),calc((100dvh-2rem)*16/9))] [--call-h:max(calc(var(--call-w)*9/16),min(var(--call-least),calc(100dvh-2rem)))]
  handheld:[--call-h:min(34rem,calc(100dvh-2rem))] handheld:[--call-w:min(22rem,calc(100vw-1.5rem),calc(var(--call-h)*22/34))]`;

/** A voice window stays out of the way, at the bottom. */
export const VOICE_WINDOW = 'inset-x-0 bottom-0 h-[min(34rem,100dvh)] sm:inset-x-auto sm:bottom-5 sm:right-24 sm:h-[min(30rem,calc(100dvh-2.5rem))] sm:w-[22rem] sm:rounded-2xl sm:border sm:border-line';
