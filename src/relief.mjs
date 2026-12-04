// Turn a silhouette plus a few landmark bumps into a dense, rounded relief.
// Heights come from an inflation of the outline (thick in the middle, thin at
// the rim) so the subject reads as a solid volume from every side, then the
// landmarks (nose, cheeks, paws, ...) are raised or recessed on top of it.

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function segment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Signed distance: positive inside the polygon. */
export function clearance(p, outline) {
  let inside = false, min = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < a[0] + (p[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])) inside = !inside;
    min = Math.min(min, segment(p, a, b));
  }
  return inside ? min : -min;
}

// Small deterministic PRNG so the same photo always yields the same kit.
function random(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// A rounded dome: bulbous like a nose or paw, not a pointed cone.
const bumpShape = t => t >= 1 ? 0 : Math.sqrt(1 - t * t) * .7 + (Math.cos(Math.PI * t) + 1) / 2 * .3;

/**
 * @param {{outline:number[][], bumps:{at:number[],radius:number,lift:number,back?:number}[],
 *   depth:number, spacing?:number, seed?:number, anchors?:number[][]}} input  all lengths in mm
 * @returns {{features:number[][]}} interior vertices [x, y, frontZ, backZ]
 */
export function inflate({ outline, bumps, depth, spacing = 11, seed = 7, anchors = [] }) {
  const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const edge = Math.min(4.5, spacing * .42);
  const rng = random(seed);

  // Denser sampling around landmarks: that is where recognition happens.
  const local = p => {
    let s = spacing;
    for (const b of bumps) {
      const d = dist(p, b.at);
      if (b.radius <= 16 && d < b.radius * 1.4) s = Math.min(s, Math.max(spacing * .7, b.radius * .75));
    }
    return s;
  };
  const accepted = [];
  const free = (p, s) => accepted.every(q => dist(p, q) >= Math.min(s, q[2]) * .92);
  // Each landmark gets an apex plus rings, so it folds into a clean dome
  // whose base edge follows the painted region (a nose, a paw pad).
  const sorted = bumps.slice().sort((a, b) => Math.abs(b.lift) * b.radius - Math.abs(a.lift) * a.radius);
  for (const b of sorted) {
    const p = [...b.at];
    if (clearance(p, outline) >= edge && free(p, spacing * .5)) accepted.push([p[0], p[1], spacing * .5]);
  }
  for (const [n, b] of sorted.entries()) {
    if (Math.abs(b.lift) < .06 || b.radius < 6 || b.radius > 16) continue;
    for (const [k, t] of [[0, .55], [1, .97]]) {
      const r = b.radius * t, count = Math.max(5, Math.min(9, Math.round(2 * Math.PI * r / (spacing * .62))));
      for (let i = 0; i < count; i++) {
        const a = 2 * Math.PI * (i + k * .5 + n * .13) / count;
        const p = [b.at[0] + Math.cos(a) * r, b.at[1] + Math.sin(a) * r];
        const gap = Math.min(spacing * .62, 2 * Math.PI * r / count * .8);
        if (clearance(p, outline) >= edge && free(p, gap)) accepted.push([p[0], p[1], gap]);
      }
    }
  }
  // Vertices on color boundaries let facet edges follow painted regions.
  for (const p of anchors) {
    const s = local(p);
    if (clearance(p, outline) >= Math.max(edge, s * .5) && free(p, s)) accepted.push([p[0], p[1], s]);
  }
  const step = 1.6, candidates = [];
  for (let y = box[1]; y <= box[3]; y += step) for (let x = box[0]; x <= box[2]; x += step) {
    const p = [x + (rng() - .5) * step, y + (rng() - .5) * step];
    if (clearance(p, outline) >= Math.max(edge, local(p) * .5)) candidates.push(p);
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  for (const p of candidates) {
    const s = local(p);
    if (free(p, s)) accepted.push([p[0], p[1], s]);
  }

  // Circular inflation profile against distance to the silhouette.
  const reach = Math.max(1, ...accepted.map(p => clearance(p, outline))) * .9;
  const profile = p => {
    const t = Math.min(1, clearance(p, outline) / reach);
    return Math.sqrt(1 - (1 - t) ** 2);
  };
  const front = depth * .4, back = depth * .36;
  const features = accepted.map(([x, y]) => {
    const p = [x, y], base = profile(p);
    let f = front * (.18 + .82 * base), r = back * (.18 + .82 * base);
    for (const b of bumps) {
      const w = bumpShape(dist(p, b.at) / b.radius);
      f += b.lift * depth * w;
      r += (b.back ?? 0) * depth * w;
    }
    return [x, y, Math.max(front * .12, f), -Math.max(back * .12, r)];
  });
  // Keep the total thickness inside the depth budget.
  const thick = Math.max(...features.map(p => p[2])) - Math.min(...features.map(p => p[3]));
  const k = Math.min(1, depth / thick);
  for (const p of features) { p[2] *= k; p[3] *= k; }
  return { features };
}
