import { buildKit } from './geometry.mjs';
import { MIN_PART, SHAPES } from './figure.mjs';

// Turn the vision model's standardized design into a valid figure plan.
// Values are clamped rather than rejected, so a slightly-off design still
// builds; only a structurally broken one asks the model again.

const finite = Number.isFinite;
const cap = (v, lo, hi, fallback) => finite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
const hex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const SIDES = ['top', 'bottom', 'front', 'back', 'left', 'right', 'end'];
const HEIGHT = 110;

function decal(d) {
  if (!d || !hex(d.color)) return null;
  if (d.shape === 'poly') {
    const points = Array.isArray(d.points) ? d.points.filter(p => Array.isArray(p) && p.length === 2 && p.every(finite))
      .slice(0, 120).map(([u, v]) => [cap(u, 0, 1), cap(v, 0, 1)]) : [];
    return points.length >= 3 ? { shape: 'poly', color: d.color, points } : null;
  }
  const shape = ['oval', 'rect', 'diamond'].includes(d.shape) ? d.shape : 'oval';
  if (!Array.isArray(d.at) || !Array.isArray(d.size)) return null;
  return { shape, color: d.color, at: [cap(d.at[0], 0, 1, .5), cap(d.at[1], 0, 1, .5)], size: [cap(d.size[0], .01, 1, .2), cap(d.size[1], .01, 1, .2)] };
}

export function normalizeFigure(response) {
  const raw = Array.isArray(response?.parts) ? response.parts.slice(0, 16) : [];
  if (raw.length < 2) throw new Error('Return a figure of 2–16 parts; the first is the main body.');
  const parts = raw.map((p, i) => {
    const size = Array.isArray(p?.size) && p.size.length === 3 ? p.size.map(n => cap(n, MIN_PART, 150, 20)) : [20, 20, 20];
    const part = {
      name: typeof p?.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 32) : `Part ${i + 1}`,
      shape: SHAPES.includes(p?.shape) ? p.shape : 'box', size, color: hex(p?.color) ? p.color : '#9a948c',
      taper: Array.isArray(p?.taper) ? [cap(p.taper[0], .3, 1.6, 1), cap(p.taper[1], .3, 1.6, 1)] : [1, 1],
      segments: cap(p?.segments, 4, 12, 8) < 7 ? 6 : 8,
      colors: Object.fromEntries(Object.entries(p?.colors && typeof p.colors === 'object' ? p.colors : {})
        .filter(([k, c]) => ['top', 'bottom', 'front', 'back', 'left', 'right'].includes(k) && hex(c))),
      decals: (Array.isArray(p?.decals) ? p.decals : []).slice(0, 40).map(decal).filter(Boolean),
    };
    if (i > 0) {
      const a = p?.attach ?? {};
      const parent = Number.isInteger(a.parent) && a.parent >= 0 && a.parent < i ? a.parent : 0;
      part.attach = { parent, side: SIDES.includes(a.side) ? a.side : 'top',
        at: Array.isArray(a.at) ? [cap(a.at[0], -1, 1, 0), cap(a.at[1], -1, 1, 0)] : [0, 0],
        mode: a.mode === 'flat' ? 'flat' : 'out', spin: cap(a.spin, -90, 90, 0) };
      if (p?.mirror === true) part.mirror = true;
    }
    return part;
  });
  return parts;
}

// A part that still cannot be glued firmly is left out (with its children)
// rather than printed as a piece that would fall off.
function buildFirm(title, parts) {
  let list = parts;
  for (let attempt = 0; ; attempt++) {
    try { return { kit: buildKit({ title, figure: { parts: list } }), parts: list }; }
    catch (error) {
      const bad = list.findIndex(p => error.message.startsWith(`${p.name} has only`));
      if (bad <= 0 || attempt >= 3) throw error;
      const drop = new Set([bad]);
      list.forEach((p, i) => { if (p.attach && drop.has(p.attach.parent)) drop.add(i); });
      const keep = list.map((_, i) => i).filter(i => !drop.has(i)), index = new Map(keep.map((i, k) => [i, k]));
      list = keep.map(i => ({ ...list[i], ...(list[i].attach ? { attach: { ...list[i].attach, parent: index.get(list[i].attach.parent) } } : {}) }));
    }
  }
}

export function planFigure(response, subject) {
  const parts = normalizeFigure(response);
  const title = (typeof response?.title === 'string' && response.title.trim() ? response.title : subject.label).trim().slice(0, 52);
  // Build once to measure, then scale the whole design to a standard height.
  const first = buildFirm(title, parts);
  const k = HEIGHT / Math.max(1, first.kit.size.y);
  if (Math.abs(k - 1) < .03) return first.kit;
  const scaled = first.parts.map(p => ({ ...p, size: p.size.map(n => Math.max(MIN_PART, Math.min(150, n * k))) }));
  return buildFirm(title, scaled).kit;
}
