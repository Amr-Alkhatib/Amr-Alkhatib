// Draws every profile card twice (light and dark) into profile/cards/ and writes README.md.
// Input: profile/config.json, profile/photo.jpg and, when fetch.mjs has run, profile/data/github.json.
// Without fetched data the cards that show numbers use sample data and say so.
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { DIR, ROOT, loadConfig, themes, Card, pixelName, rng, wrap, fit, textWidth, shortHash, fmt, month, range, icon, iconSvg, mix } from './lib.mjs';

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
function title(c, label, right) {
  return c.text(48, 66, label, { size: 30, weight: 700, cls: c.anim('fade', 0.05) }) +
    (right ? c.text(c.w - 48, 66, right, { size: 17, fill: c.th.muted, anchor: 'end', cls: c.anim('fade', 0.15) }) : '');
}
const sq = (x, y, s, fill, cls = '', rx = 2) => `<rect x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" width="${s}" height="${s}" rx="${rx}" fill="${fill}"${cls ? ` class="${cls}"` : ''}/>`;

// ---------- cards ----------
async function header(th) {
  const c = new Card({ w: 1280, h: 420, T: 14, theme: th });
  let body = '';
  // left: the photo as a 40 x 40 grid; empty squares are a pattern, the face pops in over it diagonally
  const { N, cells } = photo, cell = 8.5, s = 7, X = 52, Y = 40;
  body += `<defs><pattern id="pg" x="${X}" y="${Y}" width="${cell}" height="${cell}" patternUnits="userSpaceOnUse">${sq(0, 0, s, th.sq[0], '', 1.5)}</pattern></defs>`;
  body += `<rect x="${X}" y="${Y}" width="${N * cell}" height="${N * cell}" fill="url(#pg)"/>`;
  cells.forEach((v, i) => {
    if (v < 0) return;
    // light theme: dark parts get the strong shades, and a curve keeps skin and highlights off the palest steps;
    // dark theme: bright parts get the bright shades. Either way the photo reads as a face.
    const col = i % N, row = Math.floor(i / N), shade = Math.min(6, Math.floor((th.mode === 'light' ? (1 - v) ** 0.7 : v) * 7));
    body += sq(X + col * cell, Y + row * cell, s, th.shades[shade], c.anim('pop', 0.1 + (col + row) * 0.022), 1.5);
  });
  // right: the name in a 5x7 font on a contribution graph
  const { cells: lit, width } = pixelName(config.name);
  const cols = Math.max(26, width + 6), RX = 460, avail = 1232 - RX, g = Math.min(30, Math.floor(avail / cols)), gs = Math.round(g * 0.8);
  const m = Math.floor((cols - width) / 2), on = new Set(lit.map(({ col, row }) => (col + m) + ',' + row));
  const role = wrap(config.role, Math.floor((avail - 10) / (24 * 0.6)), 2);
  const blockH = 7 * g + 34 + role.length * 34 + 40, GY = Math.round((420 - blockH) / 2);
  const r = rng('name:' + config.name), pick = () => { const x = r(); return x < 0.35 ? 0 : x < 0.6 ? 1 : x < 0.8 ? 2 : x < 0.92 ? 3 : 4; };
  let clip = '';
  for (let col = 0; col < cols; col++) for (let row = 0; row < 7; row++) {
    const x = RX + col * g, y = GY + row * g, from = pick(), isName = on.has(col + ',' + row);
    const to = isName ? 4 : (r() < 0.22 ? 1 : 0);
    const cls = c.cls(c.anim('pop', 0.1 + col * 0.03 + row * 0.012), from !== to && c.anim('fill', 1.3 + col * 0.055, { from: th.sq[from], to: th.sq[to] }));
    body += sq(x, y, gs, th.sq[to], cls, 3);
    if (isName) clip += `<rect x="${x}" y="${y}" width="${gs}" height="${gs}" rx="3"/>`;
  }
  const gw = cols * g, sw = 180, ty = GY + 7 * g + 46;
  body += `<defs><clipPath id="nm">${clip}</clipPath><linearGradient id="sw"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${th.mode === 'light' ? 0.6 : 0.5}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`;
  body += `<g clip-path="url(#nm)"><rect x="${RX - sw}" y="${GY}" width="${sw}" height="${7 * g}" fill="url(#sw)" opacity="0" class="${c.anim('sweep', 3.1, { d: 1.2, dx: gw + sw })}"/></g>`;
  role.forEach((line, i) => { body += c.text(RX, ty + i * 34, line, { size: 24, cls: c.anim('fade', 2.9 + i * 0.12) }); });
  const ly = ty + role.length * 34 + 12;
  body += sq(RX, ly - 15, 12, accent(th), c.anim('pop', 3.3), 2) + c.text(RX + 24, ly, config.location, { size: 20, fill: th.muted, cls: c.anim('fade', 3.35) });
  return c.svg(body, { title: `${config.fullName}`, desc: `${config.fullName}: ${config.role}. ${config.location}.` });
}

async function about(th) {
  const items = config.about, step = 62, top = 120, h = top + (items.length - 1) * step + 64;
  const c = new Card({ w: 1280, h, theme: th });
  let body = '';
  [th.sq[4], th.sq[3], th.sq[2]].forEach((f, i) => { body += sq(28 + i * 22, 24, 13, f, c.anim('pop', 0.05 + i * 0.08), 3); });
  body += c.text(104, 36, `~/${config.username.toLowerCase()} $ git log --graph --oneline`, { size: 17, fill: th.muted, cls: c.anim('fade', 0.2) });
  body += `<rect x="1" y="58" width="1278" height="1" fill="${th.border}"/>`;
  const GX = 64, size = 22, cw = size * 0.6, dates = items.map((it) => it.date), dw = Math.max(...dates.map((d) => textWidth(d, 20)));
  items.forEach((it, i) => {
    const y = top + i * step, t = 0.45 + i * 0.6, mid = y - 7;
    body += sq(GX - 9, mid - 9, 18, accent(th), c.anim('pop', t), 4);
    if (i < items.length - 1) for (let k = 0, n = Math.floor((step - 24) / 9); k < n; k++)
      body += sq(GX - 3, mid + 14 + k * 9, 6, th.sq[2], c.anim('pop', t + 0.12 + k * 0.05), 1.5);
    let x = 100;
    const hash = shortHash(it.message);
    body += c.text(x, y, hash, { size, weight: 700, fill: accent(th), cls: c.anim('fade', t + 0.1) }); x += (hash.length + 1) * cw;
    if (i === 0) { const deco = '(HEAD -> main)'; body += c.text(x, y, deco, { size, weight: 700, fill: th.text, cls: c.anim('fade', t + 0.18) }); x += (deco.length + 1) * cw; }
    const max = Math.floor((1232 - dw - 32 - x) / cw);
    body += c.text(x, y, fit(it.message, max), { size, cls: c.anim('fade', t + 0.25) });
    body += c.text(1232, y, it.date, { size: 20, fill: th.muted, anchor: 'end', cls: c.anim('fade', t + 0.3) });
  });
  return c.svg(body, { title: 'About', desc: 'Recent commits about me: ' + items.map((it) => `${it.message} (${it.date})`).join('; ') + '.' });
}

async function stack(th) {
  const tools = config.stack.slice(0, 16), rows = Math.ceil(tools.length / 8), tile = 134, gap = 16, top = 96;
  const c = new Card({ w: 1280, h: top + rows * tile + (rows - 1) * gap + 44, theme: th });
  let body = title(c, 'Stack', `${tools.length} tools I build with`);
  tools.forEach((tool, i) => {
    const x = 48 + (i % 8) * (tile + gap), y = top + Math.floor(i / 8) * (tile + gap), ic = icon(tool.icon || tool.name.toLowerCase());
    body += `<g class="${c.anim('flip', 0.3 + i * 0.12)}">` +
      `<rect x="${x}" y="${y}" width="${tile}" height="${tile}" rx="10" fill="${th.sq[0]}" stroke="${th.border}"/>` +
      iconSvg(ic, x + tile / 2 - 22, y + 26, 44, th.text) +
      c.text(x + tile / 2, y + 108, fit(tool.name, 14), { size: 15, anchor: 'middle' }) + '</g>';
  });
  return c.svg(body, { title: 'Stack', desc: 'Stack: ' + tools.map((t) => t.name).join(', ') + '.' });
}

const blocksFor = (n) => (n <= 0 ? 0 : Math.min(10, 1 + Math.floor(2.2 * Math.log10(n))));
async function stats(th) {
  const c = new Card({ w: 630, h: 420, theme: th });
  const T = data.totals, list = [['commits', T.commits], ['PRs', T.pullRequests], ['issues', T.issues], ['stars', T.stars], ['repos', T.repos]]
    .map(([label, n]) => [n === 1 ? label.replace(/s$/, '') : label, n]);
  let body = title(c, 'Activity', sample ? '' : 'all time');
  if (sample) body += c.sampleTag();
  const base = 342, b = 18, step = 22;
  list.forEach(([label, n], i) => {
    const cx = 40 + 55 + i * 110, x0 = cx - 31, nb = blocksFor(n), t0 = 0.3 + i * 0.2;
    for (let row = 0; row < nb; row++) for (let k = 0; k < 3; k++) {
      const fill = th.sq[Math.min(4, 2 + Math.floor(row / Math.max(1, nb) * 3))];
      body += sq(x0 + k * 22, base - (row + 1) * step + (step - b), b, fill, c.anim('drop', t0 + row * 0.07 + k * 0.02, { h: 50 }), 3);
    }
    if (!nb) body += `<rect x="${x0}" y="${base - b}" width="62" height="${b}" rx="3" fill="none" stroke="${th.border}" stroke-dasharray="3 3"/>`;
    const ny = base - Math.max(1, nb) * step - 10;
    body += c.text(cx, ny, fmt(n), { size: 24, weight: 700, anchor: 'middle', cls: c.anim('fade', t0 + nb * 0.07 + 0.25) });
    body += c.text(cx, 378, label, { size: 17, fill: th.muted, anchor: 'middle', cls: c.anim('fade', 0.2 + i * 0.1) });
  });
  return c.svg(body, { title: 'Activity', desc: `Activity, all time: ${list.map(([l, n]) => `${fmt(n)} ${l}`).join(', ')}. Bar heights use a log scale.${sample ? ' Sample data.' : ''}` });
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
  const colors = [th.sq[4], th.sq[3], th.sq[2], th.sq[1], mix(th.sq[0], th.muted, 0.45), mix(th.sq[0], th.muted, 0.25)];
  let body = title(c, 'Languages', sample ? '' : 'by code size');
  if (sample) body += c.sampleTag();
  const X = 48, Y = 104, g = 25, s = 21;
  let k = 0;
  rows.forEach((l, li) => { for (let n = 0; n < counts[li]; n++, k++) body += sq(X + (k % 10) * g, Y + Math.floor(k / 10) * g, s, colors[li], c.anim('pop', 0.3 + k * 0.018), 3); });
  rows.forEach((l, i) => {
    const y = 134 + i * 40, t = 0.5 + i * 0.25;
    body += sq(326, y - 15, 18, colors[i], c.anim('pop', t), 3);
    body += c.text(356, y, fit(l.name, 13), { size: 19, cls: c.anim('fade', t + 0.05) });
    body += c.text(590, y, exact[i].toFixed(1) + '%', { size: 19, fill: th.muted, anchor: 'end', cls: c.anim('fade', t + 0.1) });
  });
  return c.svg(body, { title: 'Languages', desc: 'Languages by code size: ' + rows.map((l, i) => `${l.name} ${exact[i].toFixed(1)}%`).join(', ') + `.${sample ? ' Sample data.' : ''}` });
}

function streaks(days) {
  let best = { len: 0 }, run = null;
  days.forEach((d, i) => {
    if (d.count > 0) { run = run ? { ...run, end: i, len: run.len + 1 } : { start: i, end: i, len: 1 }; if (run.len > best.len) best = run; }
    else run = null;
  });
  let last = days.length - 1; if (days[last]?.count === 0) last--;          // today may still be empty
  let cur = { len: 0 }; for (let i = last; i >= 0 && days[i].count > 0; i--) cur = { start: i, end: last, len: cur.len + 1 };
  return { best, cur };
}
async function streak(th) {
  const c = new Card({ w: 1280, h: 330, T: 14, theme: th });
  const days = data.calendar.days, { best, cur } = streaks(days), X = 48, Y = 124, g = 16, s = 13;
  let body = title(c, 'Contributions', sample ? '' : 'last 12 months');
  if (sample) body += c.sampleTag();
  const pos = days.map((d, i) => { const wd = new Date(d.date + 'T00:00:00Z').getUTCDay(), first = new Date(days[0].date + 'T00:00:00Z').getUTCDay(); const n = i + first; return { col: Math.floor(n / 7), row: wd }; });
  let lastMonth = '';
  days.forEach((d, i) => {
    const { col, row } = pos[i];
    if (row === 0 || i === 0) { const mo = month(d.date); if (mo !== lastMonth && Number(d.date.slice(8, 10)) <= 7 && col < 52) { body += c.text(X + col * g, Y - 12, mo, { size: 14, fill: th.muted, cls: c.anim('fade', 0.1 + col * 0.02) }); } lastMonth = mo; }
    body += sq(X + col * g, Y + row * g, s, th.sq[d.level], c.anim('pop', 0.2 + col * 0.025 + row * 0.01), 2.5);
  });
  // the longest streak lights up one day at a time
  const stepT = best.len ? Math.min(0.09, 2.2 / best.len) : 0, t0 = 1.9;
  for (let i = best.start ?? 0, j = 0; best.len && i <= best.end; i++, j++) {
    const { col, row } = pos[i];
    body += `<rect x="${X + col * g - 1}" y="${Y + row * g - 1}" width="${s + 2}" height="${s + 2}" rx="3" fill="${accent(th)}" stroke="${th.text}" stroke-width="1.2" class="${c.anim('pop', t0 + j * stepT)}"/>`;
  }
  // legend
  const ly = Y + 7 * g + 30;
  body += c.text(X, ly, 'Less', { size: 14, fill: th.muted, cls: c.anim('fade', 1.4) });
  th.sq.forEach((f, i) => { body += sq(X + 46 + i * g, ly - 12, s, f, c.anim('pop', 1.4 + i * 0.05), 2.5); });
  body += c.text(X + 46 + 5 * g + 6, ly, 'More', { size: 14, fill: th.muted, cls: c.anim('fade', 1.7) });
  body += sq(X + 46 + 5 * g + 58, ly - 12, s, accent(th), c.anim('pop', 1.75), 2.5) + c.text(X + 46 + 5 * g + 78, ly, 'longest streak', { size: 14, fill: th.muted, cls: c.anim('fade', 1.8) });
  // numbers
  const R = 938, d = (i) => days[i]?.date;
  const blocks = [
    [fmt(data.calendar.total), 'contributions', range(days[0].date, days[days.length - 1].date), 0.6],
    [`${cur.len} day${cur.len === 1 ? '' : 's'}`, 'current streak', cur.len ? range(d(cur.start), d(cur.end)) : 'no contributions today or yesterday', 0.9],
    [`${best.len} day${best.len === 1 ? '' : 's'}`, 'longest streak', best.len ? range(d(best.start), d(best.end)) : '–', t0 + best.len * stepT],
  ];
  blocks.forEach(([big, label, dates, t], i) => {
    const y = 110 + i * 72;
    body += c.text(R, y, big, { size: 28, weight: 700, fill: i === 2 ? accent(th) : th.text, cls: c.anim('fade', t) });
    body += c.text(R + textWidth(big, 28) + 12, y, label, { size: 17, cls: c.anim('fade', t + 0.05) });
    body += c.text(R, y + 26, dates, { size: 15, fill: th.muted, cls: c.anim('fade', t + 0.1) });
  });
  const desc = `${fmt(data.calendar.total)} contributions in the last year. Current streak ${cur.len} days${cur.len ? ` (${range(d(cur.start), d(cur.end))})` : ''}. Longest streak ${best.len} days${best.len ? ` (${range(d(best.start), d(best.end))})` : ''}.${sample ? ' Sample data.' : ''}`;
  return c.svg(body, { title: 'Contributions', desc });
}

async function projectsHead(th) {
  const c = new Card({ w: 1280, h: 120, theme: th });
  let body = c.text(48, 74, 'Projects', { size: 34, weight: 700, cls: c.anim('fade', 0.05) });
  body += c.text(48 + textWidth('Projects', 34) + 24, 74, 'click a card to open the repository', { size: 17, fill: th.muted, cls: c.anim('fade', 0.3) });
  config.projects.slice(0, 4).forEach((_, i) => { body += sq(1232 - (4 - i) * 30 + 6, 48, 24, th.sq[4 - i], c.anim('pop', 0.2 + i * 0.12), 4); });
  return c.svg(body, { title: 'Projects', desc: 'Projects: ' + config.projects.map((p) => p.name).join(', ') + '.' });
}

async function project(th, p, i) {
  const c = new Card({ w: 630, h: 230, theme: th });
  const r = rng('project:' + p.name);
  let body = sq(40, 46, 18, accent(th), c.anim('pop', 0.1), 3) + c.text(70, 63, fit(p.name, 22), { size: 28, weight: 700, cls: c.anim('fade', 0.15) });
  for (let k = 0; k < 9; k++) body += sq(590 - (9 - k) * 15, 47, 12, th.sq[[0, 1, 2, 3, 4][Math.floor(r() * 5)]], c.anim('pop', 0.2 + k * 0.06), 2);
  wrap(p.description, 50, 3).forEach((line, k) => { body += c.text(40, 108 + k * 27, line, { size: 18, fill: th.text, cls: c.anim('fade', 0.4 + k * 0.1) }); });
  let x = 40; const y = 200;
  body += sq(x, y - 13, 14, accent(th), c.anim('pop', 0.8), 3) + c.text(x + 22, y, p.language, { size: 16, cls: c.anim('fade', 0.85) });
  x += 22 + textWidth(p.language, 16) + 22;
  (p.tags || []).slice(0, 3).forEach((tag, k) => {
    const w = textWidth(tag, 14) + 18;
    body += `<g class="${c.anim('fade', 0.95 + k * 0.1)}"><rect x="${x}" y="${y - 18}" width="${w}" height="25" rx="4" fill="none" stroke="${th.border}"/>` + c.text(x + 9, y, tag, { size: 14, fill: th.muted }) + '</g>';
    x += w + 8;
  });
  return c.svg(body, { title: p.name, desc: `${p.name}: ${p.description} Main language: ${p.language}.` });
}

async function link(th, l) {
  const c = new Card({ w: 300, h: 96, theme: th });
  const ic = icon(l.icon || l.label.toLowerCase());
  let body = `<rect x="22" y="20" width="56" height="56" rx="8" fill="${th.sq[0]}" stroke="${th.border}" class="${c.anim('pop', 0.1)}"/>`;
  body += `<g class="${c.anim('fade', 0.3, { dy: 0 })}">${iconSvg(ic, 34, 32, 32, accent(th))}</g>`;
  body += c.text(98, 57, fit(l.label, 12), { size: 24, weight: 700, cls: c.anim('fade', 0.4) });
  return c.svg(body, { title: l.label, desc: `${l.label}: ${l.url.replace(/^mailto:/, '')}` });
}

async function footer(th) {
  const c = new Card({ w: 1280, h: 200, theme: th });
  const size = 22, cw = size * 0.6, cmd = 'git push origin main';
  let body = c.text(48, 70, '$', { size, fill: th.muted, cls: c.anim('fade', 0.1, { dy: 0 }) });
  [...cmd].forEach((ch, i) => { if (ch !== ' ') body += c.text(48 + (i + 2) * cw, 70, ch, { size, cls: c.anim('show', 0.35 + i * 0.06) }); });
  const t0 = 0.35 + cmd.length * 0.06 + 0.3;
  for (let i = 0; i < 48; i++) body += sq(48 + i * 24.3, 96, 18, th.sq[1 + Math.min(3, Math.floor(i / 12))], c.anim('pop', t0 + i * 0.035), 3);
  const t1 = t0 + 48 * 0.035 + 0.3;
  body += c.text(48, 160, 'Everything up-to-date', { size, weight: 700, fill: accent(th), cls: c.anim('fade', t1) });
  body += c.text(1232, 160, 'cards redrawn daily by GitHub Actions', { size: 15, fill: th.muted, anchor: 'end', cls: c.anim('fade', t1 + 0.2) });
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
  ...config.projects.slice(0, 4).map((p, i) => ({ id: `project-${i + 1}-${slug(p.name)}`, make: (th) => project(th, p, i) })),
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
