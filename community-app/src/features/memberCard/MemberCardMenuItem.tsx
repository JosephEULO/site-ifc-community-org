import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useT } from '@/core/i18n';
import { StudioIcon } from '@/app/studio/messages/icons';
import { memberCardBaseUrl, memberCardUrl } from './memberCard';

/**
 * "Member card" in the profile menu: opens the member's own card in the card app, in a new tab. Until the card app's
 * address is set (VITE_MEMBER_CARD_URL), it shows as coming soon and does nothing. The caller checks the switch
 * (memberCardInMenu); both profile menus use this (Studio's UserMenu and the AccountMenu).
 */
export function MemberCardMenuItem({ handle, className, iconClassName }: { handle: string; className: string; iconClassName: string }) {
  const { t } = useT('studio');
  const base = memberCardBaseUrl();
  const icon = <StudioIcon name="idCard" className={iconClassName} />;
  if (!base) {
    return (
      <Dropdown.Item disabled className={`${className} data-[disabled]:cursor-default data-[disabled]:opacity-60`}>
        {icon}
        <span className="min-w-0 flex-1 break-words">{t('UserMenu.memberCard')}</span>
        <span className="rounded-full border border-line px-2 py-0.5 text-xs text-muted">{t('UserMenu.memberCardSoon')}</span>
      </Dropdown.Item>
    );
  }
  return (
    <Dropdown.Item asChild>
      <a href={memberCardUrl(base, handle)} target="_blank" rel="noopener noreferrer" className={className}>
        {icon}
        <span className="min-w-0 flex-1 break-words">{t('UserMenu.memberCard')}</span>
        <StudioIcon name="external" className="size-4 shrink-0 text-muted" />
        <span className="sr-only">{t('UserMenu.opensNewTab')}</span>
      </a>
    </Dropdown.Item>
  );
}
