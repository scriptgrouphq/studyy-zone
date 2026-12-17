// Builds the static GitHub Pages demo into ./_site (no dependencies). Run: node static-demo/build.mjs
import { cpSync, rmSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '_site');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(ROOT, 'public'), OUT, { recursive: true });

// swap the server-backed modules for browser-only ones
copyFileSync(join(ROOT, 'static-demo/demo-api.js'), join(OUT, 'js/api.js'));
copyFileSync(join(ROOT, 'static-demo/demo-sync.js'), join(OUT, 'js/sync.js'));
copyFileSync(join(ROOT, 'static-demo/demo-note.js'), join(OUT, 'js/demo-note.js'));
copyFileSync(join(ROOT, 'server/seed.js'), join(OUT, 'js/seed.js'));

// Pages serves from /<repo>/, so root-absolute URLs must become relative
for (const f of ['index.html', 'admin.html']) {
  let h = readFileSync(join(OUT, f), 'utf8');
  h = h.replace(/(href|src)="\/admin"/g, '$1="admin.html"').replace(/(href|src)="\/(?!\/)/g, '$1="./')
    .replace('</body>', '  <script type="module" src="./js/demo-note.js"></script>\n</body>');
  writeFileSync(join(OUT, f), h);
}
let css = readFileSync(join(OUT, 'css/app.css'), 'utf8');
css = css.replace(/url\((['"]?)\/(?!\/)/g, 'url($1../');
writeFileSync(join(OUT, 'css/app.css'), css);
let a = readFileSync(join(OUT, 'js/admin.js'), 'utf8');
a = a.replace("href: '/' }", "href: './index.html' }");
writeFileSync(join(OUT, 'js/admin.js'), a);
writeFileSync(join(OUT, '.nojekyll'), '');
console.log('Static demo built in', OUT);
