import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PhotoImg, photoOr } from './kit';

describe('Studio photos fall back when a saved picture is gone (Joey, 2026-11-15: the Lounge banner was black)', () => {
  it('shows the mockup photo when the saved picture fails to load', () => {
    const photo = photoOr({ from: '#000', to: '#000', alt: 'Old upload', src: 'blob:test/expired' }, { src: '/lounge.webp', alt: 'Lounge' });
    const { container } = render(<PhotoImg photo={photo} />);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('blob:test/expired');
    fireEvent.error(img);
    expect(container.querySelector('img')!.getAttribute('src')).toBe('/lounge.webp');
  });

  it('uses the mockup photo straight away when nothing was saved', () => {
    const { container } = render(<PhotoImg photo={photoOr({ from: '#000', to: '#000', alt: 'Gradient only' }, { src: '/lounge.webp', alt: 'Lounge' })} />);
    expect(container.querySelector('img')!.getAttribute('src')).toBe('/lounge.webp');
  });
});
