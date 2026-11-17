/**
 * The front site's sign-up card through the onboarding-signup server function (file 67, Governor M2). Turns the posted
 * JSON into the database call's arguments; the database checks every field.
 */
export interface CardArgs {
  email: string | null; first_name: string | null; last_name: string | null; role: string | null; role_other: string | null;
  country: string | null; state: string | null; city: string | null; work_link: string | null; why_joining: string[];
}
const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 400) : null);

export function readCard(body: unknown): CardArgs {
  const b = (body ?? {}) as Record<string, unknown>;
  return {
    email: text(b.email), first_name: text(b.first_name), last_name: text(b.last_name), role: text(b.role),
    role_other: text(b.role_other), country: text(b.country), state: text(b.state), city: text(b.city), work_link: text(b.work_link),
    why_joining: Array.isArray(b.why_joining) ? b.why_joining.filter((w): w is string => typeof w === 'string').slice(0, 10).map((w) => w.slice(0, 40)) : [],
  };
}

/** The addresses allowed to post the card: the app's own and the front site's (comma-separated lists). */
export function allowedOrigins(appOrigin: string | undefined, frontSiteOrigin: string | undefined): string {
  return [appOrigin, frontSiteOrigin].filter(Boolean).join(',');
}
