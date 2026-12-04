import { ShapeUtils, Vector2, Vector3 } from 'three';

const EPS = 1e-7;
const MIN_EDGE = 3;
const MIN_ALTITUDE = 1.5;
const MAX_SIZE = 500;
const MAX_RIM = 48;
const MAX_FEATURES = 160;
const edgeKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
const hex = color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
const tuple = (p, n) => Array.isArray(p) && p.length === n && Array.from(p).every(Number.isFinite);
const featureTuple = p => tuple(p, 4) || (Array.isArray(p) && p.length === 5 && tuple(p.slice(0, 4), 4) && hex(p[4]));
const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const signedArea2 = poly => poly.reduce((sum, p, i) => sum + cross(poly[0], p, poly[(i + 1) % poly.length]), 0);

function segmentDistance(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function intersects(a, b, c, d) {
  const x = cross(a, b, c), y = cross(a, b, d), z = cross(c, d, a), w = cross(c, d, b);
  return (x * y < 0 && z * w < 0) || segmentDistance(a, c, d) <= EPS || segmentDistance(b, c, d) <= EPS ||
    segmentDistance(c, a, b) <= EPS || segmentDistance(d, a, b) <= EPS;
}

function checkFeature(p, rim) {
  let inside = false;
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i], b = rim[(i + 1) % rim.length];
    if (segmentDistance(p, a, b) < MIN_ALTITUDE) throw new Error('Sculpture features must stay at least 1.5 mm from the outline.');
    if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (b.x - a.x) * (p.y - a.y) / (b.y - a.y)) inside = !inside;
  }
  if (!inside) throw new Error('Sculpture features must be strictly inside the outline.');
}

function normalize(input) {
  if (!input || !hex(input.color) || !Number.isFinite(input.depth) || input.depth <= 0 || input.depth > MAX_SIZE) {
    throw new Error('A sculpture needs a hex color and a positive depth budget of at most 500 mm.');
  }
  const { outline, features, depth, color, colors, paint } = input;
  if (!Array.isArray(outline) || outline.length < 3 || outline.length > MAX_RIM || !Array.from(outline).every(p => tuple(p, 2))) {
    throw new Error(`A sculpture needs 3–${MAX_RIM} outline vertices as [x, y] in mm.`);
  }
  if (!Array.isArray(features) || features.length < 1 || features.length > MAX_FEATURES || !Array.from(features).every(featureTuple)) {
    throw new Error(`A sculpture needs 1–${MAX_FEATURES} relief features as [x, y, frontZ, backZ] in mm, with an optional fifth hex color.`);
  }
  if (paint !== undefined) checkPaint(paint);
  if (colors !== undefined && (!Array.isArray(colors) || colors.length > 12 || !Array.from(colors).every(hex))) {
    throw new Error('Sculpture colors must be a palette of up to 12 hex colors.');
  }
  if ([...outline, ...features].some(([x, y]) => Math.abs(x) > 1e6 || Math.abs(y) > 1e6)) {
    throw new Error('Sculpture coordinates are too far from the mm origin.');
  }
  if (features.some(([, , front, back]) => front <= EPS || back >= -EPS)) {
    throw new Error('Each sculpture feature needs positive frontZ and negative backZ.');
  }
  const frontMax = Math.max(...features.map(p => p[2])), backMin = Math.min(...features.map(p => p[3]));
  if (frontMax - backMin > depth + EPS) throw new Error('Sculpture relief exceeds its front-to-back depth budget.');

  const rim = outline.map(([x, y]) => new Vector2(x, y));
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i], b = rim[(i + 1) % rim.length], c = rim[(i + 2) % rim.length];
    if (a.distanceTo(b) <= EPS || segmentDistance(c, a, b) <= EPS || segmentDistance(a, b, c) <= EPS) {
      throw new Error('Duplicate or retraced sculpture outline edge.');
    }
    for (let j = i + 2; j < rim.length; j++) {
      if (i === 0 && j === rim.length - 1) continue;
      if (intersects(a, b, rim[j], rim[(j + 1) % rim.length])) throw new Error('Self-intersecting sculpture outline.');
    }
  }
  // Forward collinear samples do not change the rim or need separate seams.
  const contour = rim.filter((p, i) => segmentDistance(p, rim[(i + rim.length - 1) % rim.length], rim[(i + 1) % rim.length]) > EPS);
  const area = signedArea2(contour);
  if (contour.length < 3 || Math.abs(area) <= EPS) throw new Error('Degenerate sculpture outline.');
  if (area < 0) contour.splice(1, contour.length - 1, ...contour.slice(1).reverse());
  if (contour.some((p, i) => p.distanceTo(contour[(i + 1) % contour.length]) < MIN_EDGE)) {
    throw new Error('Sculpture outline edges must be at least 3 mm long.');
  }
  const locations = features.map(([x, y]) => new Vector2(x, y));
  locations.forEach((p, i) => {
    checkFeature(p, contour);
    if (locations.slice(0, i).some(q => p.distanceTo(q) < MIN_EDGE)) throw new Error('Sculpture features must be at least 3 mm apart.');
  });
  const minX = Math.min(...contour.map(p => p.x)), minY = Math.min(...contour.map(p => p.y));
  const w = Math.max(...contour.map(p => p.x)) - minX, h = Math.max(...contour.map(p => p.y)) - minY;
  if (w > MAX_SIZE || h > MAX_SIZE) throw new Error('Sculpture width and height must be at most 500 mm.');
  const origin = new Vector2(minX + w / 2, minY);
  const plan = { outline: contour.map(p => p.toArray()), features: features.map(p => [...p]), depth, color,
    ...(colors === undefined ? {} : { colors: [...colors] }),
    ...(paint === undefined ? {} : { paint: { ...paint, origin: [...paint.origin], palette: [...paint.palette] } }) };
  return { plan, origin, xy: [...contour, ...locations].map(p => p.sub(origin)), size: [w, h, frontMax - backMin] };
}

// A coarse color map read from the photo, in the same mm space as the outline.
// cells is row-major from the bottom-left; '.' is empty, 0-9a-f index palette.
function checkPaint(paint) {
  const { origin, cell, cols, rows, palette, cells } = paint ?? {};
  if (!tuple(origin, 2) || !Number.isFinite(cell) || cell < .5 || cell > 50 || !Number.isInteger(cols) || !Number.isInteger(rows) ||
      cols < 1 || rows < 1 || cols * rows > 40000 || !Array.isArray(palette) || palette.length < 1 || palette.length > 16 ||
      !palette.every(hex) || typeof cells !== 'string' || cells.length !== cols * rows ||
      ![...cells].every(c => c === '.' || parseInt(c, 16) < palette.length)) {
    throw new Error('Invalid sculpture paint map.');
  }
}

function painter(plan, origin) {
  const paint = plan.paint;
  if (!paint) return null;
  const at = (x, y) => {
    const c = Math.floor((x + origin.x - paint.origin[0]) / paint.cell), r = Math.floor((y + origin.y - paint.origin[1]) / paint.cell);
    if (c < 0 || r < 0 || c >= paint.cols || r >= paint.rows) return -1;
    const v = paint.cells[r * paint.cols + c];
    return v === '.' ? -1 : parseInt(v, 16);
  };
  // Colors present along the silhouette may continue around the back; inner
  // regions (a face, a belly, a label) stay on the front.
  const rim = new Array(paint.palette.length).fill(0);
  let total = 0;
  for (let r = 0; r < paint.rows; r++) for (let c = 0; c < paint.cols; c++) {
    const v = paint.cells[r * paint.cols + c];
    if (v === '.') continue;
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([dc, dr]) => {
      const cc = c + dc, rr = r + dr;
      return cc < 0 || rr < 0 || cc >= paint.cols || rr >= paint.rows || paint.cells[rr * paint.cols + cc] === '.';
    });
    if (edge) { rim[parseInt(v, 16)]++; total++; }
  }
  const wraps = rim.map(n => n >= total * .1);
  const edges = plan.outline.map((p, i) => [p, plan.outline[(i + 1) % plan.outline.length]]);
  const nearRim = (x, y) => edges.some(([a, b]) => segmentDistance(new Vector2(x + origin.x, y + origin.y),
    new Vector2(...a), new Vector2(...b)) < 9);
  const vote = (pts, back) => {
    // The unseen back takes the body color; silhouette colors (a head cap,
    // an outer coat) curl a little way around the edge.
    if (back) {
      const cx = (pts[0].x + pts[1].x + pts[2].x) / 3, cy = (pts[0].y + pts[1].y + pts[2].y) / 3;
      if (!nearRim(cx, cy)) return plan.color;
    }
    const tally = new Map();
    const [a, b, c] = pts;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4 - i; j++) {
      const u = (i + .33) / 5.66, v = (j + .33) / 5.66, w = 1 - u - v;
      const k = at(a.x * u + b.x * v + c.x * w, a.y * u + b.y * v + c.y * w);
      if (k < 0 || (back && !wraps[k])) continue;
      tally.set(k, (tally.get(k) ?? 0) + 1);
    }
    let best = -1, n = 0;
    for (const [k, m] of tally) if (m > n || (m === n && k < best)) { best = k; n = m; }
    return best < 0 ? plan.color : paint.palette[best];
  };
  return vote;
}

function edgeFaces(triangles) {
  const edges = new Map();
  triangles.forEach((t, i) => t.forEach((a, j) => {
    const b = t[(j + 1) % 3], c = t[(j + 2) % 3], key = edgeKey(a, b);
    if (!edges.has(key)) edges.set(key, []);
    edges.get(key).push({ a, b, c, i });
  }));
  return edges;
}

function insertFeature(triangles, xy, id) {
  const p = xy[id];
  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i], sides = t.map((a, j) => cross(xy[a], xy[t[(j + 1) % 3]], p));
    if (sides.some(s => s < -EPS)) continue;
    const j = sides.findIndex(s => Math.abs(s) <= EPS);
    if (j === -1) {
      const [a, b, c] = t;
      triangles.splice(i, 1, [a, b, id], [b, c, id], [c, a, id]);
      return;
    }
    const pair = edgeFaces(triangles).get(edgeKey(t[j], t[(j + 1) % 3]));
    if (pair.length !== 2) break;
    splitEdge(triangles, pair, id);
    return;
  }
  throw new Error('Cannot insert a sculpture feature into the outline triangulation.');
}

function splitEdge(triangles, pair, id) {
  for (const { a, b, c, i } of pair) {
    triangles[i] = [a, id, c];
    triangles.push([id, b, c]);
  }
}

const areaOf = (t, xy) => cross(xy[t[0]], xy[t[1]], xy[t[2]]);
function quality(t, xy) {
  const [a, b, c] = t.map(i => xy[i]);
  const lengths = [a.distanceToSquared(b), b.distanceToSquared(c), c.distanceToSquared(a)].sort((x, y) => y - x);
  // The sine of the smallest angle penalizes long, skinny triangles.
  return cross(a, b, c) / Math.sqrt(lengths[0] * lengths[1]);
}

function improve(triangles, xy, rimCount) {
  const pinches = (a, b) => a < rimCount && b < rimCount;
  for (let pass = 0; pass < 2 * xy.length; pass++) {
    const edges = edgeFaces(triangles), changed = new Set();
    for (const pair of edges.values()) {
      if (pair.length !== 2) continue; // The silhouette edges are constrained.
      const [{ a, b, c, i }, { c: d, i: j }] = pair;
      if (changed.has(i) || changed.has(j) || edges.has(edgeKey(c, d))) continue;
      const p = [c, d, b], q = [d, c, a];
      if (areaOf(p, xy) <= EPS || areaOf(q, xy) <= EPS || (!pinches(a, b) && pinches(c, d))) continue;
      const old = Math.min(quality(triangles[i], xy), quality(triangles[j], xy));
      const next = Math.min(quality(p, xy), quality(q, xy));
      if (next <= old + EPS && !(pinches(a, b) && !pinches(c, d) && next >= 0.15)) continue;
      triangles[i] = p;
      triangles[j] = q;
      changed.add(i);
      changed.add(j);
    }
    if (!changed.size) break;
  }
}

function triangulate(xy, rimCount, features) {
  const rim = xy.slice(0, rimCount);
  const triangles = ShapeUtils.triangulateShape(rim, []).map(t => areaOf(t, xy) < 0 ? t.reverse() : t);
  if (triangles.length !== rimCount - 2 || triangles.some(t => areaOf(t, xy) <= EPS)) {
    throw new Error('Cannot triangulate the sculpture outline.');
  }
  features.forEach((_, i) => insertFeature(triangles, xy, rimCount + i));
  improve(triangles, xy, rimCount);

  const heights = [...rim.map(() => [0, 0]), ...features.map(p => p.slice(2, 4))];
  // A rim-to-rim interior chord would touch its twin in the opposite skin.
  // If it cannot be flipped away, split the chord and lift both copies. Use
  // the closest given feature at half relief so supports never set extrema.
  const chords = [...edgeFaces(triangles)].filter(([, pair]) => pair.length === 2 && pair[0].a < rimCount && pair[0].b < rimCount);
  for (const [key] of chords) {
    const pair = edgeFaces(triangles).get(key);
    const { a, b } = pair[0];
    const p = xy[a].clone().lerp(xy[b], 0.5);
    let nearest = rimCount;
    for (let i = rimCount + 1; i < rimCount + features.length; i++) {
      if (p.distanceToSquared(xy[i]) < p.distanceToSquared(xy[nearest])) nearest = i;
    }
    splitEdge(triangles, pair, xy.length);
    xy.push(p);
    heights.push(heights[nearest].map(z => z / 2));
  }
  if (chords.length) improve(triangles, xy, rimCount);

  const boundary = new Set(rim.map((_, i) => edgeKey(i, (i + 1) % rimCount)));
  for (const [key, pair] of edgeFaces(triangles)) {
    const [{ a, b }] = pair;
    if (boundary.delete(key)) {
      if (pair.length === 1 && (a + 1) % rimCount === b) continue;
    } else if (pair.length === 2 && pair[1].a === b && pair[1].b === a && (a >= rimCount || b >= rimCount)) continue;
    throw new Error('Sculpture triangulation does not preserve a single closed rim.');
  }
  const area = signedArea2(rim), areas = triangles.map(t => areaOf(t, xy));
  if (boundary.size || triangles.length !== 2 * xy.length - rimCount - 2 || areas.some(a => a <= EPS) ||
      Math.abs(areas.reduce((sum, a) => sum + a, 0) - area) > EPS * area) {
    throw new Error('Sculpture triangulation does not cover the outline with nondegenerate facets.');
  }
  return { triangles, heights };
}

function build({ plan, origin, xy, size }) {
  const rimCount = plan.outline.length;
  const { triangles, heights } = triangulate(xy, rimCount, plan.features);
  const points = xy.map(({ x, y }, i) => new Vector3(x, y, heights[i][0]));
  points.push(...xy.slice(rimCount).map(({ x, y }, i) => new Vector3(x, y, heights[rimCount + i][1])));
  const backId = id => id < rimCount ? id : id + xy.length - rimCount;
  const rings = [...triangles, ...triangles.map(([a, b, c]) => [backId(a), backId(c), backId(b)])];
  const edges = new Map();
  const palette = [plan.color, ...(plan.colors ?? [])];
  const peak = Math.max(...triangles.map(t => t.reduce((z, id) => z + points[id].z, 0) / 3));
  const paintFacet = painter(plan, origin);
  const planes = rings.map((ring, i) => {
    const pts = ring.map(k => points[k]);
    const [a, b, c] = pts, u = b.clone().sub(a);
    const n = u.clone().cross(c.clone().sub(a));
    const lengths = [u.length(), b.distanceTo(c), c.distanceTo(a)];
    if (Math.min(...lengths) < MIN_EDGE - EPS || n.length() / Math.max(...lengths) < MIN_ALTITUDE - EPS) {
      throw new Error('Sculpture has a narrow facet: use edges of at least 3 mm and facet altitudes of at least 1.5 mm.');
    }
    u.normalize();
    n.normalize();
    ring.forEach((id, j) => {
      const next = (j + 1) % 3, key = edgeKey(id, ring[next]);
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push({ i, j, next });
    });
    const center = a.clone().add(b).add(c).divideScalar(3);
    const front = i < triangles.length;
    // Use optional tones from low to high relief on the front; the back
    // retains the base color. Never interpolate or invent palette colors.
    let color = plan.color;
    if (paintFacet) color = paintFacet(pts, !front);
    else if (front) {
      color = palette[Math.min(palette.length - 1, Math.floor(palette.length * center.z / peak))];
      let nearest = Infinity, chosen = Infinity;
      for (const id of ring) {
        const tint = plan.features[id - rimCount]?.[4];
        if (!tint) continue;
        const { x, y } = points[id], distance = (x - center.x) ** 2 + (y - center.y) ** 2;
        if (distance < nearest || (distance === nearest && id < chosen)) {
          nearest = distance;
          chosen = id;
          color = tint;
        }
      }
    }
    return { i, name: `${front ? 'front' : 'back'} ${i % triangles.length + 1}`, n, u, up: n.clone().cross(u),
      points: pts, center, color, marks: [] };
  });
  if (paintFacet) smoothColors(planes, edges);
  for (const pair of edges.values()) {
    if (pair.length !== 2 || planes[pair[0].i].points[pair[0].j] !== planes[pair[1].i].points[pair[1].next] ||
        planes[pair[0].i].points[pair[0].next] !== planes[pair[1].i].points[pair[1].j]) {
      throw new Error('Sculpture facets do not form a closed oriented surface.');
    }
  }
  return { planes, edges, size };
}

// A facet whose three neighbours all share another color is photo noise (a highlight, a shadow): give it the neighbours' color.
function smoothColors(planes, edges) {
  const around = planes.map(() => []);
  for (const pair of edges.values()) if (pair.length === 2) {
    around[pair[0].i].push(pair[1].i);
    around[pair[1].i].push(pair[0].i);
  }
  for (let pass = 0; pass < 2; pass++) {
    const colors = planes.map(p => p.color);
    planes.forEach((plane, i) => {
      const near = around[i].map(j => colors[j]).filter(c => c !== colors[i]);
      const tally = new Map();
      for (const c of near) tally.set(c, (tally.get(c) ?? 0) + 1);
      for (const [c, n] of tally) if (n >= 3) plane.color = c;
    });
  }
}

// Like validateShell, this takes the inner geometry object, not the titled plan.
export function validateSculpture(input) {
  const normalized = normalize(input);
  build(normalized); // Validate the same geometry consumed by print/PDF layout.
  return normalized.plan;
}

export function sculptureTopology(sculpture) {
  return build(normalize(sculpture));
}
