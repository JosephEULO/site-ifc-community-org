import { SHORT_ROLE_TITLES } from '@/generated/community';
import type { Member } from './types';

export function timeAgo(iso: string, now = Date.now()): string {
  const min = Math.floor((now - Date.parse(iso)) / 60e3);
  if (!Number.isFinite(min)) return '';
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  if (min < 1440) return `${Math.floor(min / 60)}h`;
  if (min < 10080) return `${Math.floor(min / 1440)}d`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "DoP · Newark, NJ": the short title, so the line fits on one line, as on the website's member cards. */
export function roleLine(m: Pick<Member, 'role' | 'location'>, short = true): string {
  const role = short ? SHORT_ROLE_TITLES[m.role] ?? m.role : m.role;
  return [role, m.location].filter(Boolean).join(' · ');
}
export const initials = (name: string) => name.split(/\s+/).map((p) => p[0] ?? '').slice(0, 2).join('').toUpperCase();
export const firstName = (name: string) => name.split(/\s+/)[0] ?? name;
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** Posts are stored with a little Markdown. Until the app draws it, the marks are taken off and the words kept. */
export function plainText(source: string): string {
  return source.replace(/\r\n?/g, '\n')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+)\)/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
    .replace(/^#{1,6}\s+/gm, '').replace(/^>\s?/gm, '').replace(/^(\s*)[-*+]\s+/gm, '$1• ').trim();
}
