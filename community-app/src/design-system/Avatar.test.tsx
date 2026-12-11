import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar } from './Avatar';

describe('member avatars (Joey, 2026-11-15)', () => {
  it('are rounded squares at every size, never circles', () => {
    for (const size of ['sm', 'md', 'row', 'feature', 'lg', 'xl'] as const) {
      const { container, unmount } = render(<Avatar member={{ displayName: 'Maya Okafor', avatar: { from: '#111', to: '#222', alt: '' } }} size={size} />);
      const el = container.firstElementChild!;
      expect(el.className).toContain('rounded-[22%]');
      expect(el.className).not.toContain('rounded-full');
      unmount();
    }
  });
});
