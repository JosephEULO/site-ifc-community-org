// Turns dist-preview/index.html into the claude.ai preview page: the page host adds its own
// doctype/html/head/body, so keep only the title, metas, font links, styles, the root and the script.
import fs from 'node:fs';
const src = fs.readFileSync('dist-preview/index.html', 'utf8');
const head = src.slice(src.indexOf('<head>') + 6, src.indexOf('</head>'));
const body = src.slice(src.indexOf('<body>') + 6, src.lastIndexOf('</body>'));
const pick = (re) => [...head.matchAll(re)].map(m => m[0]);
const title = pick(/<title>[\s\S]*?<\/title>/g);
const metas = pick(/<meta name="claude:[^>]*>/g);
const links = pick(/<link [^>]*>/g);
const styles = pick(/<style[^>]*>[\s\S]*?<\/style>/g);
const scripts = pick(/<script[^>]*>[\s\S]*?<\/script>/g);
const rootDiv = body.replace(/<script[\s\S]*?<\/script>/g, '').trim();
const out = [...title, ...metas, ...links, ...styles, rootDiv, ...scripts].join('\n');
fs.mkdirSync(process.env.PREVIEW_OUT_DIR || '../preview-artifact', { recursive: true });
fs.writeFileSync((process.env.PREVIEW_OUT_DIR || '../preview-artifact') + '/ifc-challenges-preview.html', out);
console.log('wrote', out.length, 'bytes;', scripts.length, 'script,', styles.length, 'style');
