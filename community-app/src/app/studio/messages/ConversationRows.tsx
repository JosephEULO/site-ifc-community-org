import clsx from 'clsx';
import type { Conversation } from '@/core/collab';
import { timeAgo } from '@/core/format';
import { AiBadge, Avatar, showsAiTag } from '@/design-system';
import { OnlineDot } from '@/features/community/OnlinePresence';
import { useClipWords } from '@/features/messenger/MessageClip';
import { useT } from '@/core/i18n';

/** "2m", "18m", "1h": the short time the mockup shows beside each name. */
export const shortAgo = (iso: string) => timeAgo(iso).replace(/ ago$/, '');

/** The left column of the messages panel: one row per conversation, the open one highlighted. */
export function ConversationRows({ conversations, current, onOpen, label }: { conversations: Conversation[]; current: string | null; onOpen: (id: string) => void; label: string }) {
  const { t } = useT('studio');
  const clipWords = useClipWords();
  return (
    <ul aria-label={label} className="flex flex-col gap-1 p-2">
      {conversations.map((c) => {
        const open = current === c.id;
        return (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onOpen(c.id)}
              aria-current={open ? 'true' : undefined}
              className={clsx(
                'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-start transition',
                open ? 'border-tungsten/40 bg-tungsten-soft' : 'border-transparent hover:bg-surface-2',
              )}
            >
              <span className="relative shrink-0">
                <Avatar member={c.member} size="md" className={open ? 'ring-2 ring-tungsten' : undefined} onlineDot={false} />
                {!c.member.isAi && <OnlineDot memberId={c.member.id} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className={clsx('truncate text-sm', c.unread ? 'font-semibold text-text' : 'font-medium text-text')}>
                    {c.member.displayName}{showsAiTag(c.member) && <AiBadge />}
                  </span>
                  <span className="shrink-0 text-xs text-muted">{shortAgo(c.lastMessageAt)}</span>
                </span>
                <span className="mt-0.5 flex items-center justify-between gap-2">
                  <span className={clsx('truncate text-xs', c.unread ? 'text-text' : 'text-muted')}>{c.lastFromMe ? t('Rows.you') : ''}{c.lastClip ? clipWords(c.lastClip) : c.lastBody === '' ? t('Rows.photo') : c.lastBody ?? ''}</span>
                  {c.unread > 0 && (
                    <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-tungsten px-1.5 text-[11px] font-semibold text-ink">
                      {c.unread}<span className="sr-only">{t('Rows.unread')}</span>
                    </span>
                  )}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
