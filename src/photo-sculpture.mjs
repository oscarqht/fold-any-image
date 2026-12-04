import { buildKit } from './geometry.mjs';
import { readSubject } from './photo-paint.mjs';
import { clearance, inflate } from './relief.mjs';

const finite = Number.isFinite;
const cap = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
const hex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const HEIGHT = 120;
const area = p => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;

function simplify(outline, limit, edge) {
  const points = outline.slice();
  while (points.length > 5) {
    const error = points.map((b, i) => {
      const a = points[(i + points.length - 1) % points.length], c = points[(i + 1) % points.length];
      const bend = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / Math.max(.01, distance(a, c));
      return points.length > limit || bend < .25 || Math.min(distance(a, b), distance(b, c)) < edge ? bend : Infinity;
    });
    const best = Math.min(...error);
    if (!Number.isFinite(best)) break;
    points.splice(error.indexOf(best), 1);
  }
  return points;
}

// Rasterize the photo's color labels onto a mm grid, then clean speckle.
function paintMap(subject, toPhoto, rim, cell) {
  const xs = rim.map(p => p[0]), ys = rim.map(p => p[1]);
  const x0 = Math.min(...xs) - cell, y0 = Math.min(...ys) - cell;
  const cols = Math.ceil((Math.max(...xs) - x0) / cell) + 2, rows = Math.ceil((Math.max(...ys) - y0) / cell) + 2;
  const grid = new Int16Array(cols * rows).fill(-1);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const tally = new Map();
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const p = [x0 + (c + (i + .5) / 3) * cell, y0 + (r + (j + .5) / 3) * cell];
      if (clearance(p, rim) < -cell * .5) continue;
      const k = subject.label(...toPhoto(p));
      if (k >= 0) tally.set(k, (tally.get(k) ?? 0) + 1);
    }
    let best = -1, n = 0;
    for (const [k, m] of tally) if (m > n) { best = k; n = m; }
    grid[r * cols + c] = best;
  }
  // Fill cells hidden by an occluder (a holding hand) from their neighbors.
  const inside = (r, c) => clearance([x0 + (c + .5) * cell, y0 + (r + .5) * cell], rim) > -cell * .5;
  for (let guard = 0; guard < 60; guard++) {
    const prev = grid.slice();
    let open = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (prev[r * cols + c] >= 0 || !inside(r, c)) continue;
      open++;
      const tally = new Map();
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc, k = rr >= 0 && rr < rows && cc >= 0 && cc < cols ? prev[rr * cols + cc] : -1;
        if (k >= 0) tally.set(k, (tally.get(k) ?? 0) + 1);
      }
      let best = -1, n = 0;
      for (const [k, m] of tally) if (m > n) { best = k; n = m; }
      grid[r * cols + c] = best;
    }
    if (!open) break;
  }
  for (let pass = 0; pass < 3; pass++) {
    const prev = grid.slice();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (prev[r * cols + c] < 0) continue;
      const tally = new Map();
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const k = prev[(r + dr) * cols + c + dc];
        if (r + dr >= 0 && r + dr < rows && c + dc >= 0 && c + dc < cols && k >= 0) tally.set(k, (tally.get(k) ?? 0) + 1);
      }
      let best = prev[r * cols + c], n = tally.get(best) ?? 0;
      for (const [k, m] of tally) if (m > n + 1) { best = k; n = m; }
      grid[r * cols + c] = best;
    }
  }
  const used = [...new Set(grid)].filter(k => k >= 0).sort((a, b) => a - b);
  const palette = used.map(k => subject.palette[k]);
  const cells = Array.from(grid, k => k < 0 ? '.' : used.indexOf(k).toString(16)).join('');
  // The body color is the one most of the silhouette edge is made of.
  const edgeCount = used.map(() => 0), anchors = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const k = grid[r * cols + c];
    if (k < 0) continue;
    const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dr, dc]) => {
      const rr = r + dr, cc = c + dc;
      return rr >= 0 && rr < rows && cc >= 0 && cc < cols ? grid[rr * cols + cc] : -1;
    });
    if (near.includes(-1)) edgeCount[used.indexOf(k)]++;
    else if (near.some(v => v !== k)) anchors.push([x0 + (c + .5) * cell, y0 + (r + .5) * cell]);
  }
  return { paint: { origin: [x0, y0], cell, cols, rows, palette, cells }, anchors,
    main: palette[edgeCount.indexOf(Math.max(...edgeCount))] };
}

function landmarks(response) {
  const list = Array.isArray(response?.bumps) ? response.bumps : [];
  return list.slice(0, 16).filter(b => Array.isArray(b) && b.length >= 4 && b.slice(0, 4).every(finite) &&
    b[0] >= 0 && b[0] <= 1000 && b[1] >= 0 && b[1] <= 1000 && b[2] > 0 && b[2] <= 400 && Math.abs(b[3]) <= 1 &&
    (b[4] === undefined || (finite(b[4]) && Math.abs(b[4]) <= 1)));
}

export async function planSculpture(response, image, subject) {
  const { outline, depth, color, marks } = response?.sculpture ?? Object.create(null);
  const point = p => Array.isArray(p) && p.slice(0, 2).length === 2 && p.slice(0, 2).every(n => finite(n) && n >= 0 && n <= 1000);
  if (!Array.isArray(outline) || outline.length < 3 || outline.length > 96 || !outline.every(p => point(p) && p.length === 2)) {
    throw new Error('Return an ordered outline of the subject on the 0–1000 photo grid.');
  }
  const occluders = (Array.isArray(response.sculpture.occluders) ? response.sculpture.occluders : []).slice(0, 4)
    .filter(o => Array.isArray(o) && o.length === 4 && o.every(n => finite(n) && n >= 0 && n <= 1000) && o[2] > o[0] && o[3] > o[1]);
  const read = await readSubject(image, outline, { occluders, colors: 6 });
  const { width, height } = read;
  const vision = outline.map(([x, y]) => [x * width / 1000, y * height / 1000]);
  // Trust the pixel silhouette only when it agrees with the vision outline.
  const ratio = read.outline.length >= 8 ? area(read.outline) / area(vision) : 0;
  const trace = ratio > .75 && ratio < 1.3 ? read.outline : vision;
  const xs = trace.map(p => p[0]), ys = trace.map(p => p[1]);
  const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
  const [sl, st, sr, sb] = subject.box;
  if (r - l < (sr - sl) * width * .45 || b - t < (sb - st) * height * .45 || (l + r) / 2 < sl * width || (l + r) / 2 > sr * width ||
      (t + b) / 2 < st * height || (t + b) / 2 > sb * height) throw new Error('Keep the sculpture centered on the selected subject, in full photo coordinates.');
  const mm = HEIGHT / Math.max(r - l, b - t);
  const toMm = ([x, y]) => [(x - (r + l) / 2) * mm, (b - y) * mm];
  const toPhoto = ([x, y]) => [x / mm + (r + l) / 2, b - y / mm];
  const grid = ([x, y]) => toMm([x * width / 1000, y * height / 1000]);
  const rim = trace.map(toMm);
  const bumps = landmarks(response.sculpture).map(([x, y, radius, lift, back]) => ({
    at: grid([x, y]), radius: cap(radius * Math.max(width, height) / 1000 * mm, 5, 40), lift: cap(lift, -.25, .6), back: cap(back ?? 0, -.2, .5),
  }));
  const ink = Array.isArray(marks) ? marks.slice(0, 14).filter(p => point(p) && p.length === 5 &&
    p.slice(2, 4).every(n => finite(n) && n > 0 && n <= 360) && hex(p[4])).map(p => [
      ...grid(p), cap(p[2] * width * mm / 1000, .5, 42), cap(p[3] * height * mm / 1000, .5, 42), p[4]]) : [];
  const d = finite(depth) ? cap(depth, 40, 85) : 60;

  let last;
  // Papercraft reads as a few large flat panels: keep the mesh coarse.
  for (const [rimBudget, edge, spacing] of [[28, 6, 20], [24, 7, 23], [20, 8, 26]]) {
    const hull = simplify(rim, rimBudget, edge);
    const { paint, main } = paintMap(read, toPhoto, hull, 2.5);
    const { features } = inflate({ outline: hull, bumps: bumps.filter(q => clearance(q.at, hull) > 2), depth: d, spacing });
    const boundsX = hull.map(p => p[0]);
    const ox = (Math.min(...boundsX) + Math.max(...boundsX)) / 2, oy = Math.min(...hull.map(p => p[1]));
    const shiftedInk = ink.filter(([x, y]) => clearance([x, y], hull) > 1).map(([x, y, ...rest]) => [x - ox, y - oy, ...rest]);
    try {
      return buildKit({ title: response.title || subject.label, sculpture: {
        outline: hull, features, depth: d, color: hex(main) ? main : hex(color) ? color : '#79716a', paint, marks: shiftedInk } });
    } catch (error) { last = error; }
  }
  throw last;
}
