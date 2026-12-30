import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { ShortRole } from './FeaturedMembers';

test('people cards shorten a leading Production, and keep the full role for hover and screen readers', () => {
  const { container } = render(<><ShortRole>Production Sound Mixer</ShortRole><ShortRole>Production Designer</ShortRole><ShortRole>Post Production Supervisor</ShortRole><ShortRole>Production</ShortRole></>);
  expect(screen.getByTitle('Production Sound Mixer').querySelector('[aria-hidden]')).toHaveTextContent('Prod. Sound Mixer');
  expect(screen.getByTitle('Production Designer').querySelector('.sr-only')).toHaveTextContent('Production Designer');
  expect(container).toHaveTextContent('Post Production Supervisor');
  expect(screen.queryByTitle('Production')).toBeNull();
});
