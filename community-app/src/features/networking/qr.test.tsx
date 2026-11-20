import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QrCode } from './qr';

describe('QrCode', () => {
  it('draws a code for a normal link', () => {
    const { container } = render(<QrCode value="https://community.theindiefilmcollective.org/members/ana" label="QR" />);
    expect(container.querySelector('svg path')).not.toBeNull();
  });

  it('draws nothing, without throwing, when the value is too long for a QR code (code check, Low 4)', () => {
    const { container } = render(<QrCode value={`https://example.com/?${'x'.repeat(5000)}`} label="QR" />);
    expect(container.querySelector('svg')).toBeNull();
  });
});
