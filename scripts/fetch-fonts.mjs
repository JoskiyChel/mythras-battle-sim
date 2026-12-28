// Downloads a minimal offline Cyrillic + Latin subset of the project's Google Fonts.
// Run once; generated files live in assets/fonts and are committed with the project.
import { mkdir, writeFile } from 'node:fs/promises';

const cssUrl =
  'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500;1,600&family=Manrope:wght@400;500;600;700;800&display=swap';
const ua =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

await mkdir('assets/fonts', { recursive: true });
const css = await (await fetch(cssUrl, { headers: { 'User-Agent': ua } })).text();
const blocks = [...css.matchAll(/\/\* ([\w-]+) \*\/\s*@font-face\s*\{([^}]+)\}/g)];
let out = '/* Локальные шрифты для автономной работы. subsets: cyrillic, latin. */\n';
const seen = new Map();
let count = 0;

for (const [, subset, body] of blocks) {
  if (!['cyrillic', 'latin'].includes(subset)) continue;
  const family = body.match(/font-family: '([^']+)'/)?.[1];
  const style = body.match(/font-style: (\w+)/)?.[1] ?? 'normal';
  const weight = body.match(/font-weight: (\d+)/)?.[1] ?? '400';
  const url = body.match(/url\((https:[^)]+)\)/)?.[1];
  const range = body.match(/unicode-range: ([^;]+);/)?.[1] ?? '';
  if (!family || !url) continue;
  let file = seen.get(url);
  if (!file) {
    const slug = family.toLowerCase().replace(/\s+/g, '-');
    file = `${slug}-${weight}-${style}-${subset}.woff2`;
    const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
    await writeFile(`assets/fonts/${file}`, buf);
    seen.set(url, file);
  }
  out += `@font-face {\n  font-family: '${family}';\n  font-style: ${style};\n  font-weight: ${weight};\n  font-display: swap;\n  src: url('./${file}') format('woff2');\n  unicode-range: ${range};\n}\n`;
  count++;
}

await writeFile('assets/fonts/fonts.css', out);
console.log(`fonts.css: ${count} faces, ${seen.size} woff2 files`);
