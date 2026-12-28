#!/usr/bin/env python3
"""
Per-theme logo variants (THEMES-001). The owner, Dec 20, 2026: "Can we make the clapperboard in the logo change color too
depending on what the user chooses?", then (relayed the same day) "use the slate logo for both light and dark options".

Reads the owner's own logo files, unchanged, from src/assets/brand/:
  ifc-logo-hero.webp (the whole logo), ifc-logo-hero-body.webp and ifc-logo-hero-arm.webp (the two halves the hover clap
  stacks), and writes, for every theme in src/core/themes/themes.ts except Golden Hour (which keeps the original files):
  src/assets/brand/themes/ifc-logo-{hero,body,arm}-<theme id>.webp

What changes, pixel by pixel (nothing is redrawn, moved or resized):
  * Gold: pixels whose hue is near the logo gold #FCC01A (about 25 to 60 degrees) and that are clearly coloured
    (saturation above about 0.35) take the theme's accent, keeping their brightness relative to #FCC01A (in linear
    light) and their alpha. The weight ramps smoothly at the edges of that hue and saturation band, so anti-aliased
    edges blend instead of stepping. By default this includes the gold "COLLECTIVE" under the words, as in the mockup the
    owner approved; --keep-wordmark-gold limits it to the clapperboard (everything above y = CLAPPER_BOTTOM).
  * White words, light themes only: pixels with saturation under about 0.15 and a top channel over about 0.55 (the
    white "indie film") take the theme's text colour, so they read on a light page. Dark themes keep them white.
  * Everything else is copied exactly: the red dot (hue about 0 degrees) and alpha everywhere.

Usage (from community-app/):
  python3 scripts/themes/recolor-logo.py              # writes the variants
  python3 scripts/themes/recolor-logo.py --compare OUT_DIR   # also writes before/after sheets (no app files change
                                                              # when combined with --dry-run)
Needs Python 3 with Pillow (WebP support) and numpy.
"""
import argparse
import os
import re
import sys

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BRAND = os.path.join(ROOT, 'src', 'assets', 'brand')
OUT = os.path.join(BRAND, 'themes')
THEMES_TS = os.path.join(ROOT, 'src', 'core', 'themes', 'themes.ts')
SOURCES = {'hero': 'ifc-logo-hero.webp', 'body': 'ifc-logo-hero-body.webp', 'arm': 'ifc-logo-hero-arm.webp'}
LOGO_GOLD = '#fcc01a'
DEFAULT = 'golden_hour'
# The clapperboard ends above the words: in the 760 x 790 canvas its lowest gold row is about 335, and "indie" starts
# below 340. Used only by --keep-wordmark-gold.
CLAPPER_BOTTOM = 345


def load_themes():
    """One theme per line in themes.ts: { id: '...', mode: '...', ..., accent: '#...', ..., text: '#...' }."""
    themes = []
    with open(THEMES_TS, encoding='utf8') as f:
        for line in f:
            m = re.search(r"\{ id: '([a-z_]+)', mode: '(dark|light)'.*?text: '(#[0-9a-f]{6})'.*?accent: '(#[0-9a-f]{6})'", line)
            if m:
                themes.append({'id': m.group(1), 'mode': m.group(2), 'text': m.group(3), 'accent': m.group(4)})
    if not themes or themes[0]['id'] != DEFAULT:
        sys.exit('could not read the themes from ' + THEMES_TS)
    return themes


def hex_rgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float64) / 255.0


def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def lum(lin):
    return lin[..., 0] * 0.2126 + lin[..., 1] * 0.7152 + lin[..., 2] * 0.0722


def ramp(x, lo, hi):
    """0 below lo, 1 above hi, smooth in between."""
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def hue_sat(rgb):
    mx = rgb.max(-1)
    mn = rgb.min(-1)
    d = mx - mn
    sat = np.where(mx > 0, d / np.maximum(mx, 1e-9), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    safe = np.maximum(d, 1e-9)
    h = np.where(mx == r, ((g - b) / safe) % 6, np.where(mx == g, (b - r) / safe + 2, (r - g) / safe + 4)) * 60
    return np.where(d > 0, h, 0), sat, mx


def recolor(img, theme, keep_wordmark_gold=False):
    a = np.asarray(img.convert('RGBA')).astype(np.float64) / 255.0
    rgb, alpha = a[..., :3], a[..., 3:]
    hue, sat, mx = hue_sat(rgb)

    # Gold weight: hue 25..60 degrees (soft 5 degree shoulders), saturation over 0.35 (soft from 0.25).
    gold_w = ramp(hue, 20, 25) * (1 - ramp(hue, 60, 65)) * ramp(sat, 0.25, 0.4)
    if keep_wordmark_gold:
        gold_w[CLAPPER_BOTTOM:, :] = 0
    lin = to_linear(rgb)
    gold_lum = lum(to_linear(hex_rgb(LOGO_GOLD))[None, None, :])
    scale = (lum(lin) / gold_lum)[..., None]
    new_gold = to_srgb(to_linear(hex_rgb(theme['accent']))[None, None, :] * scale)
    out = rgb * (1 - gold_w[..., None]) + new_gold * gold_w[..., None]

    if theme['mode'] == 'light':
        # White words: low saturation and bright. Bright greys (the letters' soft edges) keep their place between the
        # text colour and white, so edges stay smooth.
        white_w = (1 - ramp(sat, 0.1, 0.15)) * ramp(mx, 0.45, 0.55) * (1 - gold_w)
        text = hex_rgb(theme['text'])[None, None, :]
        shade = np.clip((1 - mx) / 0.45, 0, 1)[..., None]  # 0 for pure white, 1 at the bottom of the band
        target = text * (1 - shade) + rgb * shade
        out = out * (1 - white_w[..., None]) + target * white_w[..., None]

    res = np.concatenate([out, alpha], axis=-1)
    return Image.fromarray(np.round(np.clip(res, 0, 1) * 255).astype(np.uint8), 'RGBA')


def save_webp(img, path):
    img.save(path, 'WEBP', quality=86, alpha_quality=100, method=6)


def sheet(rows, path, label_h=26):
    """rows: list of (label, [images]) drawn on the page colour of each theme."""
    w = 190
    h = int(790 * w / 760)
    cols = max(len(r[2]) for r in rows)
    out = Image.new('RGB', (180 + cols * (w + 16), len(rows) * (h + label_h + 10) + 10), '#202024')
    d = ImageDraw.Draw(out)
    y = 10
    for name, bg, imgs, caps in rows:
        d.text((12, y + h // 2), name, fill='#eeeeee')
        for i, (im, cap) in enumerate(zip(imgs, caps)):
            x = 180 + i * (w + 16)
            tile = Image.new('RGBA', (w, h), bg)
            tile.alpha_composite(im.resize((w, h), Image.LANCZOS))
            out.paste(tile.convert('RGB'), (x, y))
            d.text((x, y + h + 6), cap, fill='#bbbbbb')
        y += h + label_h + 10
    out.save(path)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--keep-wordmark-gold', action='store_true', help='recolour the clapperboard only; COLLECTIVE stays gold')
    p.add_argument('--compare', metavar='DIR', help='also write before/after comparison sheets to DIR')
    p.add_argument('--dry-run', action='store_true', help='write no files into the app')
    args = p.parse_args()

    themes = load_themes()
    src = {k: Image.open(os.path.join(BRAND, v)).convert('RGBA') for k, v in SOURCES.items()}
    if not args.dry_run:
        os.makedirs(OUT, exist_ok=True)
    made = []
    for t in themes:
        if t['id'] == DEFAULT:
            continue
        for part, im in src.items():
            out = recolor(im, t, args.keep_wordmark_gold)
            if not args.dry_run:
                path = os.path.join(OUT, f'ifc-logo-{part}-{t["id"]}.webp')
                save_webp(out, path)
                made.append(path)
    for path in made:
        print(os.path.relpath(path, ROOT), os.path.getsize(path), 'bytes')

    if args.compare:
        os.makedirs(args.compare, exist_ok=True)
        bg_of = {}
        with open(THEMES_TS, encoding='utf8') as f:
            for line in f:
                m = re.search(r"id: '([a-z_]+)'.*?bg: '(#[0-9a-f]{6})'", line)
                if m:
                    bg_of[m.group(1)] = m.group(2)
        hero = src['hero']
        rows = []
        for t in themes:
            bg = bg_of[t['id']]
            if t['id'] == DEFAULT:
                rows.append((t['id'], bg, [hero, hero, hero], ['original', 'shipped (unchanged)', '(unchanged)']))
                continue
            whole = recolor(hero, t, False)
            clap = recolor(hero, t, True)
            stacked = recolor(src['body'], t, False).copy()
            stacked.alpha_composite(recolor(src['arm'], t, False))
            rows.append((t['id'], bg, [hero, whole, clap, stacked],
                         ['before (original)', 'after: clapper + COLLECTIVE', 'alt: clapper only', 'body + arm stacked']))
            one = Image.new('RGBA', (760 * 2 + 40, 790), bg)
            one.alpha_composite(hero, (0, 0))
            one.alpha_composite(whole, (760 + 40, 0))
            one.convert('RGB').save(os.path.join(args.compare, f'theme-logos-{t["id"]}.png'))
        sheet(rows, os.path.join(args.compare, 'theme-logos-all.png'))
        print('comparison sheets in', args.compare)


if __name__ == '__main__':
    main()
