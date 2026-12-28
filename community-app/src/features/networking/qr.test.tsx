import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QrCode, QUIET } from './qr';

describe('QrCode', () => {
  it('draws a code for a normal link', () => {
    const { container } = render(<QrCode value="https://community.theindiefilmcollective.org/members/ana" label="QR" />);
    expect(container.querySelector('svg path')).not.toBeNull();
  });

  it('draws nothing, without throwing, when the value is too long for a QR code (code check, Low 4)', () => {
    const { container } = render(<QrCode value={`https://example.com/?${'x'.repeat(5000)}`} label="QR" />);
    expect(container.querySelector('svg')).toBeNull();
  });

  it('leaves the standard four-module quiet zone around the code (Governor, report 42)', () => {
    const { container } = render(<QrCode value="https://community.theindiefilmcollective.org/members/ana" label="QR" />);
    const [x, y, w] = container.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number);
    expect(QUIET).toBe(4);
    expect([x, y]).toEqual([-4, -4]);
    expect((w! - 2 * 4 - 21) % 4).toBe(0); // a real QR size (21, 25, 29 ... modules) plus 4 each side
  });
});

