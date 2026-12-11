import clsx from 'clsx';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { conversationWith, type MemberCard } from '@/core/collab';
import { useViewer } from '@/core/auth/useViewer';
import { Icon } from '@/design-system';
import { FirstMessageDialog } from '@/features/collab/MessageButton';
import { useConnectionAction, useConnectionStates } from './useConnections';
import { useT } from '@/core/i18n';

/**
 * Connect on member cards and profiles (Builder 2, 2026-11-16): Connect, then Pending while they decide (pressing it
 * withdraws the request), Accept when they asked you, and Message once you're connected (on a profile, Connected). Shows `fallback` (the card's
 * old View profile link) when the module is off, you're signed out, or it's your own card.
 */
export function ConnectButton({ member, className, fallback, showConnected = false }: {
  member: MemberCard; className: string; fallback: React.ReactNode; showConnected?: boolean;
}) {
  const { on, me, states } = useConnectionStates();
  const action = useConnectionAction();
  const { t } = useT('connections');
  // Guides (AI, not demo people) don't take requests.
  if (!on || !me || member.id === me || (member.isAi && !member.isDemo)) return <>{fallback}</>;
  const status = states[member.id] ?? { state: 'none' as const };
  const name = member.displayName;
  let control: React.ReactNode;
  switch (status.state) {
    case 'connected':
      // On a profile the Message button already sits beside this, so it just says Connected.
      control = showConnected
        ? <span className="inline-flex items-center gap-1.5 text-sm font-medium text-tungsten"><Icon name="users" className="size-4" />{t('ConnectButton.connected')}</span>
        : <MessageConnection member={member} className={className} />;
      break;
    case 'sent':
      control = (
        <button type="button" className={clsx(className, 'opacity-90')} disabled={action.pending} title={t('ConnectButton.pendingTitle')}
          onClick={() => action.run({ kind: 'remove', memberId: member.id })} aria-label={t('ConnectButton.pendingLabel', { name })}>
          {t('ConnectButton.pending')}
        </button>
      );
      break;
    case 'received':
      control = (
        <button type="button" className={className} disabled={action.pending} onClick={() => status.requestId && action.run({ kind: 'answer', requestId: status.requestId, accept: true })}
          aria-label={t('ConnectButton.acceptLabel', { name })}>
          {t('ConnectButton.accept')}
        </button>
      );
      break;
    default:
      control = (
        <button type="button" className={className} disabled={action.pending} onClick={() => action.run({ kind: 'send', memberId: member.id })} aria-label={t('ConnectButton.connectLabel', { name })}>
          <Icon name="plus" className="size-3.5" />{action.pending ? t('ConnectButton.sending') : t('ConnectButton.connect')}
        </button>
      );
  }
  return (
    <>
      {control}
      {action.error && <p role="alert" className="text-xs text-danger">{action.error}</p>}
    </>
  );
}

/** Message someone you're connected with: your conversation, or a first message. */
function MessageConnection({ member, className }: { member: MemberCard; className: string }) {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const [writing, setWriting] = useState(false);
  const { t } = useT('connections');
  const open = async () => {
    const existing = await conversationWith(viewer, member.id);
    if (existing) navigate(`/messages/${existing}`); else setWriting(true);
  };
  return (
    <>
      <button type="button" className={className} onClick={() => void open()} title={t('MessageConnection.title')} aria-label={t('MessageConnection.label', { name: member.displayName })}>
        <span aria-hidden>✓</span>{t('MessageConnection.message')}
      </button>
      {writing && <FirstMessageDialog member={member} onClose={() => setWriting(false)} onSent={(id) => navigate(`/messages/${id}`)} />}
    </>
  );
}
