/**
 * gallery-triangle-groups — choose (p,q,r), get the tiling.
 *
 * The triangle with angles π/p, π/q, π/r lives on the sphere, the plane or the
 * hyperbolic plane according as 1/p + 1/q + 1/r is more than, equal to, or
 * less than 1, and reflecting it in its sides tiles that space. The engine
 * (coxeter/solve) realizes the triangle in the right geometry; the field
 * (./field.ts) folds every pixel back into it, so the tiling is drawn to any
 * depth. A ring pattern on the Coxeter diagram picks the Wythoff point and
 * hence the uniform tiling: faces are inked by type, the two tones within a
 * face are the triangles of the group itself.
 *
 * Sphere: an orthographic globe, drag to turn it. Plane: a window onto E²,
 * drag to slide. Disk: the Poincaré model, drag to move by a Möbius
 * isometry. Gallery build; house style from ../_gallery/house.
 */

import type { GeometryKind, Isometry2, Point2 } from '@/geometry/types';
import { Hyperplane } from '@/geometry/Hyperplane';
import { solvePolygon, type RealizedPolygon } from '@/coxeter/solve';
import { polygonSpec } from '@/viz2d/kit/realize';
import { wythoffPoint } from '@/group/wythoff';
import { draggedCamera, type ScreenUnprojector } from '@/viz2d/render/interact';
import type { Camera } from '@/viz2d/render/types';
import { identity, mat3 } from '@/math/mat';
import { vec3 } from '@/math/vec';

import { addBar, hexRgb, installHouseStyle, lookFromUrl, oklchSrgb, palette } from '../_gallery/house';
import { CHART, TriangleField, type FieldStyle, type Rgb } from './field';


const LOOK = lookFromUrl();
const P = palette(LOOK);
installHouseStyle(LOOK);

// ── state ───────────────────────────────────────────────────────────────────

const qs = new URLSearchParams(location.search);
const parseTriple = (s: string | null): [number, number, number] | null => {
  const n = (s ?? '').split(/[\s,]+/).map(Number);
  return n.length === 3 && n.every((m) => Number.isInteger(m) && m >= 2 && m <= MAX_ORDER) ? (n as [number, number, number]) : null;
};
const MAX_ORDER = 12;
let orders: [number, number, number] = parseTriple(qs.get('pqr')) ?? [7, 3, 2];
let rings: boolean[] = (qs.get('rings') ?? '111').split('').slice(0, 3).map((c) => c === '1');
if (rings.length !== 3 || !rings.some(Boolean)) rings = [true, true, true];

interface Realized { kind: GeometryKind; poly: RealizedPolygon }
let current: Realized = realize(orders);

function realize(o: [number, number, number]): Realized {
  const poly = solvePolygon(polygonSpec([...o]));
  return { kind: poly.geometry, poly };
}

// ── inks ────────────────────────────────────────────────────────────────────

// One ink per face type (= per vertex of the triangle: order p, q, r).
const INKS: Rgb[] = LOOK === 'dark'
  ? [oklchSrgb(0.56, 0.12, 252), oklchSrgb(0.62, 0.15, 38), oklchSrgb(0.72, 0.14, 88)]
  : [oklchSrgb(0.6, 0.105, 252), oklchSrgb(0.71, 0.14, 42), oklchSrgb(0.86, 0.12, 86)];

function style(r0: number, scalePx: number, lambda0: number): Omit<FieldStyle, 'windowPx'> {
  // Widths set in device pixels at the centre of view, then intrinsic.
  const px = 1 / (scalePx * lambda0);
  return {
    inks: INKS,
    ink: hexRgb(P.ink),
    mirrorInk: hexRgb(LOOK === 'dark' ? '#d5d3cf' : '#ffffff'),
    parity: 0.045,
    edgeHalfWidth: Math.min(1.5 * dpr() * px, 0.09 * r0),
    mirrorHalfWidth: 0.55 * dpr() * px,
    nodeRadius: Math.min(3.2 * dpr() * px, 0.2 * r0),
  };
}

// ── canvas, layout ──────────────────────────────────────────────────────────

const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;touch-action:none;transition:opacity 220ms ease;';
document.body.appendChild(canvas);
const field = new TriangleField(canvas);

let radius = 300;
let centre: [number, number] = [0, 0];
function layout(): void {
  const w = window.innerWidth, h = window.innerHeight;
  const phone = w < 640;
  const top = phone ? 112 : 36;
  const bottom = phone ? 236 : 96;
  radius = Math.max(120, Math.min(w / 2 - (phone ? 14 : 40), (h - top - bottom) / 2) * (phone ? 1 : 0.94));
  centre = [w / 2, top + (h - top - bottom) / 2];
  canvas.width = Math.round(w * dpr());
  canvas.height = Math.round(h * dpr());
}

/** Chart units → px: the disk and globe have unit radius; E gets a scale. */
function scaleFor(kind: GeometryKind): number {
  return kind === 'euclidean' ? radius / 15 : kind === 'spherical' ? radius * 0.88 : radius;
}
const chartOf = (kind: GeometryKind) => (kind === 'hyperbolic' ? CHART.poincare : kind === 'euclidean' ? CHART.cartesian : CHART.globe);
const lambda0 = (kind: GeometryKind) => (kind === 'hyperbolic' ? 2 : 1);

// ── camera ──────────────────────────────────────────────────────────────────

let view: Isometry2 = identity(3) as Isometry2;

function camera(): Camera {
  return { view, scalePx: scaleFor(current.kind), centerPx: centre };
}

const unproject: ScreenUnprojector = (cam, px) => {
  const ux = (px[0] - cam.centerPx[0]) / cam.scalePx;
  const uy = (cam.centerPx[1] - px[1]) / cam.scalePx;
  const r2 = ux * ux + uy * uy;
  if (current.kind === 'hyperbolic') return r2 < 0.995 ? vec3((1 + r2) / (1 - r2), (2 * ux) / (1 - r2), (2 * uy) / (1 - r2)) : null;
  if (current.kind === 'spherical') return r2 < 0.995 ? vec3(Math.sqrt(1 - r2), ux, uy) : null;
  return vec3(1, ux, uy);
};

// ── drift: a slow rotation about a point off the centre ─────────────────────

const DRIFT = {
  hyperbolic: { offset: 0.75, rate: 0.07 },
  euclidean: { offset: 3.0, rate: 0.05 },
  spherical: { offset: 0.55, rate: 0.16 },
} as const;
let drifting = !qs.has('still');
let composeCount = 0;

function driftStep(dt: number): void {
  const geom = current.poly.geom;
  const { offset, rate } = DRIFT[current.kind];
  const o = geom.origin();
  const c = geom.exp(o, vec3(0, Math.cos(0.7), Math.sin(0.7)), offset);
  const m = geom.geodesic(o, c)(0.5);
  const T = geom.compose(geom.reflection(Hyperplane.bisector(geom, m, c)), geom.reflection(Hyperplane.bisector(geom, o, m)));
  const a = rate * dt;
  const R0 = mat3([[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]]) as Isometry2;
  const R = geom.compose(T, geom.compose(R0, geom.inverse(T)));
  view = geom.compose(R, view);
  if (++composeCount % 60 === 0) view = geom.renormalizeIsometry(view);
}

// ── draw ────────────────────────────────────────────────────────────────────

let dirty = true;
function draw(): void {
  const d = dpr();
  const kind = current.kind;
  const sc = scaleFor(kind);
  const seed: Point2 = wythoffPoint(current.poly, rings);
  field.draw(
    current.poly,
    chartOf(kind),
    rings,
    seed,
    { viewInv: current.poly.geom.inverse(view), scalePx: sc * d, centerPx: [centre[0] * d, centre[1] * d] },
    { ...style(current.poly.inradius, sc * d, lambda0(kind)), windowPx: radius * d },
  );
}

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (drifting) { driftStep(dt); dirty = true; }
  if (dirty) { draw(); dirty = false; }
  requestAnimationFrame(frame);
}

// ── pointer: the isometry drag ──────────────────────────────────────────────

let grab: [number, number] | null = null;
canvas.addEventListener('pointerdown', (e) => {
  grab = [e.clientX, e.clientY];
  drifting = false;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!grab) return;
  const to: [number, number] = [e.clientX, e.clientY];
  const next = draggedCamera(current.poly.geom, unproject, camera(), grab, to);
  if (next) {
    view = next.view;
    if (++composeCount % 60 === 0) view = current.poly.geom.renormalizeIsometry(view);
    dirty = true;
  }
  grab = to;
});
const release = () => { grab = null; };
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

// ── controls ────────────────────────────────────────────────────────────────

const bar = addBar();

const extra = document.createElement('style');
extra.textContent = `
  .t-step { display:inline-flex; align-items:center; gap:2px; }
  .t-step button { border:0; background:none; color:${P.secondary}; font: 400 15px/1 'IBM Plex Sans', sans-serif; width:22px; height:26px; border-radius:6px; cursor:pointer; padding:0; }
  .t-step button:hover { color:${P.ink}; background:${P.border}; }
  .t-step button:disabled { opacity:0.25; cursor:default; background:none; }
  .t-num { font: 500 19px/1 'EB Garamond', Georgia, serif; color:${P.ink}; min-width:18px; text-align:center; }
  .t-par { font: 400 20px/1 'EB Garamond', Georgia, serif; color:${P.secondary}; }
  .t-card { position:fixed; right:28px; top:24px; padding:12px 16px 12px; border-radius:14px; display:flex; flex-direction:column; align-items:center; gap:4px; min-width:190px; }
  .t-card svg { display:block; }
  .t-card .g-readout { text-align:center; }
  .t-card .g-label { text-align:center; }
  .t-node { cursor:pointer; }
  @media (max-width: 640px) {
    .t-card { left:16px; right:16px; top:auto; bottom:122px; flex-direction:row; justify-content:center; gap:14px; min-width:0; padding:8px 12px; }
  }
`;
document.head.appendChild(extra);

// (p, q, r) steppers.
const stepWrap = document.createElement('div');
stepWrap.className = 't-step';
const numEls: HTMLSpanElement[] = [];
const decs: HTMLButtonElement[] = [];
const incs: HTMLButtonElement[] = [];
const lp = document.createElement('span');
lp.className = 't-par';
lp.textContent = '(';
stepWrap.appendChild(lp);
for (let i = 0; i < 3; i++) {
  const dec = document.createElement('button');
  dec.textContent = '‹';
  dec.setAttribute('aria-label', `decrease ${'pqr'[i]}`);
  const num = document.createElement('span');
  num.className = 't-num';
  const inc = document.createElement('button');
  inc.textContent = '›';
  inc.setAttribute('aria-label', `increase ${'pqr'[i]}`);
  dec.onclick = () => setOrder(i, orders[i] - 1);
  inc.onclick = () => setOrder(i, orders[i] + 1);
  stepWrap.append(dec, num, inc);
  if (i < 2) {
    const comma = document.createElement('span');
    comma.className = 't-par';
    comma.textContent = ',';
    stepWrap.appendChild(comma);
  }
  numEls.push(num); decs.push(dec); incs.push(inc);
}
const rp = document.createElement('span');
rp.className = 't-par';
rp.textContent = ')';
stepWrap.appendChild(rp);
bar.appendChild(stepWrap);

const sep = document.createElement('div');
sep.className = 'g-sep';
bar.appendChild(sep);

// Named ring patterns, read on the diagram's line e₁ — k — e₂.
const PRESETS: { name: string; pick: (e1: number, k: number, e2: number) => number[] }[] = [
  { name: 'regular', pick: (e1) => [e1] },
  { name: 'truncated', pick: (e1, k) => [e1, k] },
  { name: 'rectified', pick: (_e1, k) => [k] },
  { name: 'omnitruncated', pick: (e1, k, e2) => [e1, k, e2] },
];
const chips = PRESETS.map((pr) => {
  const b = document.createElement('button');
  b.className = 'g-chip';
  b.textContent = pr.name;
  b.onclick = () => {
    const [e1, k, e2] = line();
    const on = pr.pick(e1, k, e2);
    rings = [0, 1, 2].map((i) => on.includes(i));
    update(false);
  };
  bar.appendChild(b);
  return b;
});

// The Coxeter diagram card: click a node to ring it.
const card = document.createElement('div');
card.className = 't-card g-card';
const svgNS = 'http://www.w3.org/2000/svg';
const svg = document.createElementNS(svgNS, 'svg');
svg.setAttribute('width', '150');
svg.setAttribute('height', '64');
svg.setAttribute('viewBox', '0 0 150 64');
const texts = document.createElement('div');
const nameEl = document.createElement('div');
nameEl.className = 'g-readout';
const geoEl = document.createElement('div');
geoEl.className = 'g-label';
texts.append(nameEl, geoEl);
card.append(svg, texts);
document.body.appendChild(card);

/** Order between nodes i and j: walls (0,1) p, (1,2) q, (2,0) r. */
function orderOf(i: number, j: number): number {
  const key = [i, j].sort().join('');
  return key === '01' ? orders[0] : key === '12' ? orders[1] : orders[2];
}

/** The diagram read as a line e₁ — k — e₂ across an order-2 pair (else 0 — 1 — 2). */
function line(): [number, number, number] {
  for (const [a, b, k] of [[0, 2, 1], [1, 0, 2], [2, 1, 0]] as const) {
    if (orderOf(a, b) === 2) {
      // Read the larger order first, so {7,3} rather than {3,7}.
      return orderOf(a, k) >= orderOf(k, b) ? [a, k, b] : [b, k, a];
    }
  }
  return [0, 1, 2];
}

function drawDiagram(): void {
  svg.replaceChildren();
  const [e1, k, e2] = line();
  const linear = orderOf(e1, e2) === 2;
  const pos: [number, number][] = [];
  if (linear) {
    pos[e1] = [22, 38]; pos[k] = [75, 38]; pos[e2] = [128, 38];
  } else {
    pos[0] = [40, 50]; pos[1] = [75, 14]; pos[2] = [110, 50];
  }
  const el = (tag: string, attrs: Record<string, string | number>) => {
    const n = document.createElementNS(svgNS, tag);
    for (const [a, v] of Object.entries(attrs)) n.setAttribute(a, String(v));
    svg.appendChild(n);
    return n;
  };
  for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
    const m = orderOf(i, j);
    if (m === 2) continue;
    el('line', { x1: pos[i][0], y1: pos[i][1], x2: pos[j][0], y2: pos[j][1], stroke: P.ink, 'stroke-width': 1.3 });
    if (m > 3) {
      const mx = (pos[i][0] + pos[j][0]) / 2, my = (pos[i][1] + pos[j][1]) / 2;
      const dx = pos[j][0] - pos[i][0], dy = pos[j][1] - pos[i][1];
      const L = Math.hypot(dx, dy);
      let nx = -dy / L, ny = dx / L;
      if (ny > 0 || (Math.abs(ny) < 1e-6 && nx < 0)) { nx = -nx; ny = -ny; }
      if (!linear && my > 40) { nx = 0; ny = 1; }
      const t = el('text', { x: mx + nx * 11, y: my + ny * 11 + 5, 'text-anchor': 'middle', fill: P.ink, 'font-family': "'EB Garamond', Georgia, serif", 'font-size': 17, 'font-style': 'italic' });
      t.textContent = String(m);
    }
  }
  for (let i = 0; i < 3; i++) {
    const g = document.createElementNS(svgNS, 'g');
    g.setAttribute('class', 't-node');
    svg.appendChild(g);
    const hit = document.createElementNS(svgNS, 'circle');
    hit.setAttribute('cx', String(pos[i][0])); hit.setAttribute('cy', String(pos[i][1])); hit.setAttribute('r', '15'); hit.setAttribute('fill', 'transparent');
    const dot = document.createElementNS(svgNS, 'circle');
    dot.setAttribute('cx', String(pos[i][0])); dot.setAttribute('cy', String(pos[i][1])); dot.setAttribute('r', '4.6'); dot.setAttribute('fill', P.ink);
    g.append(hit, dot);
    if (rings[i]) {
      const ring = document.createElementNS(svgNS, 'circle');
      ring.setAttribute('cx', String(pos[i][0])); ring.setAttribute('cy', String(pos[i][1])); ring.setAttribute('r', '9');
      ring.setAttribute('fill', 'none'); ring.setAttribute('stroke', P.accent); ring.setAttribute('stroke-width', '1.8');
      g.appendChild(ring);
    }
    g.addEventListener('click', () => {
      const next = rings.slice();
      next[i] = !next[i];
      if (!next.some(Boolean)) return;
      rings = next;
      update(false);
    });
  }
}

function tilingName(): string {
  const [e1, k, e2] = line();
  const linear = orderOf(e1, e2) === 2;
  const a = orderOf(e1, k), b = orderOf(k, e2);
  const R = (i: number) => rings[i];
  if (linear) {
    if (R(e1) && !R(k) && !R(e2)) return `{${a},${b}}`;
    if (!R(e1) && !R(k) && R(e2)) return `{${b},${a}}`;
    if (!R(e1) && R(k) && !R(e2)) return `rectified {${a},${b}}`;
    if (R(e1) && R(k) && !R(e2)) return `truncated {${a},${b}}`;
    if (!R(e1) && R(k) && R(e2)) return `truncated {${b},${a}}`;
    if (R(e1) && !R(k) && R(e2)) return `cantellated {${a},${b}}`;
    return `omnitruncated {${a},${b}}`;
  }
  const t = [0, 1, 2].filter((i) => rings[i]).join('');
  return `t<sub>${t}</sub> (${orders.join(' ')})`;
}

function geometryLine(): string {
  const [p, q, r] = orders;
  const num = q * r + p * r + p * q, den = p * q * r;
  const g = gcd(num, den);
  const frac = num === den ? '1' : `${num / g}/${den / g}`;
  const rel = num > den ? '>' : num === den ? '=' : '<';
  const word = current.kind === 'spherical' ? 'sphere' : current.kind === 'euclidean' ? 'plane' : 'hyperbolic plane';
  return `1/${p} + 1/${q} + 1/${r} ${num === den ? '=' : `= ${frac} ${rel}`} 1 · ${word}`;
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

function syncControls(): void {
  orders.forEach((m, i) => {
    numEls[i].textContent = String(m);
    decs[i].disabled = m <= 2;
    incs[i].disabled = m >= MAX_ORDER;
  });
  const [e1, k, e2] = line();
  PRESETS.forEach((pr, i) => {
    const on = pr.pick(e1, k, e2);
    chips[i].classList.toggle('on', [0, 1, 2].every((n) => rings[n] === on.includes(n)));
  });
  drawDiagram();
  nameEl.innerHTML = tilingName();
  geoEl.textContent = geometryLine();
}

function setOrder(i: number, m: number): void {
  if (m < 2 || m > MAX_ORDER) return;
  const next = orders.slice() as [number, number, number];
  next[i] = m;
  orders = next;
  update(true);
}

function update(regroup: boolean): void {
  if (regroup) {
    const before = current.kind;
    current = realize(orders);
    if (current.kind !== before) {
      view = identity(3) as Isometry2;
      canvas.style.transition = 'none';
      canvas.style.opacity = '0';
      requestAnimationFrame(() => {
        canvas.style.transition = 'opacity 260ms ease';
        canvas.style.opacity = '1';
      });
    }
  }
  syncControls();
  dirty = true;
}

window.addEventListener('resize', () => { layout(); dirty = true; });
layout();
update(false);
requestAnimationFrame(frame);
