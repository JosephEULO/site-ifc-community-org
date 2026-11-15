import { Link } from 'react-router';
import { Icon } from '@/design-system';

/** Placeholder: the dropdown messages panel replaces this. */
export function MessagesPanel() {
  return <Link to="/messages" className="grid size-10 place-items-center rounded-full text-muted hover:text-tungsten" aria-label="Messages"><Icon name="messages" className="size-5" /></Link>;
}
