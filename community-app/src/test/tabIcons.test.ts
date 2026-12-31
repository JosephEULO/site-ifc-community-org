/**
 * The browser tab icons (FAV-002). Every icon that index.html names, on the community site and on the Super Admin site,
 * must be a real file in that site's public folder and really hold the sizes the link promises: a missing one would come
 * back as the app's own page, and the tab would show nothing.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const app = process.cwd();

function pngSize(b: Buffer) {
  expect(b.subarray(1, 4).toString('latin1')).toBe('PNG');
  return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
}

/** The sizes inside an .ico file whose pictures are PNGs. */
function icoSizes(b: Buffer) {
  expect(b.readUInt16LE(2)).toBe(1);
  return Array.from({ length: b.readUInt16LE(4) }, (_, i) => {
    const at = b.readUInt32LE(6 + i * 16 + 12);
    return pngSize(b.subarray(at));
  });
}

describe.each([
  { site: 'community site', dir: app },
  { site: 'Super Admin site', dir: join(app, 'superadmin') },
])('tab icons, $site', ({ dir }) => {
  const doc = new DOMParser().parseFromString(readFileSync(join(dir, 'index.html'), 'utf8'), 'text/html');
  const links = [...doc.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')];

  it('names an .ico, a PNG and an SVG', () => {
    const files = links.map((l) => l.getAttribute('href')!.split('?')[0]!);
    expect(files).toEqual(expect.arrayContaining(['/favicon.ico', '/favicon-32.png', '/favicon.svg', '/apple-touch-icon.png']));
  });

  it('each one exists and holds the sizes its link promises', () => {
    for (const link of links) {
      const file = link.getAttribute('href')!.split('?')[0]!;
      const sizes = link.getAttribute('sizes')!;
      const body = readFileSync(join(dir, 'public', file));
      if (file.endsWith('.svg')) {
        expect(sizes).toBe('any');
        const svg = new DOMParser().parseFromString(body.toString('utf8'), 'image/svg+xml').documentElement;
        expect(svg.tagName).toBe('svg');
        expect(svg.querySelector('script, image, foreignObject')).toBeNull();
      } else if (file.endsWith('.ico')) {
        expect(icoSizes(body).sort()).toEqual(sizes.split(' ').sort());
      } else {
        expect(pngSize(body), file).toBe(sizes);
      }
    }
  });
});
