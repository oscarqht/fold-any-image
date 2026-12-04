import { Matrix4, Vector2, Vector3 } from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import { unfoldMesh } from './shell.mjs';

// A standardized paper figure: a few simple solids (boxes, frustums,
// pyramids, wedges, cylinders, cones, low-poly balls) placed against each
// other, symmetric pairs mirrored automatically, with flat-color decals drawn
// in front view and printed on whatever faces they land on.

export const SHAPES = ['box', 'frustum', 'pyramid', 'wedge', 'cylinder', 'cone', 'ball'];
const SIDES = { top: [0, 1, 0], bottom: [0, -1, 0], front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0] };
// Child frames (right, up, forward) keep each part's own front toward the viewer where possible.
const FRAMES = {
  top: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], bottom: [[-1, 0, 0], [0, -1, 0], [0, 0, 1]],
  front: [[1, 0, 0], [0, 0, 1], [0, -1, 0]], back: [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  left: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], right: [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
};
const hex = s => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
const num = (n, lo, hi) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
const pair = (p, lo, hi) => Array.isArray(p) && p.length === 2 && p.every(n => num(n, lo, hi));
const str = (s, max) => typeof s === 'string' && s.trim().length > 0 && s.length <= max && !/[\u0000-\u001f]/.test(s);

function checkDecal(d) {
  if (!d || !hex(d.color)) return false;
  if (d.shape === 'poly') return Array.isArray(d.points) && d.points.length >= 3 && d.points.length <= 120 && d.points.every(p => pair(p, 0, 1));
  return ['oval', 'rect', 'diamond'].includes(d.shape) && pair(d.at, 0, 1) && pair(d.size, .01, 1);
}

export function validateFigure(input) {
  const parts = input?.parts;
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > 16) throw new Error('A figure needs 1–16 parts.');
  const out = parts.map((p, i) => {
    if (!p || !str(p.name, 32) || !SHAPES.includes(p.shape) || !Array.isArray(p.size) || p.size.length !== 3 ||
        !p.size.every(n => num(n, 4, 150)) || !hex(p.color)) {
      throw new Error(`Part ${i + 1} needs a name, a shape (${SHAPES.join(', ')}), a size [w,h,d] of 4–150 mm and a hex color.`);
    }
    const taper = p.taper ?? [1, 1], segments = p.segments ?? 8, colors = p.colors ?? {}, decals = p.decals ?? [];
    if (!pair(taper, .15, 1.6) || !Number.isInteger(segments) || segments < 5 || segments > 12 || typeof colors !== 'object' ||
        Object.entries(colors).some(([k, c]) => !(k in SIDES) || !hex(c)) || !Array.isArray(decals) || decals.length > 120 || !decals.every(checkDecal)) {
      throw new Error(`Part ${i + 1} has an invalid taper, segment count, side colors or decals.`);
    }
    const attach = i === 0 ? null : p.attach;
    if (i > 0 && (!attach || !Number.isInteger(attach.parent) || attach.parent < 0 || attach.parent >= i || !(attach.side in SIDES || attach.side === 'end') ||
        !pair(attach.at ?? [0, 0], -1, 1) || !num(attach.embed ?? 0, 0, .6) || !num(attach.droop ?? 0, -90, 90) || !num(attach.lean ?? 0, -90, 90))) {
      throw new Error(`Part ${i + 1} must attach to a side of an earlier part.`);
    }
    if (p.mirror !== undefined && typeof p.mirror !== 'boolean') throw new Error(`Part ${i + 1} has an invalid mirror flag.`);
    return { name: p.name.trim(), shape: p.shape, size: [...p.size], taper: [...taper], segments, color: p.color, colors: { ...colors },
      decals: decals.map(d => ({ ...d })), mirror: Boolean(p.mirror) && i > 0,
      attach: attach && { parent: attach.parent, side: attach.side, at: [...(attach.at ?? [0, 0])], embed: attach.embed ?? 0,
        droop: attach.droop ?? 0, lean: attach.lean ?? 0 } };
  });
  const total = out.length + out.filter(p => p.mirror).length;
  if (total > 24) throw new Error('A figure can have at most 24 parts including mirrored pairs.');
  return { parts: out };
}

// Paired parts are described once; their twin is reflected across x = 0:
// left and right sides swap and sideways offsets flip.
function expand(parts) {
  const list = [], index = new Map(), twin = new Map();
  const swap = side => side === 'left' ? 'right' : side === 'right' ? 'left' : side;
  const flip = name => name.replace(/\b(left|right)\b/i, m => ({ left: 'right', right: 'left', Left: 'Right', Right: 'Left' })[m] ?? m);
  parts.forEach((p, i) => {
    const parent = p.attach ? index.get(p.attach.parent) : null;
    index.set(i, list.length);
    const original = { ...p, mirrored: false, attach: p.attach && { ...p.attach, parent } };
    list.push(original);
    if (!p.mirror) return;
    if (!/\b(left|right)\b/i.test(original.name)) original.name = `Left ${original.name.charAt(0).toLowerCase()}${original.name.slice(1)}`;
    const { side, at } = p.attach;
    twin.set(i, list.length);
    list.push({ ...p, name: flip(original.name), mirrored: true, attach: { ...p.attach,
      parent: twin.has(p.attach.parent) ? twin.get(p.attach.parent) : parent,
      side: swap(side), at: side === 'left' || side === 'right' ? [...at] : [-at[0], at[1]] } });
  });
  return list;
}

function shapePoints({ shape, size: [w, h, d], taper: [tx, tz], segments: n }) {
  const ring = (y, sx, sz, count, turn = 0) => Array.from({ length: count }, (_, i) => {
    const a = 2 * Math.PI * (i + turn) / count;
    return new Vector3(Math.cos(a) * w / 2 * sx, y, Math.sin(a) * d / 2 * sz);
  });
  const rect = (y, sx, sz) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => new Vector3(a * w / 2 * sx, y, b * d / 2 * sz));
  switch (shape) {
    case 'box': return [...rect(0, 1, 1), ...rect(h, 1, 1)];
    case 'frustum': return [...rect(0, 1, 1), ...rect(h, tx, tz)];
    case 'pyramid': return [...rect(0, 1, 1), new Vector3(0, h, 0)];
    case 'wedge': return [...rect(0, 1, 1), new Vector3(-w / 2, h, 0), new Vector3(w / 2, h, 0)];
    case 'cylinder': return [...ring(0, 1, 1, n, .5), ...ring(h, tx, tz, n, .5)];
    case 'cone': return [...ring(0, 1, 1, n, .5), new Vector3(0, h, 0)];
    default: { // ball: alternating rings make even triangular facets
      const bands = Math.max(3, Math.round(n / 2)), pts = [new Vector3(0, 0, 0), new Vector3(0, h, 0)];
      for (let b = 1; b < bands; b++) {
        const lat = -Math.PI / 2 + Math.PI * b / bands;
        pts.push(...ring(h / 2 + Math.sin(lat) * h / 2, Math.cos(lat), Math.cos(lat), n, b % 2 ? 0 : .5));
      }
      return pts;
    }
  }
}

// Convex hull with coplanar triangles merged into polygons (outward, CCW).
function hullFaces(points) {
  const hull = new ConvexHull().setFromPoints(points);
  const faces = hull.faces, groups = [], owner = new Map();
  const same = (a, b) => a.normal.dot(b.normal) > 1 - 1e-6 && Math.abs(a.constant - b.constant) < 1e-4;
  for (const face of faces) {
    if (owner.has(face)) continue;
    const group = [face]; owner.set(face, group);
    for (let k = 0; k < group.length; k++) {
      let e = group[k].edge;
      do {
        const other = e.twin.face;
        if (!owner.has(other) && same(face, other)) { owner.set(other, group); group.push(other); }
        e = e.next;
      } while (e !== group[k].edge);
    }
    groups.push(group);
  }
  return groups.map(group => {
    const inGroup = new Set(group), next = new Map();
    for (const f of group) {
      let e = f.edge;
      do {
        if (!inGroup.has(e.twin.face)) next.set(e.tail(), e.head());
        e = e.next;
      } while (e !== f.edge);
    }
    const start = next.keys().next().value, ring = [start];
    for (let v = next.get(start); v && v !== start && ring.length <= next.size; v = next.get(v)) ring.push(v);
    return { vertices: ring, normal: group[0].normal.clone() };
  });
}

function frame(side) {
  const [r, u, f] = FRAMES[side].map(v => new Vector3(...v));
  return new Matrix4().makeBasis(r, u, f);
}

// Exit point of a ray through a convex solid, from its inside.
function exit(planes, start, dir) {
  let t = Infinity;
  for (const { n, c } of planes) {
    const along = n.dot(dir);
    if (along > 1e-9) t = Math.min(t, (c - n.dot(start)) / along);
  }
  return start.clone().addScaledVector(dir, t);
}

function decalPolygon(d) {
  if (d.shape === 'poly') return d.points.map(([u, v]) => [u, v]);
  const [cx, cy] = d.at, [w, h] = d.size;
  if (d.shape === 'rect') return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [cx + a * w / 2, cy + b * h / 2]);
  const count = d.shape === 'oval' ? 20 : 4;
  return Array.from({ length: count }, (_, i) => {
    const a = 2 * Math.PI * i / count + (d.shape === 'diamond' ? 0 : 0);
    return [cx + Math.cos(a) * w / 2, cy + Math.sin(a) * h / 2];
  });
}

function clipConvex(subject, clipper) {
  const cross = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  let out = subject;
  const sign = Math.sign(clipper.reduce((s, a, i) => s + cross(clipper[0], a, clipper[(i + 1) % clipper.length]), 0)) || 1;
  for (let i = 0; i < clipper.length && out.length; i++) {
    const a = clipper[i], b = clipper[(i + 1) % clipper.length], input = out;
    out = [];
    input.forEach((p, j) => {
      const q = input[(j + 1) % input.length], x = sign * cross(a, b, p), y = sign * cross(a, b, q);
      if (x >= 0) out.push(p);
      if ((x < 0) !== (y < 0)) out.push(p.clone().lerp(q, x / (x - y)));
    });
  }
  return out;
}

function solidOf(spec, parent) {
  let matrix = new Matrix4();
  if (spec.attach?.side === 'end' && parent) {
    // Continue along the parent's own axis: a hand at the end of an arm.
    matrix = parent.matrix.clone().multiply(new Matrix4().makeTranslation(0, parent.height * (1 - spec.attach.embed), 0))
      .multiply(new Matrix4().makeRotationX(spec.attach.lean * Math.PI / 180));
  } else if (spec.attach && parent) {
    const { side, at, embed } = spec.attach, dir = new Vector3(...SIDES[side]);
    const center = parent.lo.clone().add(parent.hi).multiplyScalar(.5), half = parent.hi.clone().sub(parent.lo).multiplyScalar(.5);
    // Offsets run across the attachment side: x (z for left/right), then y (z for top/bottom).
    const lateral = side === 'top' || side === 'bottom' ? [new Vector3(1, 0, 0), new Vector3(0, 0, 1)]
      : side === 'left' || side === 'right' ? [new Vector3(0, 0, 1), new Vector3(0, 1, 0)] : [new Vector3(1, 0, 0), new Vector3(0, 1, 0)];
    let anchor = null;
    for (let shrink = 1; shrink > .05 && !anchor; shrink *= .8) {
      const start = center.clone().addScaledVector(lateral[0], at[0] * shrink * lateral[0].dot(half) * .92)
        .addScaledVector(lateral[1], at[1] * shrink * lateral[1].dot(half) * .92);
      if (parent.planes.every(({ n, c }) => n.dot(start) <= c + 1e-6)) anchor = exit(parent.planes, start, dir);
    }
    anchor ??= exit(parent.planes, center, dir);
    // Sink the part slightly into a rounded parent so it sits flush.
    matrix = frame(side).setPosition(anchor.addScaledVector(dir, -spec.size[1] * embed));
    // droop swings a sideways part's tip down; lean tips any part forward.
    const droop = (side === 'left' ? 1 : side === 'right' ? -1 : 0) * spec.attach.droop * Math.PI / 180;
    matrix.multiply(new Matrix4().makeRotationZ(droop)).multiply(new Matrix4().makeRotationX(spec.attach.lean * Math.PI / 180));
  }
  const points = shapePoints(spec).map(p => p.applyMatrix4(matrix));
  const faces = hullFaces(points);
  const lo = points.reduce((m, p) => m.min(p), points[0].clone()), hi = points.reduce((m, p) => m.max(p), points[0].clone());
  return { faces, lo, hi, matrix, height: spec.size[1], planes: faces.map(f => ({ n: f.normal, c: f.normal.dot(f.vertices[0].point) })) };
}

function directionOf(n) {
  return Object.entries(SIDES).sort((a, b) => n.dot(new Vector3(...b[1])) - n.dot(new Vector3(...a[1])))[0][0];
}

// Build one part's closed mesh model in world millimetres.
function modelOf(spec, solid) {
  const ids = new Map(), edges = new Map();
  const id = v => { if (!ids.has(v)) ids.set(v, ids.size); return ids.get(v); };
  const colors = spec.mirrored ? { ...spec.colors, left: spec.colors.right, right: spec.colors.left } : spec.colors;
  const planes = solid.faces.map((face, i) => {
    const points = face.vertices.map(v => v.point.clone()), n = face.normal.clone();
    const ring = face.vertices.map(id);
    ring.forEach((a, j) => {
      const b = ring[(j + 1) % ring.length], key = a < b ? `${a}:${b}` : `${b}:${a}`;
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push({ i, j, next: (j + 1) % ring.length });
    });
    const u = points[1].clone().sub(points[0]).normalize();
    const center = points.reduce((s, p) => s.add(p), new Vector3()).divideScalar(points.length);
    return { i, name: `facet ${i + 1}`, n, u, up: n.clone().cross(u), points, center,
      color: colors[directionOf(n)] ?? spec.color, marks: [] };
  });
  // Decals live in the part's front-view rectangle (u right, v up) and are
  // projected straight back onto every face that looks toward the viewer.
  const { lo, hi } = solid;
  for (const decal of spec.decals) {
    const shape = decalPolygon(decal).map(([u, v]) => new Vector2(lo.x + (spec.mirrored ? 1 - u : u) * (hi.x - lo.x), lo.y + v * (hi.y - lo.y)));
    if (spec.mirrored) shape.reverse();
    for (const plane of planes) {
      if (plane.n.z < .12) continue;
      const clipped = clipConvex(shape, plane.points.map(p => new Vector2(p.x, p.y)));
      if (clipped.length < 3) continue;
      const c = plane.n.dot(plane.points[0]);
      plane.marks.push({ color: decal.color, points: clipped.map(q => new Vector3(q.x, q.y, (c - plane.n.x * q.x - plane.n.y * q.y) / plane.n.z)) });
    }
  }
  const size = hi.clone().sub(lo).toArray();
  return { planes, edges, size };
}

/** @returns {any[]} kit parts: one or more unfolded pieces per figure part, in build order. */
export function buildFigureParts(plan, foldMatrices, placeLabels) {
  const specs = expand(plan.figure.parts), solids = [], pieces = [];
  specs.forEach((spec, i) => {
    const solid = solidOf(spec, spec.attach ? solids[spec.attach.parent] : null);
    solids.push(solid);
    const model = modelOf(spec, solid);
    const letter = String.fromCharCode(65 + (i % 26));
    const parts = unfoldMesh(model, { title: spec.name, pieceName: spec.name, labelPrefix: letter }, foldMatrices, placeLabels);
    const offset = pieces.length;
    for (const part of parts) {
      part.id += offset;
      for (const hinge of part.net.tabHinges) if (hinge.receivingPart) hinge.receivingPart += offset;
      part.part.attach = spec.attach ? specs[spec.attach.parent].name : null;
      pieces.push(part);
    }
  });
  return pieces;
}
