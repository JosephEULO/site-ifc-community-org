/**
 * "Show the chat button only in Messages" (chat_icon_setting, FOUNDER-001), a member's own setting. Everywhere else the
 * round chat button and the bubble column step aside; a chat window that is already open stays until it's closed.
 */
import { useLocation } from 'react-router';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { settingsFor, settingsKey, useSettingsStore } from './settingsStore';

export const inMessages = (pathname: string) => /^\/messages(\/|$)/.test(pathname);

/** True when this member keeps the chat button to Messages and this page is somewhere else. */
export function useChatIconHidden(): boolean {
  const { viewer } = useViewer();
  const { pathname } = useLocation();
  const only = useSettingsStore((s) => settingsFor(s.byMember, settingsKey(viewer.member?.id)).chat.iconOnlyInMessages);
  return only && isModuleOn('chat_icon_setting') && !inMessages(pathname);
}
