// A local preview of the README: the light cards on GitHub's light page and the dark cards on its dark page,
// both at the width GitHub gives a profile README on a desktop (about 830 px).
// Run `npm run preview` and open http://localhost:4173 (PORT=... to change it).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DIR, ROOT } from './lib.mjs';

const README_WIDTH = 830;
const PORT = Number(process.env.PORT) || 4173;

// the README with every <picture> resolved to one mode, the way GitHub shows it in that theme
export async function previewHtml() {
  const readme = await readFile(path.join(ROOT, 'README.md'), 'utf8');
  const forMode = (mode) => readme
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<picture><source [^>]*srcset="([^"]+)-dark\.svg"><img src="[^"]+-light\.svg"([^>]*)><\/picture>/g, `<img src="$1-${mode}.svg"$2>`)
    .replace(/(src=")profile\/cards\//g, '$1cards/');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Profile cards preview</title>
<style>
  body{margin:0;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;background:#f6f8fa;color:#1f2328}
  header{padding:16px 24px;border-bottom:1px solid #d0d7de;background:#fff}
  header b{font-size:16px} header span{color:#59636e;margin-left:8px}
  .cols{display:flex;flex-wrap:wrap;gap:24px;padding:24px;justify-content:center}
  .page{box-sizing:border-box;width:${README_WIDTH + 48}px;max-width:100%;padding:24px;border-radius:8px;border:1px solid #d0d7de}
  .page h2{margin:0 0 16px;font-size:13px;font-weight:600;letter-spacing:.02em}
  .light{background:#ffffff;color:#1f2328}
  .dark{background:#0d1117;color:#f0f6fc;border-color:#3d444d}
  .readme{width:${README_WIDTH}px;max-width:100%}
  .readme p{margin:0 0 16px} .readme img{max-width:100%;vertical-align:top} .readme a{text-decoration:none}
  .readme > img{display:block;margin:0 0 16px}
</style></head><body>
<header><b>Profile cards preview</b><span>README width ${README_WIDTH}px · left: GitHub light theme, right: GitHub dark theme · the animations loop every 12–14 s</span></header>
<div class="cols">
  <section class="page light"><h2>Light</h2><div class="readme">${forMode('light')}</div></section>
  <section class="page dark"><h2>Dark</h2><div class="readme">${forMode('dark')}</div></section>
</div></body></html>`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(DIR, 'preview.mjs')) {
  createServer(async (req, res) => {
    try {
      const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (url === '/' || url === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(await previewHtml()); }
      const m = url.match(/^\/cards\/([\w.-]+\.svg)$/);
      if (m) { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(await readFile(path.join(DIR, 'cards', m[1]))); }
      res.writeHead(404).end('Not found');
    } catch (e) { res.writeHead(500).end(String(e)); }
  }).listen(PORT, '127.0.0.1', () => console.log(`preview: http://localhost:${PORT}  (Ctrl+C to stop)`));
}
