import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/core/roleColors';
import { PassFront, type PassOptions } from './BackstagePass';

const options: PassOptions = { size: 's43', ink: false, showMore: true, showChapter: true, showNumber: true };

describe('4 x 3 pass layout (Governor, report 42)', () => {
  it('keeps the QR in the area above the role band, and the pass number in one piece', () => {
    const { container } = render(
      <PassFront
        person={{ key: 'p', name: 'Bartholomew Featherstonehaugh', roles: [{ roleId: 'production-designer', text: 'Production Designer' }], chapter: 'Testville Test Chapter', qrUrl: 'https://community.theindiefilmcollective.org/members/bart' }}
        group={DEFAULT_SETTINGS.groups[0]!}
        event={{ name: 'Winter Rooftop Mixer and Financing Your First Feature Panel', when: 'Thursday, December 4, 7 PM' }}
        options={options}
        number="tifc-0002"
      />,
    );
    const top = container.querySelector('.top')!;
    const band = container.querySelector('.band')!;
    expect(top.querySelector('.qrbox')).not.toBeNull();
    expect(top.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('.num')?.textContent).toBe('tifc-0002');
  });
});
