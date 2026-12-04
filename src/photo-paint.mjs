import sharp from 'sharp';
import { clearance } from './relief.mjs';

// Read the subject straight from the photo: tighten the vision outline to the
// real silhouette and quantize its colors into a few flat paper tones.

const WORK = 360;

export function douglasPeucker(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length); keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1, index = -1;
    const [ax, ay] = points[a], [bx, by] = points[b], len = Math.hypot(bx - ax, by - ay) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - points[i][1]) - (ax - points[i][0]) * (by - ay)) / len;
      if (d > best) { best = d; index = i; }
    }
    if (best > tolerance) { keep[index] = 1; stack.push([a, index], [index, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

// Moore-neighbour boundary trace of the largest blob, as pixel corners.
export function trace(mask, w, h) {
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x];
  let start = -1;
  for (let i = 0; i < w * h && start < 0; i++) if (mask[i]) start = i;
  if (start < 0) return [];
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  let x = start % w, y = Math.floor(start / w), dir = 6;
  const sx = x, sy = y, out = [];
  for (let guard = 0; guard < w * h * 4; guard++) {
    out.push([x + .5, y + .5]);
    let found = false;
    for (let k = 0; k < 8; k++) {
      const d = (dir + 6 + k) % 8, nx = x + dirs[d][0], ny = y + dirs[d][1];
      if (at(nx, ny)) { x = nx; y = ny; dir = d; found = true; break; }
    }
    if (!found || (x === sx && y === sy)) break;
  }
  return out;
}

function largestComponent(mask, w, h) {
  const label = new Int32Array(w * h).fill(-1);
  let best = -1, bestSize = 0, id = 0;
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || label[i] >= 0) continue;
    const stack = [i]; label[i] = id; let size = 0;
    while (stack.length) {
      const j = stack.pop(); size++;
      const x = j % w, y = (j - x) / w;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const k = ny * w + nx;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && mask[k] && label[k] < 0) { label[k] = id; stack.push(k); }
      }
    }
    if (size > bestSize) { bestSize = size; best = id; }
    id++;
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = label[i] === best ? 1 : 0;
  // Fill holes: anything not reachable from the border is inside.
  const outside = new Uint8Array(w * h), stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const j = stack.pop();
    if (outside[j] || out[j]) continue;
    outside[j] = 1;
    const x = j % w, y = (j - x) / w;
    if (x > 0) stack.push(j - 1); if (x < w - 1) stack.push(j + 1);
    if (y > 0) stack.push(j - w); if (y < h - 1) stack.push(j + w);
  }
  for (let i = 0; i < w * h; i++) if (!outside[i]) out[i] = 1;
  return out;
}

function smooth(mask, w, h, radius, passes) {
  let cur = mask;
  for (let p = 0; p < passes; p++) {
    const next = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let on = 0, all = 0;
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        all++; on += cur[ny * w + nx];
      }
      next[y * w + x] = on * 2 > all ? 1 : 0;
    }
    cur = next;
  }
  return cur;
}

const toLab = (r, g, b) => {
  const f = c => { c /= 255; return c > .04045 ? ((c + .055) / 1.055) ** 2.4 : c / 12.92; };
  const [R, G, B] = [f(r), f(g), f(b)];
  const g3 = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const X = g3((R * .4124 + G * .3576 + B * .1805) / .9505), Y = g3(R * .2126 + G * .7152 + B * .0722),
    Z = g3((R * .0193 + G * .1192 + B * .9505) / 1.089);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
};

function kmeans(samples, k) {
  // Deterministic farthest-point seeding, then Lloyd iterations.
  const centers = [samples[Math.floor(samples.length / 2)].lab.slice()];
  while (centers.length < k) {
    let best = null, far = -1;
    for (let i = 0; i < samples.length; i += 7) {
      const d = Math.min(...centers.map(c => (c[0] - samples[i].lab[0]) ** 2 + (c[1] - samples[i].lab[1]) ** 2 + (c[2] - samples[i].lab[2]) ** 2));
      if (d > far) { far = d; best = samples[i]; }
    }
    centers.push(best.lab.slice());
  }
  const assign = new Int32Array(samples.length);
  for (let it = 0; it < 12; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    samples.forEach((s, i) => {
      let bi = 0, bd = Infinity;
      centers.forEach((c, j) => {
        const d = (c[0] - s.lab[0]) ** 2 + (c[1] - s.lab[1]) ** 2 + (c[2] - s.lab[2]) ** 2;
        if (d < bd) { bd = d; bi = j; }
      });
      assign[i] = bi;
      sum[bi][0] += s.lab[0]; sum[bi][1] += s.lab[1]; sum[bi][2] += s.lab[2]; sum[bi][3]++;
    });
    sum.forEach((s, j) => { if (s[3]) centers[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  return assign;
}

const hex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/**
 * @param {Buffer} image  oriented JPEG
 * @param {number[][]} outline  vision outline on the 0–1000 photo grid
 * @param {{colors?:number, occluders?:number[][]}} [options]  occluder boxes on the 0–1000 grid
 * @returns {Promise<{outline:number[][], width:number, height:number,
 *   label:(x:number,y:number)=>number, palette:string[]}>} outline and lookup in photo pixels
 */
export async function readSubject(image, outline, { colors = 7, occluders = [] } = {}) {
  const meta = await sharp(image).metadata();
  const scale = WORK / Math.max(meta.width, meta.height);
  const w = Math.round(meta.width * scale), h = Math.round(meta.height * scale);
  const { data } = await sharp(image).resize(w, h, { fit: 'fill' }).blur(.6).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const poly = outline.map(([x, y]) => [x * w / 1000, y * h / 1000]);
  const px = poly.map(p => p[0]), py = poly.map(p => p[1]);
  const size = Math.max(Math.max(...px) - Math.min(...px), Math.max(...py) - Math.min(...py));
  const sure = size * .05, band = size * .045;

  // Color histograms of the confident inside and outside, then classify the
  // uncertain band around the vision outline.
  const sd = new Float32Array(w * h);
  const bins = 16, bin = i => (data[i * 3] >> 4) * 256 + (data[i * 3 + 1] >> 4) * 16 + (data[i * 3 + 2] >> 4);
  const fg = new Float32Array(bins ** 3).fill(.5), bg = new Float32Array(bins ** 3).fill(.5);
  let nf = 0, nb = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, d = clearance([x + .5, y + .5], poly);
    sd[i] = d;
    if (d > sure) { fg[bin(i)]++; nf++; } else if (d < -band) { bg[bin(i)]++; nb++; }
  }
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (sd[i] > sure) mask[i] = 1;
    else if (sd[i] >= -band) mask[i] = fg[bin(i)] / nf > bg[bin(i)] / nb * (sd[i] > 0 ? .6 : 1.6) ? 1 : 0;
  }
  const blob = largestComponent(smooth(mask, w, h, 2, 2), w, h);

  // Occluders (a holding hand): hide the box, and pixels near it whose color
  // belongs to the occluder rather than to the rest of the subject.
  const hidden = new Uint8Array(w * h);
  const boxes = occluders.map(([l, t, r, b]) => [l * w / 1000, t * h / 1000, r * w / 1000, b * h / 1000]);
  if (boxes.length) {
    const inBox = (x, y, grow) => boxes.some(([l, t, r, b]) => {
      const gx = (r - l) * grow, gy = (b - t) * grow;
      return x >= l - gx && x <= r + gx && y >= t - gy && y <= b + gy;
    });
    const occ = new Float32Array(bins ** 3).fill(.5), rest = new Float32Array(bins ** 3).fill(.5);
    let no = 0, nr = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (inBox(x, y, 0)) { occ[bin(i)]++; no++; hidden[i] = 1; }
      else if (blob[i] && !inBox(x, y, .5)) { rest[bin(i)]++; nr++; }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!hidden[i] && inBox(x, y, .5) && occ[bin(i)] / no > rest[bin(i)] / nr * 2.5) hidden[i] = 1;
    }
  }
  const traced = douglasPeucker(trace(blob, w, h), size * .007);

  // Quantize the subject into a few tones in Lab, merging tiny clusters.
  const samples = [];
  for (let i = 0; i < w * h; i++) if (blob[i] && !hidden[i]) samples.push({ i, lab: toLab(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]) });
  const assign = kmeans(samples, colors);
  // Merge shading splits of one material (lit and shadowed fur) and slivers.
  const lab = Array.from({ length: colors }, () => [0, 0, 0, 0]);
  samples.forEach((s, j) => { const c = lab[assign[j]]; c[0] += s.lab[0]; c[1] += s.lab[1]; c[2] += s.lab[2]; c[3]++; });
  const mean = lab.map(c => c[3] ? [c[0] / c[3], c[1] / c[3], c[2] / c[3], c[3]] : null);
  const root = mean.map((_, j) => j);
  const find = j => root[j] === j ? j : (root[j] = find(root[j]));
  for (let changed = true; changed;) {
    changed = false;
    let best = null, gap = Infinity;
    for (let a = 0; a < colors; a++) for (let b = a + 1; b < colors; b++) {
      if (!mean[a] || !mean[b] || find(a) !== a || find(b) !== b) continue;
      const chroma = Math.hypot(mean[a][1] - mean[b][1], mean[a][2] - mean[b][2]);
      const dl = Math.abs(mean[a][0] - mean[b][0]);
      const small = Math.min(mean[a][3], mean[b][3]) < samples.length * .015;
      const d = chroma * 1.6 + dl * .55 - (small ? 30 : 0);
      if (d < gap) { gap = d; best = [a, b]; }
    }
    if (best && gap < 18) {
      const [a, b] = best, wa = mean[a][3], wb = mean[b][3];
      mean[a] = [0, 1, 2].map(i => (mean[a][i] * wa + mean[b][i] * wb) / (wa + wb)).concat(wa + wb);
      root[b] = a; mean[b] = null; changed = true;
    }
  }
  for (let j = 0; j < assign.length; j++) assign[j] = find(assign[j]);
  const counts = new Array(colors).fill(0), rgb = Array.from({ length: colors }, () => [0, 0, 0]);
  samples.forEach((s, j) => { counts[assign[j]]++; for (let c = 0; c < 3; c++) rgb[assign[j]][c] += data[s.i * 3 + c]; });
  const labels = new Int16Array(w * h).fill(-1);
  samples.forEach((s, j) => { labels[s.i] = assign[j]; });
  for (let i = 0; i < w * h; i++) if (hidden[i]) labels[i] = -2;
  // White-balance against the lightest near-neutral tone (warm or cool light
  // otherwise turns white fur beige), then lift saturation slightly so the
  // flat paper colors read clearly.
  const means = rgb.map((c, j) => counts[j] ? c.map(v => v / counts[j]) : [128, 128, 128]);
  const light = means.map((c, j) => ({ c, j, lab: toLab(...c) })).filter(({ j, lab }) => counts[j] > samples.length * .03 &&
    Math.hypot(lab[1], lab[2]) < 28 && lab[0] > 55).sort((a, b) => b.lab[0] - a.lab[0])[0];
  const gain = light ? light.c.map(v => Math.max(...light.c) / Math.max(1, v)) : [1, 1, 1];
  const palette = means.map(c => {
    const balanced = c.map((v, i) => v * gain[i]), grey = (balanced[0] + balanced[1] + balanced[2]) / 3;
    return hex(balanced.map(v => grey + (v - grey) * 1.15));
  });
  return {
    outline: traced.map(([x, y]) => [x / scale, y / scale]), width: meta.width, height: meta.height, palette,
    counts,
    label: (x, y) => {
      const ix = Math.floor(x * scale), iy = Math.floor(y * scale);
      return ix < 0 || iy < 0 || ix >= w || iy >= h ? -1 : labels[iy * w + ix];
    },
  };
}
