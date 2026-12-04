import { Vector3 } from 'three';
import { buildKit } from './geometry.mjs';
import { douglasPeucker, readSubject, trace } from './photo-paint.mjs';

// Box-style paper figure: a few big blocks (head, body, limbs) sized and
// placed from the photo, with posterized flat-color artwork from the photo
// printed on the faces that look at the viewer.

const finite = Number.isFinite;
const cap = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
const SIDES = ['top', 'bottom', 'front', 'left', 'right'];
const HEIGHT = 110, ART = 30;

function readBlocks(response) {
  const list = Array.isArray(response?.blocks) ? response.blocks.slice(0, 12) : [];
  const box = b => Array.isArray(b) && b.length === 4 && b.every(n => finite(n) && n >= 0 && n <= 1000) && b[2] - b[0] >= 8 && b[3] - b[1] >= 8;
  const blocks = list.map((b, i) => ({
    name: typeof b?.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 32) : `Block ${i + 1}`,
    box: b?.box, parent: Number.isInteger(b?.parent) ? b.parent : -1, side: SIDES.includes(b?.side) ? b.side : 'top',
    depth: finite(b?.depth) && b.depth > 0 ? b.depth : null, forward: finite(b?.forward) ? cap(b.forward, -1, 1) : 0,
  }));
  if (blocks.length < 2 || !blocks.every(b => box(b.box)) || blocks[0].parent !== -1 ||
      blocks.slice(1).some((b, i) => b.parent < 0 || b.parent > i)) {
    throw new Error('Return 2–12 blocks with photo boxes; the first is the root and every other block attaches to an earlier one.');
  }
  return blocks;
}

// Posterize a photo region into a label grid (rows top-down), filling
// hidden or background cells from their neighbours and removing speckle.
function artGrid(read, [l, t, r, b], covered = []) {
  const aspect = (r - l) / (b - t);
  const cols = Math.max(6, Math.round(aspect >= 1 ? ART : ART * aspect)), rows = Math.max(6, Math.round(aspect >= 1 ? ART / aspect : ART));
  let grid = new Int16Array(cols * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const tally = new Map();
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const px = l + (x + (i + .5) / 2) / cols * (r - l), py = t + (y + (j + .5) / 2) / rows * (b - t);
      // Regions covered by a block in front are repainted from their surroundings.
      if (covered.some(([cl, ct, cr, cb]) => px > cl && px < cr && py > ct && py < cb)) continue;
      const k = read.label(px, py);
      if (k >= 0) tally.set(k, (tally.get(k) ?? 0) + 1);
    }
    let best = -1, n = 0;
    for (const [k, m] of tally) if (m > n) { best = k; n = m; }
    grid[y * cols + x] = best;
  }
  const near = (g, x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]
    .map(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < cols && y + dy < rows ? g[(y + dy) * cols + x + dx] : -1);
  const mode = list => {
    const tally = new Map();
    for (const k of list) if (k >= 0) tally.set(k, (tally.get(k) ?? 0) + 1);
    let best = -1, n = 0;
    for (const [k, m] of tally) if (m > n) { best = k; n = m; }
    return [best, n];
  };
  for (let guard = 0; guard < cols + rows && grid.includes(-1); guard++) {
    const prev = grid.slice();
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (prev[y * cols + x] < 0) grid[y * cols + x] = mode(near(prev, x, y))[0];
  }
  if (grid.includes(-1)) return null;
  return simplifyGrid(grid, cols, rows, near, mode);
}

const rgbOf = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));

// Paper-toy art is a few clean shapes: keep the four main colors of the
// region, then let small patches melt into whatever surrounds them.
function simplifyGrid(grid, cols, rows, near, mode) {
  for (let pass = 0; pass < 3; pass++) {
    const prev = grid.slice();
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const [k, n] = mode(near(prev, x, y));
      if (k !== prev[y * cols + x] && n >= 4) grid[y * cols + x] = k;
    }
  }
  // Absorb patches smaller than ~4% of the face into their surroundings.
  const minimum = Math.max(4, Math.round(cols * rows * .04));
  for (let round = 0; round < 6; round++) {
    const seen = new Int32Array(cols * rows).fill(-1);
    let changed = false;
    for (let i = 0; i < grid.length; i++) {
      if (seen[i] >= 0) continue;
      const k = grid[i], cells = [i], border = [];
      seen[i] = i;
      for (let c = 0; c < cells.length; c++) {
        const j = cells[c], x = j % cols, y = (j - x) / cols;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const n = ny * cols + nx;
          if (grid[n] === k) { if (seen[n] < 0) { seen[n] = i; cells.push(n); } } else border.push(grid[n]);
        }
      }
      if (cells.length < minimum && border.length) {
        const [to] = mode(border);
        for (const j of cells) grid[j] = to;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return { grid, cols, rows };
}

function limitColors(art, palette, keep = 4) {
  const { grid } = art, area = new Map();
  for (const k of grid) area.set(k, (area.get(k) ?? 0) + 1);
  const kept = [...area].sort((a, b) => b[1] - a[1]).slice(0, keep).map(([k]) => k);
  const nearest = k => kept.reduce((best, q) => {
    const d = rgbOf(palette[q]).reduce((s, v, i) => s + (v - rgbOf(palette[k])[i]) ** 2, 0);
    return d < best[1] ? [q, d] : best;
  }, [kept[0], Infinity])[0];
  for (let i = 0; i < grid.length; i++) if (!kept.includes(grid[i])) grid[i] = nearest(grid[i]);
  return art;
}

// Chaikin corner cutting turns stair-stepped cell outlines into soft shapes.
function soften(points, rounds = 2) {
  let p = points;
  for (let r = 0; r < rounds && p.length < 60; r++) {
    p = p.flatMap((a, i) => {
      const b = p[(i + 1) % p.length];
      return [[a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]];
    });
  }
  return p;
}

// Turn the label grid into flat polygons in [0,1]² (x right, y up),
// largest first so smaller shapes paint on top of the regions they sit in.
function artShapes({ grid, cols, rows }, palette) {
  const seen = new Uint8Array(cols * rows), parts = [];
  for (let i = 0; i < grid.length; i++) {
    if (seen[i]) continue;
    const k = grid[i], cells = [], stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop(); cells.push(j);
      const x = j % cols, y = (j - x) / cols;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const n = ny * cols + nx;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[n] && grid[n] === k) { seen[n] = 1; stack.push(n); }
      }
    }
    parts.push({ k, cells });
  }
  const area = new Map();
  for (const p of parts) area.set(p.k, (area.get(p.k) ?? 0) + p.cells.length);
  const base = [...area].sort((a, b) => b[1] - a[1])[0][0];
  const shapes = [];
  parts.sort((a, b) => b.cells.length - a.cells.length);
  for (const [index, { k, cells }] of parts.entries()) {
    if ((k === base && index === parts.findIndex(p => p.k === base)) || cells.length < 3) continue;
    // Trace on a 2x grid so outlines reach the cell edges, not their centres.
    const w = cols * 2 + 2, h = rows * 2 + 2, mask = new Uint8Array(w * h);
    for (const j of cells) {
      const x = j % cols, y = (j - x) / cols;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) mask[(y * 2 + 1 + dy) * w + x * 2 + 1 + dx] = 1;
    }
    const outline = soften(douglasPeucker(trace(mask, w, h), 1.3)).map(([x, y]) =>
      [cap((x - 1) / (cols * 2), 0, 1), cap(1 - (y - 1) / (rows * 2), 0, 1)]);
    if (outline.length >= 3 && outline.length <= 120) shapes.push({ color: palette[k], points: outline });
    if (shapes.length >= 80) break;
  }
  const edge = (pick) => {
    const tally = new Map();
    for (const j of pick) tally.set(grid[j], (tally.get(grid[j]) ?? 0) + 1);
    return palette[[...tally].sort((a, b) => b[1] - a[1])[0][0]];
  };
  // Sides take the dominant color of the outer quarter of the region.
  const cells = Array.from({ length: cols * rows }, (_, i) => i);
  const band = (test) => edge(cells.filter(i => test(i % cols, Math.floor(i / cols))));
  return {
    base: palette[base], shapes,
    sides: {
      top: band((x, y) => y < rows / 4), bottom: band((x, y) => y >= rows * .75),
      // Use both outer bands for both sides: one side is often hidden by a
      // limb, a shadow or a holding hand, and most subjects are symmetric.
      left: band((x) => x < cols / 4 || x >= cols * .75), right: band((x) => x < cols / 4 || x >= cols * .75),
    },
  };
}

function layout(blocks, depthPx) {
  // mm per photo pixel from the whole figure's front view.
  const top = Math.min(...blocks.map(b => b.px[1])), bottom = Math.max(...blocks.map(b => b.px[3]));
  const mm = HEIGHT / (bottom - top);
  const parts = [];
  for (const [i, b] of blocks.entries()) {
    const [l, t, r, d] = b.px;
    const w = cap((r - l) * mm * b.scale, 6, 125), h = cap((d - t) * mm * b.scale, 6, 125);
    const deep = cap((b.depth ? b.depth * depthPx : (r - l) * .8) * mm * b.scale, 6, 125);
    const part = { name: b.name, color: '#999999', size: [w, h, deep], taper: [1, 1], shift: [0, 0], colors: {}, marks: [] };
    if (i) {
      const p = blocks[b.parent], pp = parts[b.parent];
      const [pw, ph, pd] = pp.size;
      const cx = (l + r) / 2, cy = (t + d) / 2, pcx = (p.px[0] + p.px[2]) / 2, pcy = (p.px[1] + p.px[3]) / 2;
      const across = (c, pc, size, psize) => cap((c - pc) * mm / Math.max(.5, (psize - size) / 2), -1, 1);
      // Each side keeps the face footprint within its parent face.
      if (b.side === 'top' || b.side === 'bottom') {
        part.size = [Math.min(w, pw), h, Math.min(deep, pd)];
        part.mount = { part: b.parent + 1, face: b.side, at: [across(cx, pcx, part.size[0], pw), (b.side === 'top' ? -1 : 1) * b.forward], turn: 0 };
      } else if (b.side === 'front') {
        part.size = [Math.min(w, pw), Math.min(deep, pd * .9), Math.min(h, ph)];
        part.mount = { part: b.parent + 1, face: 'front', at: [across(cx, pcx, part.size[0], pw), across(pcy, cy, part.size[2], ph)], turn: 0 };
      } else {
        part.size = [Math.min(deep, pd), w, Math.min(h, ph)];
        part.mount = { part: b.parent + 1, face: b.side, at: [(b.side === 'left' ? 1 : -1) * b.forward, across(pcy, cy, part.size[2], ph)], turn: 0 };
      }
    }
    parts.push(part);
  }
  return parts;
}

// Faces whose outward normal points at the viewer get the artwork; the
// others take the color found along the matching edge of the photo region.
function paint(kit, parts, arts) {
  const dirs = { front: new Vector3(0, 0, 1), top: new Vector3(0, 1, 0), bottom: new Vector3(0, -1, 0),
    left: new Vector3(-1, 0, 0), right: new Vector3(1, 0, 0), back: new Vector3(0, 0, -1) };
  kit.parts.forEach((solid, i) => {
    const art = arts[i], part = parts[i];
    if (!art) return;
    part.color = art.base;
    for (const plane of solid.planes) {
      const n = plane.n.clone().transformDirection(solid.world);
      const [dir] = Object.entries(dirs).sort((a, b) => n.dot(b[1]) - n.dot(a[1]))[0];
      if (dir === 'front') {
        const [p0, p1, , p3] = plane.points.map(p => p.clone().applyMatrix4(solid.world));
        const du = p1.clone().sub(p0), dt = p3.clone().sub(p0);
        const xs = plane.points.map(p => p.clone().applyMatrix4(solid.world));
        const minX = Math.min(...xs.map(p => p.x)), maxX = Math.max(...xs.map(p => p.x));
        const minY = Math.min(...xs.map(p => p.y)), maxY = Math.max(...xs.map(p => p.y));
        const toFace = ([fx, fy]) => {
          const q = new Vector3(minX + fx * (maxX - minX), minY + fy * (maxY - minY), p0.z).sub(p0);
          return [cap(q.dot(du) / du.lengthSq(), 0, 1), cap(q.dot(dt) / dt.lengthSq(), 0, 1)];
        };
        part.colors[plane.name] = art.base;
        part.marks = art.shapes.map(s => ({ face: plane.name, shape: 'poly', color: s.color, points: s.points.map(toFace) }));
      } else part.colors[plane.name] = dir === 'back' ? art.sides.left : art.sides[dir];
    }
  });
}

export async function planBlocks(response, image, subject) {
  const blocks = readBlocks(response);
  const { outline } = response;
  const okOutline = Array.isArray(outline) && outline.length >= 3 && outline.length <= 96 &&
    outline.every(p => Array.isArray(p) && p.length === 2 && p.every(n => finite(n) && n >= 0 && n <= 1000));
  const union = [Math.min(...blocks.map(b => b.box[0])), Math.min(...blocks.map(b => b.box[1])),
    Math.max(...blocks.map(b => b.box[2])), Math.max(...blocks.map(b => b.box[3]))];
  const occluders = (Array.isArray(response.occluders) ? response.occluders : []).slice(0, 4)
    .filter(o => Array.isArray(o) && o.length === 4 && o.every(n => finite(n) && n >= 0 && n <= 1000) && o[2] > o[0] && o[3] > o[1]);
  const trace = okOutline ? outline : [[union[0], union[1]], [union[2], union[1]], [union[2], union[3]], [union[0], union[3]]];
  const read = await readSubject(image, trace, { occluders, colors: 6 });
  const { width, height } = read;
  const [sl, st, sr, sb] = subject.box, cx = (union[0] + union[2]) / 2000, cy = (union[1] + union[3]) / 2000;
  if (cx < sl || cx > sr || cy < st || cy > sb) throw new Error('Keep the blocks on the selected subject, in full photo coordinates.');
  for (const b of blocks) b.px = [b.box[0] * width / 1000, b.box[1] * height / 1000, b.box[2] * width / 1000, b.box[3] * height / 1000];
  const arts = blocks.map((b, i) => {
    const front = blocks.filter((c, j) => j > i && c.parent === i && c.side === 'front').map(c => c.px);
    const grid = artGrid(read, b.px, front);
    return grid && artShapes(limitColors(grid, read.palette), read.palette);
  });
  // Small printed details (eyes, buttons) go on the frontmost block that shows them.
  const marks = (Array.isArray(response.marks) ? response.marks : []).slice(0, 14).filter(m => Array.isArray(m) && m.length === 5 &&
    m.slice(0, 4).every(n => finite(n) && n >= 0 && n <= 1000) && m[2] > 0 && m[3] > 0 && /^#[0-9a-f]{6}$/i.test(m[4]));
  for (const [x, y, w, h, color] of marks) {
    const px = x * width / 1000, py = y * height / 1000;
    const i = blocks.findLastIndex((b, j) => arts[j] && px > b.px[0] && px < b.px[2] && py > b.px[1] && py < b.px[3]);
    if (i < 0) continue;
    const [l, t, r, b] = blocks[i].px, rx = w * width / 2000 / (r - l), ry = h * height / 2000 / (b - t);
    arts[i].shapes.push({ color, points: Array.from({ length: 16 }, (_, k) => [
      cap((px - l) / (r - l) + Math.cos(k * Math.PI / 8) * rx, 0, 1), cap(1 - (py - t) / (b - t) + Math.sin(k * Math.PI / 8) * ry, 0, 1)]) });
  }
  const title = (typeof response.title === 'string' && response.title.trim() ? response.title : subject.label).trim().slice(0, 52);
  let last;
  for (const b of blocks) b.scale = 1;
  for (let attempt = 0; attempt < 8; attempt++) {
    const parts = layout(blocks, width / 1000);
    try {
      const kit = buildKit({ title, parts });
      paint(kit, parts, arts);
      return buildKit({ title, parts });
    } catch (error) {
      last = error;
      // Shrink the block that does not fit or collides and try again.
      const culprit = blocks.slice(1).filter(b => error.message.includes(b.name)).at(-1) ?? blocks.at(-1);
      culprit.scale *= .85;
    }
  }
  throw last;
}
