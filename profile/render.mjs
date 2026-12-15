// Draws every profile card twice (light and dark) into profile/cards/ and writes README.md.
// Input: profile/config.json, profile/photo.jpg and, when fetch.mjs has run, profile/data/github.json.
// Without fetched data the cards that show numbers use sample data and say so.
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { DIR, ROOT, loadConfig, themes, Card, pixelName, rng, wrap, fit, textWidth, shortHash, fmt, month, range, icon, iconSvg, mix, ramp, brandOn } from './lib.mjs';

const config = await loadConfig();
const TH = themes(config);
const OUT = path.join(DIR, 'cards');
const { data, sample } = await loadData();
const photo = await photoGrid();

// ---------- data ----------
async function loadData() {
  try {
    return { data: JSON.parse(await readFile(path.join(DIR, 'data', 'github.json'), 'utf8')), sample: false };
  } catch {
    console.log('render: no profile/data/github.json, so stats, languages and streak use sample data (labelled on the cards).');
    return { data: sampleData(), sample: true };
  }
}

// Clearly fake numbers for a preview without a token. Every card that shows them carries a "Sample data" tag.
function sampleData() {
  const r = rng('sample:' + config.username);
  const end = Date.UTC(2026, 11, 12), DAY = 86400000;
  let start = end - 364 * DAY; start -= new Date(start).getUTCDay() * DAY;      // the calendar starts on a Sunday
  const days = [];
  for (let t = start, i = 0; t <= end; t += DAY, i++) {
    const active = r() < 0.5 + 0.25 * Math.sin(i / 23);
    days.push({ date: new Date(t).toISOString().slice(0, 10), count: active ? 1 + Math.floor(r() ** 2 * 14) : 0 });
  }
  for (let i = 260; i < 283; i++) days[i].count ||= 1 + Math.floor(r() * 6);      // a 23-day streak in the autumn
  for (let i = days.length - 6; i < days.length; i++) days[i].count ||= 2;        // and a current one
  days[days.length - 7].count = 0;
  const nz = days.map((d) => d.count).filter(Boolean).sort((a, b) => a - b), q = (p) => nz[Math.floor(p * (nz.length - 1))];
  for (const d of days) d.level = !d.count ? 0 : d.count <= q(0.25) ? 1 : d.count <= q(0.5) ? 2 : d.count <= q(0.75) ? 3 : 4;
  return {
    login: config.username,
    totals: { commits: 940, pullRequests: 16, issues: 7, stars: 23, repos: 9 },
    calendar: { total: days.reduce((s, d) => s + d.count, 0), days },
    languages: [['Python', 61200], ['TypeScript', 31800], ['JavaScript', 18400], ['HTML', 9900], ['CSS', 6100], ['Shell', 1300]].map(([name, size]) => ({ name, size })),
  };
}

// ---------- photo ----------
// The photo, cropped and averaged down to 40 x 40 cells. Each cell is -1 (background, drawn as an empty square)
// or a brightness from 0 (dark) to 1 (bright).
async function photoGrid() {
  const N = 40, p = config.photo || {};
  const file = path.join(DIR, p.file || 'photo.jpg');
  try {
    const { data: buf, info } = await sharp(file).rotate().toBuffer({ resolveWithObject: true });
    const side = Math.min(info.width, info.height);
    const c = p.crop || { x: (info.width - side) / 2 / info.width, y: (info.height - side) / 2 / info.height, size: side / Math.max(info.width, info.height) };
    const S = Math.round(c.size * Math.max(info.width, info.height));
    const px = await sharp(buf).extract({ left: Math.round(c.x * info.width), top: Math.round(c.y * info.height), width: S, height: S })
      .resize(N, N, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
    const lum = Array.from({ length: N * N }, (_, i) => 0.2126 * px[i * 3] + 0.7152 * px[i * 3 + 1] + 0.0722 * px[i * 3 + 2]);
    let fg;
    if (p.mask && p.mask.length) {
      fg = lum.map((_, i) => { const u = (i % N + 0.5) / N, v = (Math.floor(i / N) + 0.5) / N; return p.mask.some((e) => ((u - e.cx) / e.rx) ** 2 + ((v - e.cy) / e.ry) ** 2 <= 1); });
    } else {
      // plain background: flood-fill from the edges through cells close to the edge colour
      const rgb = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
      const edge = []; for (let k = 0; k < N; k++) edge.push(k, (N - 1) * N + k, k * N, k * N + N - 1);
      const ref = [0, 1, 2].map((ch) => edge.reduce((s, i) => s + rgb(i)[ch], 0) / edge.length);
      const near = (i) => Math.hypot(...rgb(i).map((v, ch) => v - ref[ch])) < (p.tolerance ?? 38);
      fg = Array(N * N).fill(true);
      const stack = edge.filter(near);
      while (stack.length) { const i = stack.pop(); if (!fg[i]) continue; fg[i] = false; const x = i % N, y = Math.floor(i / N);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy, j = ny * N + nx; if (nx >= 0 && ny >= 0 && nx < N && ny < N && fg[j] && near(j)) stack.push(j); } }
    }
    const vals = lum.filter((_, i) => fg[i]).sort((a, b) => a - b), pc = (q) => vals[Math.floor(q * (vals.length - 1))] ?? 0;
    const lo = pc(0.03), hi = pc(0.97);
    return { N, cells: lum.map((l, i) => (fg[i] ? Math.max(0, Math.min(1, (l - lo) / (hi - lo || 1))) : -1)) };
  } catch (e) {
    console.log(`render: no usable photo at profile/${p.file || 'photo.jpg'} (${e.message.split('\n')[0]}); drawing initials instead.`);
    const cells = Array(N * N).fill(-1), initials = config.fullName.split(/\s+/).map((w) => w[0]).join('').slice(0, 2);
    const { cells: lit, width } = pixelName(initials), k = 3, ox = Math.floor((N - width * k) / 2), oy = Math.floor((N - 7 * k) / 2);
    for (const { col, row } of lit) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) cells[(oy + row * k + b) * N + ox + col * k + a] = 0.25 + 0.7 * (row * k + b) / (7 * k);
    return { N, cells };
  }
}

// ---------- shared pieces ----------
const accent = (th) => (th.mode === 'light' ? th.sq[3] : th.sq[4]);
const sq = (x, y, s, fill, cls = '', rx = 2) => `<rect x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" width="${s}" height="${s}" rx="${rx}" fill="${fill}"${cls ? ` class="${cls}"` : ''}/>`;
// a section label in the style of a shell prompt: ■ about  git log --graph
function section(c, label, cmd = '', x = 40, y = 58) {
  let out = sq(x, y - 15, 14, accent(c.th), c.anim('pop', 0.05), 3);
  out += c.text(x + 26, y, label, { size: 24, weight: 700, cls: c.anim('fade', 0.1) });
  if (cmd) out += c.text(x + 26 + textWidth(label, 24) + 16, y, cmd, { size: 19, fill: c.th.muted, cls: c.anim('fade', 0.2) });
  return out;
}

// ---------- cards ----------
async function header(th) {
  const c = new Card({ w: 1280, h: 420, T: 14, theme: th });
  let body = '';
  // left: the photo on its own panel, as 40 x 40 squares popping in diagonally
  const { N, cells } = photo, cell = 8.5, s = 7, P = 28, X = P + 14, Y = P + 14, PW = N * cell + 28 - 1.5;
  body += `<rect x="${P}" y="${P}" width="${PW}" height="${PW}" rx="12" fill="${th.panel}"/>`;
  body += `<defs><pattern id="pg" x="${X}" y="${Y}" width="${cell}" height="${cell}" patternUnits="userSpaceOnUse">${sq(0, 0, s, mix(th.panel, th.sq[0], 0.5), '', 1.5)}</pattern></defs>`;
  body += `<rect x="${X}" y="${Y}" width="${N * cell}" height="${N * cell}" fill="url(#pg)"/>`;
  cells.forEach((v, i) => {
    if (v < 0) return;
    // light theme: dark parts get the strong shades, with a curve that keeps skin off the palest steps;
    // dark theme: bright parts get the bright shades. Either way the photo reads as a face.
    const col = i % N, row = Math.floor(i / N), shade = Math.min(6, Math.floor((th.mode === 'light' ? (1 - v) ** 0.7 : v) * 7));
    body += sq(X + col * cell, Y + row * cell, s, th.shades[shade], c.anim('pop', 0.1 + (col + row) * 0.022), 1.5);
  });
  // right: the name in a 5x7 font, lit up on a quiet contribution graph inside its own panel
  const RX = P + PW + 24, RW = 1280 - P - RX, { cells: lit, width } = pixelName(config.name);
  const cols = Math.max(width + 2, 22), g = Math.min(32, Math.floor((RW - 28) / cols)), gs = Math.round(g * 0.82);
  const GW = cols * g - (g - gs), NH = 7 * g - (g - gs) + 28, GX = RX + Math.round((RW - GW) / 2), GY = P + 14;
  const m = Math.floor((cols - width) / 2), on = new Set(lit.map(({ col, row }) => (col + m) + ',' + row));
  body += `<rect x="${RX}" y="${P}" width="${RW}" height="${NH}" rx="12" fill="${th.panel}"/>`;
  const r = rng('name:' + config.name), pick = () => { const x = r(); return x < 0.35 ? 0 : x < 0.6 ? 1 : x < 0.8 ? 2 : x < 0.92 ? 3 : 4; };
  let clip = '', glow = '';
  for (let col = 0; col < cols; col++) for (let row = 0; row < 7; row++) {
    const x = GX + col * g, y = GY + row * g, from = pick(), isName = on.has(col + ',' + row), to = isName ? 4 : 0;
    const cls = c.cls(c.anim('pop', 0.1 + col * 0.03 + row * 0.012), from !== to && c.anim('fill', 1.3 + col * 0.055, { from: th.sq[from], to: th.sq[to] }));
    body += sq(x, y, gs, th.sq[to], cls, 3);
    if (isName) { clip += `<rect x="${x}" y="${y}" width="${gs}" height="${gs}" rx="3"/>`; glow += `<rect x="${x}" y="${y}" width="${gs}" height="${gs}" rx="3"/>`; }
  }
  // a soft glow behind the lit letters, and a light that sweeps across them
  const sw = 200;
  body += `<defs><filter id="gl" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="${(g * 0.35).toFixed(1)}"/></filter>` +
    `<clipPath id="nm">${clip}</clipPath><linearGradient id="sw"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${th.mode === 'light' ? 0.55 : 0.5}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`;
  body = body.replace(`<rect x="${RX}" y="${P}" width="${RW}" height="${NH}" rx="12" fill="${th.panel}"/>`,
    `<rect x="${RX}" y="${P}" width="${RW}" height="${NH}" rx="12" fill="${th.panel}"/><g filter="url(#gl)" fill="${th.sq[4]}" opacity="${th.mode === 'light' ? 0.14 : 0.55}" class="${c.anim('fade', 2.8, { dy: 0 })}">${glow}</g>`);
  body += `<g clip-path="url(#nm)"><rect x="${GX - sw}" y="${GY}" width="${sw}" height="${7 * g}" fill="url(#sw)" opacity="0" class="${c.anim('sweep', 3.1, { d: 1.2, dx: GW + sw })}"/></g>`;
  // role and location under the name panel
  const role = wrap(config.role, Math.floor((RW - 8) / (22 * 0.6)), 2), ty = P + NH + 44;
  role.forEach((line, i) => { body += c.text(RX + 4, ty + i * 30, line, { size: 22, weight: 700, cls: c.anim('fade', 2.9 + i * 0.12) }); });
  const ly = ty + role.length * 30 + 8;
  body += sq(RX + 4, ly - 13, 12, accent(th), c.anim('pop', 3.3), 2) + c.text(RX + 26, ly, config.location, { size: 18, fill: th.muted, cls: c.anim('fade', 3.35) });
  return c.svg(body, { title: `${config.fullName}`, desc: `${config.fullName}: ${config.role}. ${config.location}.` });
}

async function about(th) {
  const items = config.about, step = 56, top = 118, h = top + (items.length - 1) * step + 50;
  const c = new Card({ w: 1280, h, theme: th });
  let body = section(c, 'about', 'git log --graph');
  const GX = 52, size = 21, cw = size * 0.6, dw = Math.max(...items.map((it) => textWidth(it.date, 18)));
  items.forEach((it, i) => {
    const y = top + i * step, t = 0.45 + i * 0.6, mid = y - 7;
    // the branch line grows down to the next commit, then the next node appears
    if (i < items.length - 1) body += `<rect x="${GX - 1.5}" y="${mid + 9}" width="3" height="${step - 18}" fill="${accent(th)}" class="${c.anim('grow', t + 0.2, { d: 0.4 })}"/>`;
    body += `<rect x="${GX - 8}" y="${mid - 8}" width="16" height="16" rx="4" fill="${th.bg}" stroke="${accent(th)}" stroke-width="3" class="${c.anim('pop', t)}"/>`;
    let x = 84;
    const hash = shortHash(it.message);
    body += c.text(x, y, hash, { size, fill: th.muted, cls: c.anim('fade', t + 0.1) }); x += (hash.length + 1) * cw;
    if (i === 0) { const deco = '(HEAD -> main)'; body += c.text(x, y, deco, { size, weight: 700, fill: accent(th), cls: c.anim('fade', t + 0.18) }); x += (deco.length + 1) * cw; }
    const max = Math.floor((1240 - dw - 28 - x) / cw);
    body += c.text(x, y, fit(it.message, max), { size, weight: 700, cls: c.anim('fade', t + 0.25) });
    body += c.text(1240, y, it.date, { size: 18, fill: th.muted, anchor: 'end', cls: c.anim('fade', t + 0.3) });
  });
  return c.svg(body, { title: 'About', desc: 'Recent commits about me: ' + items.map((it) => `${it.message} (${it.date})`).join('; ') + '.' });
}

async function stack(th) {
  const tools = config.stack.slice(0, 16), rows = Math.ceil(tools.length / 8), colW = 150, rowH = 116, top = 96;
  const c = new Card({ w: 1280, h: top + rows * rowH + 20, theme: th });
  let body = section(c, 'stack', 'ls ~/stack | wc -l');
  body += c.text(40 + 26 + textWidth('stack', 24) + 16 + textWidth('ls ~/stack | wc -l', 19) + 14, 58, String(tools.length), { size: 19, weight: 700, fill: accent(th), cls: c.anim('fade', 0.3) });
  tools.forEach((tool, i) => {
    const cx = 40 + colW / 2 + (i % 8) * colW, y = top + Math.floor(i / 8) * rowH, ic = icon(tool.icon || tool.name.toLowerCase());
    const color = brandOn(ic.hex, th.bg, th.text);
    body += `<g class="${c.anim('flip', 0.3 + i * 0.1)}">` + iconSvg(ic, cx - 24, y, 48, color) +
      c.text(cx, y + 78, fit(tool.name, 14), { size: 16, anchor: 'middle' }) + '</g>';
  });
  return c.svg(body, { title: 'Stack', desc: 'Stack: ' + tools.map((t) => t.name).join(', ') + '.' });
}

const blocksFor = (n) => (n <= 0 ? 0 : Math.min(10, 1 + Math.floor(2.2 * Math.log10(n))));
async function stats(th) {
  const c = new Card({ w: 630, h: 420, theme: th });
  const T = data.totals, list = [['commits', T.commits], ['PRs', T.pullRequests], ['issues', T.issues], ['stars', T.stars], ['repos', T.repos]]
    .map(([label, n]) => [n === 1 ? label.replace(/s$/, '') : label, n]);
  let body = section(c, 'stats', sample ? '' : 'all time');
  if (sample) body += c.sampleTag();
  // each number is a tower of slabs, one slab per step on a log scale
  const base = 340, sh = 16, step = 21, w = 70;
  list.forEach(([label, n], i) => {
    const cx = 40 + 55 + i * 110, x0 = cx - w / 2, nb = blocksFor(n), t0 = 0.3 + i * 0.2;
    for (let row = 0; row < nb; row++) {
      const fill = ramp([th.sq[2], th.sq[3], th.sq[4]], nb > 1 ? row / (nb - 1) : 1);
      body += `<rect x="${x0}" y="${base - (row + 1) * step + (step - sh)}" width="${w}" height="${sh}" rx="3" fill="${fill}" class="${c.anim('drop', t0 + row * 0.08, { h: 50 })}"/>`;
    }
    if (!nb) body += `<rect x="${x0}" y="${base - sh}" width="${w}" height="${sh}" rx="3" fill="none" stroke="${th.border}" stroke-dasharray="4 3"/>`;
    const ny = base - Math.max(1, nb) * step - 10;
    body += c.text(cx, ny, fmt(n), { size: 24, weight: 700, anchor: 'middle', cls: c.anim('fade', t0 + nb * 0.08 + 0.2) });
    body += c.text(cx, 378, label, { size: 17, fill: th.muted, anchor: 'middle', cls: c.anim('fade', 0.2 + i * 0.1) });
  });
  return c.svg(body, { title: 'Stats', desc: `Stats, all time: ${list.map(([l, n]) => `${fmt(n)} ${l}`).join(', ')}. Tower heights use a log scale.${sample ? ' Sample data.' : ''}` });
}

async function languages(th) {
  const c = new Card({ w: 630, h: 420, theme: th });
  const hide = new Set(config.languages?.hide || []), max = config.languages?.max ?? 5;
  const all = data.languages.filter((l) => !hide.has(l.name)), total = all.reduce((s, l) => s + l.size, 0) || 1;
  const top = all.slice(0, max), rest = all.slice(max).reduce((s, l) => s + l.size, 0);
  const rows = [...top.map((l) => ({ name: l.name, size: l.size })), ...(rest > 0 ? [{ name: 'Other', size: rest }] : [])];
  // whole squares by largest remainder, so they add up to exactly 100
  const exact = rows.map((l) => (l.size / total) * 100), counts = exact.map(Math.floor);
  let left = 100 - counts.reduce((s, n) => s + n, 0);
  exact.map((e, i) => [e - Math.floor(e), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { counts[i]++; left--; } });
  const colors = th.mode === 'dark'
    ? [th.sq[3], th.sq[4], mix(th.sq[4], '#FFFFFF', 0.55), th.sq[2], th.sq[1], mix(th.sq[0], th.muted, 0.35)]
    : [th.sq[3], th.sq[4], th.sq[2], th.sq[1], mix(th.sq[0], th.muted, 0.45), mix(th.sq[0], th.muted, 0.25)];
  let body = section(c, 'languages', sample ? '' : 'by code size');
  if (sample) body += c.sampleTag();
  const X = 40, Y = 96, g = 27, s = 23;
  let k = 0;
  rows.forEach((l, li) => { for (let n = 0; n < counts[li]; n++, k++) body += sq(X + (k % 10) * g, Y + Math.floor(k / 10) * g, s, colors[li], c.anim('pop', 0.3 + k * 0.018), 3); });
  rows.forEach((l, i) => {
    const y = 124 + i * 40, t = 0.5 + i * 0.25;
    body += sq(340, y - 15, 16, colors[i], c.anim('pop', t), 3);
    body += c.text(368, y, fit(l.name, 12), { size: 18, cls: c.anim('fade', t + 0.05) });
    body += c.text(592, y, exact[i].toFixed(1) + '%', { size: 18, fill: th.muted, anchor: 'end', cls: c.anim('fade', t + 0.1) });
  });
  return c.svg(body, { title: 'Languages', desc: 'Languages by code size: ' + rows.map((l, i) => `${l.name} ${exact[i].toFixed(1)}%`).join(', ') + `.${sample ? ' Sample data.' : ''}` });
}

function streaks(days) {
  let best = { len: 0 }, run = null;
  days.forEach((d, i) => {
    if (d.count > 0) { run = run ? { ...run, end: i, len: run.len + 1 } : { start: i, end: i, len: 1 }; if (run.len >= best.len) best = run; }
    else run = null;
  });
  let last = days.length - 1; if (days[last]?.count === 0) last--;          // today may still be empty
  let cur = { len: 0 }; for (let i = last; i >= 0 && days[i].count > 0; i--) cur = { start: i, end: last, len: cur.len + 1 };
  return { best, cur };
}
async function streak(th) {
  const c = new Card({ w: 1280, h: 320, T: 14, theme: th });
  const days = data.calendar.days, { best, cur } = streaks(days), X = 92, Y = 112, g = 15, s = 12;
  let body = section(c, 'streak', sample ? '' : 'last 12 months');
  if (sample) body += c.sampleTag();
  const first = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const pos = days.map((d, i) => ({ col: Math.floor((i + first) / 7), row: new Date(d.date + 'T00:00:00Z').getUTCDay() }));
  [['Mon', 1], ['Wed', 3], ['Fri', 5]].forEach(([d, row]) => { body += c.text(X - 12, Y + row * g + 10, d, { size: 13, fill: th.muted, anchor: 'end', cls: c.anim('fade', 0.15) }); });
  let lastMonth = '';
  days.forEach((d, i) => {
    const { col, row } = pos[i];
    if (row === 0 || i === 0) { const mo = month(d.date); if (mo !== lastMonth && Number(d.date.slice(8, 10)) <= 7 && col < 52) body += c.text(X + col * g, Y - 12, mo, { size: 13, fill: th.muted, cls: c.anim('fade', 0.1 + col * 0.02) }); lastMonth = mo; }
    body += sq(X + col * g, Y + row * g, s, th.sq[d.level], c.anim('pop', 0.2 + col * 0.025 + row * 0.01), 2.5);
  });
  // the longest streak lights up one day at a time
  const lit = th.mode === 'dark' ? mix(th.sq[4], '#FFFFFF', 0.6) : th.sq[3];
  const stepT = best.len ? Math.min(0.09, 2.2 / best.len) : 0, t0 = 1.9;
  for (let i = best.start ?? 0, j = 0; best.len && i <= best.end; i++, j++) {
    const { col, row } = pos[i];
    body += `<rect x="${X + col * g}" y="${Y + row * g}" width="${s}" height="${s}" rx="2.5" fill="${lit}"${th.mode === 'light' ? ` stroke="${th.sq[4]}" stroke-width="1.2"` : ''} class="${c.anim('pop', t0 + j * stepT)}"/>`;
  }
  const ly = Y + 7 * g + 30;
  body += c.text(X, ly, 'Less', { size: 13, fill: th.muted, cls: c.anim('fade', 1.4) });
  th.sq.forEach((f, i) => { body += sq(X + 40 + i * g, ly - 11, s, f, c.anim('pop', 1.4 + i * 0.05), 2.5); });
  body += c.text(X + 40 + 5 * g + 6, ly, 'More', { size: 13, fill: th.muted, cls: c.anim('fade', 1.7) });
  body += sq(X + 40 + 5 * g + 56, ly - 11, s, lit, c.anim('pop', 1.75), 2.5) + c.text(X + 40 + 5 * g + 74, ly, 'longest streak', { size: 13, fill: th.muted, cls: c.anim('fade', 1.8) });
  // the numbers
  const R = 960, d = (i) => days[i]?.date;
  const blocks = [
    [fmt(data.calendar.total), 'contributions in the last year', '', accent(th), 0.6],
    [`${cur.len} day${cur.len === 1 ? '' : 's'}`, 'current streak', cur.len ? range(d(cur.start), d(cur.end)) : 'none today or yesterday', th.text, 0.9],
    [`${best.len} day${best.len === 1 ? '' : 's'}`, 'longest streak', best.len ? range(d(best.start), d(best.end)) : '–', th.text, t0 + best.len * stepT],
  ];
  blocks.forEach(([big, label, dates, color, t], i) => {
    const y = 104 + i * 70;
    body += c.text(R, y, big, { size: 30, weight: 700, fill: color, cls: c.anim('fade', t) });
    body += c.text(R, y + 24, label, { size: 14, fill: th.muted, cls: c.anim('fade', t + 0.05) });
    if (dates) body += c.text(R + textWidth(label, 14) + 12, y + 24, dates, { size: 14, fill: th.muted, cls: c.anim('fade', t + 0.1) });
  });
  const desc = `${fmt(data.calendar.total)} contributions in the last year. Current streak ${cur.len} days${cur.len ? ` (${range(d(cur.start), d(cur.end))})` : ''}. Longest streak ${best.len} days${best.len ? ` (${range(d(best.start), d(best.end))})` : ''}.${sample ? ' Sample data.' : ''}`;
  return c.svg(body, { title: 'Streak', desc });
}

async function projectsHead(th) {
  const c = new Card({ w: 1280, h: 100, theme: th });
  let body = section(c, 'projects', `gh repo list --limit ${Math.min(4, config.projects.length)}`, 40, 60);
  config.projects.slice(0, 4).forEach((_, i) => { body += sq(1240 - (4 - i) * 26 + 6, 44, 20, th.sq[4 - i], c.anim('pop', 0.2 + i * 0.12), 4); });
  return c.svg(body, { title: 'Projects', desc: 'Projects: ' + config.projects.map((p) => p.name).join(', ') + '.' });
}

async function project(th, p) {
  const c = new Card({ w: 630, h: 220, theme: th });
  const r = rng('project:' + p.name), name = fit(p.name, 24);
  let body = `<g class="${c.anim('fade', 0.1, { dy: 0 })}">${iconSvg(icon('repo'), 34, 38, 24, th.muted)}</g>`;
  body += c.text(68, 58, name, { size: 25, weight: 700, fill: accent(th), cls: c.anim('fade', 0.15) });
  const bx = 68 + textWidth(name, 25) + 14, bw = textWidth('Public', 13) + 16;
  body += `<g class="${c.anim('fade', 0.25)}"><rect x="${bx}" y="${40}" width="${bw}" height="23" rx="11.5" fill="none" stroke="${th.border}"/>` + c.text(bx + 8, 56, 'Public', { size: 13, fill: th.muted }) + '</g>';
  for (let k = 0; k < 4; k++) body += sq(590 - (4 - k) * 16, 44, 12, th.sq[2 + Math.floor(r() * 3)], c.anim('pop', 0.3 + k * 0.08), 2);
  wrap(p.description, 50, 3).forEach((line, k) => { body += c.text(36, 102 + k * 26, line, { size: 18, cls: c.anim('fade', 0.4 + k * 0.1) }); });
  let x = 36; const y = 192;
  body += `<circle cx="${x + 7}" cy="${y - 6}" r="7" fill="${accent(th)}" class="${c.anim('pop', 0.8)}"/>` + c.text(x + 22, y, p.language, { size: 16, weight: 700, cls: c.anim('fade', 0.85) });
  x += 22 + textWidth(p.language, 16) + 18;
  (p.tags || []).slice(0, 3).forEach((tag, k) => {
    const w = textWidth(tag, 14) + 18;
    body += `<g class="${c.anim('fade', 0.95 + k * 0.1)}"><rect x="${x}" y="${y - 18}" width="${w}" height="25" rx="6" fill="${th.panel}"/>` + c.text(x + 9, y, tag, { size: 14, weight: 700 }) + '</g>';
    x += w + 8;
  });
  return c.svg(body, { title: p.name, desc: `${p.name}: ${p.description} Main language: ${p.language}.` });
}

async function link(th, l) {
  const c = new Card({ w: 300, h: 96, theme: th });
  const ic = icon(l.icon || l.label.toLowerCase());
  const color = brandOn(ic.hex || (l.icon === 'email' || l.icon === 'website' ? accent(th) : null), th.bg, th.text);
  const label = fit(l.label, 11), lw = textWidth(label, 24);
  let body = `<g class="${c.anim('pop', 0.1)}">${iconSvg(ic, 28, 28, 36, color)}</g>`;
  body += c.text(80, 55, label, { size: 24, weight: 700, cls: c.anim('fade', 0.25) });
  // a strip of small squares under the label fills in from the left
  const n = Math.max(4, Math.floor(lw / 12));
  for (let k = 0; k < n; k++) body += `<rect x="${80 + k * 12}" y="68" width="9" height="4" rx="1" fill="${accent(th)}" opacity="${(1 - k / (n * 1.4)).toFixed(2)}" class="${c.anim('pop', 0.45 + k * 0.05)}"/>`;
  return c.svg(body, { title: l.label, desc: `${l.label}: ${l.url.replace(/^mailto:/, '')}` });
}

async function footer(th) {
  const c = new Card({ w: 1280, h: 190, theme: th });
  const size = 22, cw = size * 0.6, cmd = 'git push origin main';
  let body = sq(40, 47, 14, accent(th), c.anim('pop', 0.05), 3);
  [...cmd].forEach((ch, i) => { if (ch !== ' ') body += c.text(66 + i * cw, 61, ch, { size, weight: 700, cls: c.anim('show', 0.3 + i * 0.06) }); });
  const t0 = 0.3 + cmd.length * 0.06 + 0.3;
  for (let i = 0; i < 48; i++) body += sq(40 + i * 24.6, 88, 18, ramp([th.sq[1], th.sq[2], th.sq[3], th.sq[4]], i / 47), c.anim('pop', t0 + i * 0.035), 3);
  const t1 = t0 + 48 * 0.035 + 0.3;
  body += c.text(40, 152, 'Everything up-to-date', { size, weight: 700, fill: accent(th), cls: c.anim('fade', t1) });
  body += c.text(1240, 152, 'cards redrawn daily by GitHub Actions', { size: 15, fill: th.muted, anchor: 'end', cls: c.anim('fade', t1 + 0.2) });
  return c.svg(body, { title: 'git push origin main', desc: 'git push origin main: Everything up-to-date.' });
}

// ---------- write ----------
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const CARDS = [
  { id: 'header', make: header },
  { id: 'about', make: about },
  { id: 'stack', make: stack },
  { id: 'stats', make: stats },
  { id: 'languages', make: languages },
  { id: 'streak', make: streak },
  { id: 'projects', make: projectsHead },
  ...config.projects.slice(0, 4).map((p, i) => ({ id: `project-${i + 1}-${slug(p.name)}`, make: (th) => project(th, p) })),
  ...config.links.slice(0, 4).map((l) => ({ id: `link-${slug(l.label)}`, make: (th) => link(th, l) })),
  { id: 'footer', make: footer },
];

await mkdir(OUT, { recursive: true });
const written = new Set(), alt = {};
for (const card of CARDS) for (const mode of ['light', 'dark']) {
  const svg = await card.make(TH[mode]);
  const name = `${card.id}-${mode}.svg`;
  await writeFile(path.join(OUT, name), svg);
  written.add(name);
  alt[card.id] = svg.match(/<desc id="d">([\s\S]*?)<\/desc>/)[1];
}
for (const f of await readdir(OUT)) if (f.endsWith('.svg') && !written.has(f)) await rm(path.join(OUT, f));   // cards that no longer exist

// README: <picture> switches light/dark with GitHub's theme; projects and links are separate cards so each can be a link
const pic = (id, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${id}-dark.svg"><img src="profile/cards/${id}-light.svg" width="${width}" alt="${alt[id]}"></picture>`;
const linked = (url, id, width) => `<a href="${url}">${pic(id, width)}</a>`;
const projectIds = CARDS.filter((c) => c.id.startsWith('project-')).map((c) => c.id), linkIds = CARDS.filter((c) => c.id.startsWith('link-')).map((c) => c.id);
const readme = [
  '<!-- Generated by profile/render.mjs from profile/config.json. Edit the config, not this file. -->',
  '', pic('header', '100%'), '', pic('about', '100%'), '', pic('stack', '100%'), '',
  '<p align="center">', pic('stats', '49%'), pic('languages', '49%'), '</p>', '',
  pic('streak', '100%'), '', pic('projects', '100%'), '',
  ...[0, 2].flatMap((k) => ['<p align="center">', ...projectIds.slice(k, k + 2).map((id) => linked(config.projects[projectIds.indexOf(id)].url, id, '49%')), '</p>', '']),
  '<p align="center">', ...linkIds.map((id, i) => linked(config.links[i].url, id, '23%')), '</p>', '',
  pic('footer', '100%'), '',
].join('\n');
await writeFile(path.join(ROOT, 'README.md'), readme);
console.log(`render: wrote ${written.size} cards to profile/cards and README.md${sample ? ' (sample data)' : ''}`);
