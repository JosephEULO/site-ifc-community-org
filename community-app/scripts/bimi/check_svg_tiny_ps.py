#!/usr/bin/env python3
"""
Checks a BIMI logo against the SVG Tiny Portable/Secure (SVG Tiny PS) profile rules, as written in the BIMI Group's
draft (draft-svg-tiny-ps-abrotman) and its implementation guide. This is our own check of those rules, not the BIMI
Group's official RelaxNG schema (SVG_PS-latest.rnc), which this environment could not download; run that schema too
(for example with jing, or the BIMI Group's online inspector) before relying on it.

Usage: python3 scripts/bimi/check_svg_tiny_ps.py public/bimi/logo.svg
Prints each rule with PASS or FAIL and exits 1 if any rule fails. Standard library only.
"""
import re
import sys
import xml.etree.ElementTree as ET

SVG = '{http://www.w3.org/2000/svg}'
XLINK = '{http://www.w3.org/1999/xlink}'
# The elements the SVG Tiny PS profile allows (SVG Tiny 1.2 minus scripting, animation, media, foreign content, links,
# fonts and text, which a logo doesn't need).
ALLOWED = {'svg', 'title', 'desc', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
           'solidColor', 'linearGradient', 'radialGradient', 'stop', 'use'}
FORBIDDEN = {'script', 'animate', 'set', 'animateMotion', 'animateColor', 'animateTransform', 'image', 'foreignObject',
             'a', 'audio', 'video', 'animation', 'handler', 'listener', 'prefetch', 'switch', 'font', 'font-face',
             'text', 'textArea', 'tbreak', 'discard', 'iframe', 'canvas', 'style'}


def main(path):
    raw = open(path, 'rb').read()
    results = []
    check = lambda ok, rule: results.append((bool(ok), rule))
    check(len(raw) <= 32 * 1024, f'size {len(raw)} bytes, at most 32 KB')
    text = raw.decode('utf-8')
    check(not re.search(r'<!DOCTYPE|<!ENTITY', text, re.I), 'no DOCTYPE or entity declarations')
    root = ET.fromstring(raw)
    check(root.tag == SVG + 'svg', 'the root is <svg> in the SVG namespace')
    check(root.get('version') == '1.2', 'version="1.2"')
    check(root.get('baseProfile') == 'tiny-ps', 'baseProfile="tiny-ps"')
    check(root.get('x') is None and root.get('y') is None, 'no x or y on the root <svg>')
    vb = (root.get('viewBox') or '').replace(',', ' ').split()
    square = len(vb) == 4 and float(vb[2]) > 0 and float(vb[2]) == float(vb[3])
    check(square, f'a square viewBox ({root.get("viewBox")})')
    titles = [c for c in root if c.tag == SVG + 'title']
    check(len(titles) == 1 and (titles[0].text or '').strip(), 'exactly one non-empty <title> as a child of the root')
    names = [el.tag.replace(SVG, '') for el in root.iter()]
    check(all(el.tag.startswith(SVG) for el in root.iter()), 'every element is in the SVG namespace')
    bad = sorted({n for n in names if n in FORBIDDEN or n not in ALLOWED})
    check(not bad, f'only allowed elements (found not allowed: {bad or "none"})')
    attrs = [(k, v) for el in root.iter() for k, v in el.attrib.items()]
    check(not [k for k, _ in attrs if k.lower().startswith('on')], 'no event attributes (onload, onclick, ...)')
    ext = [v for k, v in attrs if k in ('href', XLINK + 'href') and not v.startswith('#')]
    check(not ext, 'no external references (href only to #ids in the file)')
    check(not re.search(r'url\((?!#)', text), 'no url(...) pointing outside the file')
    check(not re.search(r'javascript:|data:', text, re.I), 'no javascript: or data: URIs')
    # A solid background: the first drawn element is a rect covering the whole viewBox with an opaque fill.
    first = next((el for el in root if el.tag not in (SVG + 'title', SVG + 'desc', SVG + 'defs')), None)
    full = (first is not None and first.tag == SVG + 'rect' and square and first.get('width') == vb[2] and first.get('height') == vb[3]
            and float(first.get('x', 0)) <= float(vb[0]) and float(first.get('y', 0)) <= float(vb[1])
            and re.fullmatch(r'#[0-9a-fA-F]{6}', first.get('fill', '')) and first.get('fill-opacity') in (None, '1'))
    check(full, 'a solid, opaque background covering the whole square')
    for ok, rule in results:
        print(('PASS ' if ok else 'FAIL ') + rule)
    failed = sum(1 for ok, _ in results if not ok)
    print(f'{len(results) - failed}/{len(results)} rules pass')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else 'public/bimi/logo.svg'))
