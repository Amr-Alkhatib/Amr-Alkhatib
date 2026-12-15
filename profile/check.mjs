// Checks every card in profile/cards against what GitHub allows in a README image:
// well-formed SVG that renders, no scripts or event handlers, no outside files, fonts embedded, animation in CSS only,
// a reduced-motion rule, and a light and dark version of each card. Exits with an error if anything fails.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { DIR, ROOT } from './lib.mjs';

const OUT = path.join(DIR, 'cards');
const files = (await readdir(OUT)).filter((f) => f.endsWith('.svg')).sort();
const problems = [];
const bad = (f, msg) => problems.push(`${f}: ${msg}`);

for (const f of files) {
  const svg = await readFile(path.join(OUT, f), 'utf8');
  if (!svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')) bad(f, 'does not start with an <svg> root');
  if (/<script|<foreignObject|\son[a-z]+=/i.test(svg)) bad(f, 'contains script, foreignObject or an event handler');
  if (/<image|<use[^>]+href="(?!#)|url\((?!#|data:)|@import|href="http/i.test(svg)) bad(f, 'refers to an outside file');
  if (/<animate|<set\b/i.test(svg)) bad(f, 'uses SMIL animation (only CSS keyframes are allowed)');
  if (/:hover/.test(svg)) bad(f, 'uses :hover, which never fires in an image');
  if (/<text/.test(svg) && !/@font-face\{font-family:J;font-weight:\d+;src:url\(data:font\/woff2;base64,/.test(svg)) bad(f, 'has text but no embedded font');
  if (/@keyframes/.test(svg) && !/prefers-reduced-motion:reduce/.test(svg)) bad(f, 'animates without a reduced-motion rule');
  if (!/<title id="t">[^<]+<\/title><desc id="d">[^<]+<\/desc>/.test(svg)) bad(f, 'is missing its title or description');
  // the same id defined twice breaks references
  const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dup.length) bad(f, 'repeats ids ' + [...new Set(dup)].join(', '));
  // a strict XML parse and a render (librsvg rejects malformed SVG)
  try {
    const meta = await sharp(Buffer.from(svg)).metadata();
    const [, w, h] = svg.match(/width="(\d+)" height="(\d+)"/);
    if (meta.width !== +w || meta.height !== +h) bad(f, `renders at ${meta.width}x${meta.height}, expected ${w}x${h}`);
    await sharp(Buffer.from(svg)).png().toBuffer();
  } catch (e) { bad(f, 'does not parse or render: ' + e.message.split('\n')[0]); }
  if (svg.length > 400_000) bad(f, `is ${Math.round(svg.length / 1024)} KB, over the 400 KB budget`);
}
for (const f of files.filter((f) => f.endsWith('-light.svg'))) if (!files.includes(f.replace('-light.svg', '-dark.svg'))) bad(f, 'has no dark version');

// every card the README uses exists
const readme = await readFile(path.join(ROOT, 'README.md'), 'utf8');
for (const [, ref] of readme.matchAll(/(?:src|srcset)="profile\/cards\/([^"]+)"/g)) if (!files.includes(ref)) bad('README.md', `uses missing card ${ref}`);
for (const m of readme.matchAll(/<img [^>]*>/g)) if (!/ alt="[^"]+"/.test(m[0])) bad('README.md', 'has an image without alt text');

if (problems.length) { console.error(`check: ${problems.length} problem(s)\n` + problems.map((p) => '  ' + p).join('\n')); process.exit(1); }
console.log(`check: ${files.length} cards are valid SVG and follow GitHub's image rules; README.md references all exist`);
