#!/usr/bin/env python3
"""Build the IFC festival site preview.
index.html = new pages (site map, festival page, submit, theater, passes, rough cuts, judging, awards, live Q&A, dashboard)
home.html  = Festival Home v10 with its module buttons linked to the new pages
portal.html = Filmmaker Portal v3, linked the same way
Output: /mnt/project-files/ifc-festivals/site/build/"""
import os, re
S = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(S))  # ifc-festivals
OUT = os.path.join(os.path.dirname(S), 'build')
os.makedirs(OUT, exist_ok=True)
rd = lambda p: open(os.path.join(S, p)).read()

HEAD = ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
        '<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}'
        'body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style></head><body>\n')

# --- index.html (main page; the publish skeleton wraps it) ---
img = rd('ifc-img.js')
full = re.search(r'"fullColor": "([^"]+)"', img).group(1)
shell = rd('shell.html')
css = rd('base.css') + rd('app.css')
js = '\n'.join([open(os.path.join(ROOT, 'laurels/ifc-laurel.js')).read(), img, rd('data.js'), rd('core.js'), rd('pages1.js'), rd('pages2.js'), rd('ffimport.js')])
html = shell.replace('/*__CSS__*/', css).replace('/*__JS__*/', js).replace('__LOGO__', rd('logo-h.txt')).replace('__FULLCOLOR__', full)
open(os.path.join(OUT, 'index.html'), 'w').write(html)
# same app as a standalone page, so home.html and portal.html can link to it by name
open(os.path.join(OUT, 'site.html'), 'w').write(HEAD + html + '\n</body></html>')

linker = '<script>' + rd('linker.js') + '</script>\n'

# --- home.html ---
h = open(os.path.join(ROOT, 'sketches/festival-home-v10.html')).read()
h = h.replace('<span>SKETCH · sample festivals and films, not real</span><span>Buttons show which module they open</span>',
              '<span>DESIGN PREVIEW · sample festivals and films, not real</span><a href="site.html#map" style="color:inherit;font-weight:700">Site map: every page</a>')
h = h.replace('<a href="#winners">Awards</a>', '<a href="site.html#theater">Theater</a>\n      <a href="site.html#awards">Awards</a>')
h = h.replace('<title>IFC Festival Home</title>', '<title>IFC Festival Home</title>\n' + linker)
h = h.replace('Sketch v10 · November 18, 2026', 'Festival Home v10 · site preview v2')
open(os.path.join(OUT, 'home.html'), 'w').write(HEAD + h + '\n</body></html>')

# --- portal.html ---
p = open(os.path.join(ROOT, 'portal/filmmaker-portal-v3.html')).read()
p = p.replace('<span>SKETCH · Filmmaker Portal module · sample filmmaker and films, not real</span>',
              '<span>DESIGN PREVIEW · Filmmaker Portal · sample filmmaker and films</span><a href="site.html#map" style="color:inherit;font-weight:700">Site map</a>')
p = p.replace('<title>IFC Filmmaker Portal</title>', '<title>IFC Filmmaker Portal</title>\n' + linker)
open(os.path.join(OUT, 'portal.html'), 'w').write(HEAD + p + '\n</body></html>')

for n in ('index.html', 'site.html', 'home.html', 'portal.html'):
    print(n, os.path.getsize(os.path.join(OUT, n)))
