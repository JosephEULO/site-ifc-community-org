// Builds the preview: the real app with sample members inside a page with phone buttons, as plain files that work from any
// folder or shared page. `npm run build:preview` writes dist-preview/. Nothing is uploaded.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('../', import.meta.url));
const built = join(here, 'dist'), out = join(here, 'dist-preview');
// No data service address can reach a preview, whatever the machine's own settings say.
const env = { ...process.env, EXPO_PUBLIC_PREVIEW: '1', EXPO_PUBLIC_DATA_URL: '', EXPO_PUBLIC_MEDIA_URL: '', EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1', CI: '1' };
rmSync(built, { recursive: true, force: true }); rmSync(out, { recursive: true, force: true });
execFileSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', 'dist'], { cwd: here, env, stdio: 'inherit' });

const files = (dir, base = '') => readdirSync(join(dir, base)).flatMap((n) => { const p = base ? `${base}/${n}` : n; return statSync(join(dir, p)).isDirectory() ? files(dir, p) : [p]; });
mkdirSync(join(out, 'files'), { recursive: true });
const all = files(built);
const short = new Map(); // "/assets/long/path/x.hash.webp" -> "files/abcd1234.webp"
for (const f of all.filter((f) => !/\.(html|js|map|json)$/.test(f))) {
  const data = readFileSync(join(built, f));
  const name = `files/${createHash('sha256').update(data).digest('hex').slice(0, 12)}${extname(f)}`;
  cpSync(join(built, f), join(out, name));
  short.set(`/${f}`, name);
}
const script = all.filter((f) => f.endsWith('.js'));
if (script.length !== 1) throw new Error(`Expected one script, found ${script.length}`);
let code = readFileSync(join(built, script[0]), 'utf8');
for (const [from, to] of short) code = code.replaceAll(`"${from}"`, `"${to}"`);
const left = code.match(/"\/assets\/[^"]{0,80}"/);
if (left) throw new Error(`An address still starts at the site's root: ${left[0]}`);
writeFileSync(join(out, 'app.js'), code);
writeFileSync(join(out, 'index.html'), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>ifc app preview</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<style>html,body{height:100%;margin:0;background:#050506}body{overflow:hidden}#root{display:flex;height:100%}</style>
</head>
<body>
<div id="root"></div>
<script src="app.js"></script>
</body>
</html>
`);
console.log(`dist-preview: ${files(out).length} files, ${Math.round(files(out).reduce((n, f) => n + statSync(join(out, f)).size, 0) / 1024)} KB`);
