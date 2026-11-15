import clsx from 'clsx';
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { canModerate } from '@/core/permissions';

const ENV_LABEL: Record<string, string> = { preview: 'Preview', staging: 'Staging', live: 'Live', development: 'Development', test: 'Test' };

/** "Staging · v0.1.0 · a1b2c3d · Nov 15, 4:52 PM ET" (build time in Eastern). */
export function buildLabel(info = __BUILD_INFO__): string {
  const when = new Date(info.builtAt);
  const time = Number.isNaN(when.getTime()) ? '' : `${when.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ET`;
  return [ENV_LABEL[info.env] ?? info.env, info.version && `v${info.version}`, info.commit, time].filter(Boolean).join(' · ');
}

/**
 * The build indicator at the bottom of the menu (Joey, 2026-11-15): which site this is, the version, the commit and
 * when it was built. Everyone sees it on the preview and staging; on the live site only moderators and the Super Admin.
 * A tap copies it, for bug reports.
 */
export function BuildInfo({ className }: { className?: string }) {
  const { viewer } = useViewer();
  const [copied, setCopied] = useState(false);
  if (__BUILD_INFO__.env === 'live' && !canModerate(viewer)) return null;
  const label = buildLabel();
  const copy = async () => {
    try { await navigator.clipboard.writeText(label); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* the label is still on screen to read */ }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      title="Build details. Tap to copy."
      className={clsx('w-full rounded-md px-3 py-1.5 text-left text-[11px] leading-snug text-muted transition hover:text-text motion-reduce:transition-none', className)}
    >
      <span className="sr-only">Build: </span>{copied ? 'Copied build details' : label}
    </button>
  );
}
