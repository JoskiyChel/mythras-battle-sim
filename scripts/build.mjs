// Сборка автономного дистрибутива: один HTML со встроенными JS/CSS и папка assets.
// Запуск: node scripts/build.mjs
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as esbuild from 'esbuild';

const root = process.cwd();
const dist = path.join(root, 'dist');
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await cp(path.join(root, 'assets'), path.join(dist, 'assets'), { recursive: true });

// Единый источник истины для списка стилей — index.html: подключайте новый CSS там,
// сборка подхватит его автоматически в порядке ссылок.
let html = await readFile(path.join(root, 'index.html'), 'utf8');
const cssFiles = [...html.matchAll(/^\s*<link rel="stylesheet" href="([^"]+)">\r?$/gm)].map((m) => m[1]);
if (!cssFiles.length) throw new Error('В index.html не найдено подключённых таблиц стилей.');
const cssParts = [];
for (const rel of cssFiles) {
  let css = await readFile(path.join(root, rel), 'utf8');
  if (rel === 'assets/fonts/fonts.css') {
    css = css.replaceAll("url('./", "url('assets/fonts/");
  }
  css = css.replaceAll('../../assets/', 'assets/');
  cssParts.push(`/* ${rel} */\n${css}`);
}
const css = cssParts.join('\n');

const result = await esbuild.build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  target: ['es2020'],
  write: false,
  legalComments: 'none',
  charset: 'utf8',
});
const js = result.outputFiles[0].text.replaceAll('</script', '<\\/script');

// Убираем внешние ссылки на стили и скрипт — они будут встроены.
html = html.replace(/^\s*<link rel="stylesheet" href="(?:assets\/fonts\/fonts\.css|src\/styles\/[^"]+)">\r?\n/gm, '');
html = html.replace(/^\s*<script type="module" src="src\/main\.js"><\/script>\r?\n?/m, '');
// Используем функции-замены: иначе последовательности вида $& / $' в минифицированном JS или CSS
// трактуются String.replace как шаблоны подстановки и портят встроенный код.
html = html.replace('</head>', () => `  <style>\n${css}\n  </style>\n</head>`);
html = html.replace('</body>', () => `  <script>\n${js}\n  </script>\n</body>`);
if (html.includes('src="src/main.js"') || html.includes('href="src/styles/')) {
  throw new Error('Во встроенном HTML остались внешние ссылки на исходники.');
}
await writeFile(path.join(dist, 'index.html'), html, 'utf8');
await writeFile(path.join(dist, '.nojekyll'), '');
console.log(`dist/index.html: ${(Buffer.byteLength(html) / 1024).toFixed(0)} КБ (JS ${(Buffer.byteLength(js) / 1024).toFixed(0)} КБ, CSS ${(Buffer.byteLength(css) / 1024).toFixed(0)} КБ)`);
