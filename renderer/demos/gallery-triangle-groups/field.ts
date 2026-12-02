/**
 * The gallery's tiling field: the engine's per-pixel fold (viz2d/shader —
 * same backward view formula, same κ-uniform reflection p ← p − 2⟨p,c⟩·Jc,
 * same Wythoff region classifier and star bands), restyled for the gallery
 * and given one more chart. Kept local to the demo so the library shader is
 * untouched:
 *
 *   - chart 5, the ORTHOGRAPHIC globe: u in the unit disk lifts to the front
 *     hemisphere (√(1−r²), u₀, u₁), lit as a sphere. S² is shown as a round
 *     ball rather than through the stereographic chart.
 *   - fill = Wythoff face type (one ink each) × chamber parity (two tones of
 *     that ink): the face tells you the uniform tiling, the parity shows the
 *     triangle group underneath it. Parity is the sign character, so it is
 *     well defined for every (p,q,r).
 *   - faint mirror lines (every wall image), ink Wythoff edges and vertices.
 *   - a sub-pixel fade: where a chamber is smaller than a few pixels the
 *     parity and line detail settle to their average instead of aliasing.
 *
 * All widths are intrinsic (metric-true): set in pixels at the view centre,
 * then carried by the geometry, so edges thin toward the disk's rim.
 */

import type { Isometry2, Point2 } from '@/geometry/types';
import type { RealizedPolygon } from '@/coxeter/solve';
import { edgeThreshold, footOnWall, geodesicThrough, kappaOf, regionSignRows, vertexThreshold } from '@/viz2d/shader/uniforms';

export type Rgb = readonly [number, number, number];

export const CHART = { poincare: 0, cartesian: 2, globe: 5 } as const;

const VERT = `#version 300 es
void main() {
  vec2 xy = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(xy, 0.0, 1.0);
}
`;

const FRAG = `#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform float uScalePx;
uniform vec2 uCenterPx;
uniform mat3 uViewInv;
uniform int uChart;
uniform float uKappa;
uniform vec3 uWalls[3];
uniform vec3 uSplit[3];
uniform vec3 uRegionSigns[3];
uniform vec3 uRegionInk[3];
uniform float uRegionOn[3];
uniform int uNStar;
uniform vec3 uStarLine[3];
uniform vec3 uStarWallC[3];
uniform float uStarMin[3];
uniform vec3 uSeed;
uniform float uEdgeSin;
uniform float uMirrorSin;
uniform float uNodeQ;
uniform float uDetail;     // intrinsic size below which detail fades
uniform vec3 uInk;
uniform vec3 uMirrorInk;
uniform float uParity;     // tone step between even and odd chambers
uniform vec3 uLight;
uniform float uWindow;

out vec4 fragColor;

float qform(vec3 v) { return uKappa * v.x * v.x + v.y * v.y + v.z * v.z; }

float band(float value, float threshold) {
  float aa = fwidth(value);
  return 1.0 - smoothstep(threshold - aa, threshold + aa, value);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  vec2 u = vec2(px.x - uCenterPx.x, uCenterPx.y - px.y) / uScalePx;
  float r2 = dot(u, u);

  vec3 p;
  float lambda;          // intrinsic length per chart unit (largest direction)
  float shade = 1.0;
  float rim = 0.0;
  // The boundary circle: a hairline just outside the disk / globe.
  if (uChart != 2 && r2 >= 1.0) {
    float dpx = (sqrt(r2) - 1.0) * uScalePx;
    float a = (uChart == 0 ? 0.55 : 0.0) * (1.0 - smoothstep(0.0, 1.4, dpx));
    fragColor = vec4(uInk * a, a);
    return;
  }
  if (uChart == 0) {
    p = vec3(1.0 + r2, 2.0 * u) / (1.0 - r2);
    lambda = 2.0 / (1.0 - r2);
  } else if (uChart == 5) {
    if (r2 >= 1.0) { fragColor = vec4(0.0); return; }
    float z = sqrt(1.0 - r2);
    p = vec3(z, u);
    lambda = 1.0 / max(z, 0.05);
    vec3 n = vec3(u.x, u.y, z);
    float diff = max(dot(n, normalize(uLight)), 0.0);
    shade = 0.80 + 0.26 * diff;
    rim = pow(1.0 - z, 3.0);
  } else {
    p = vec3(1.0, u);
    lambda = 1.0;
  }
  p = uViewInv * p;

  int folds = 0;
  for (int sweep = 0; sweep < 240; sweep++) {
    bool moved = false;
    for (int i = 0; i < 3; i++) {
      float s = dot(p, uWalls[i]);
      if (s > 0.0) {
        vec3 c = uWalls[i];
        p -= 2.0 * s * vec3(uKappa * c.x, c.y, c.z);
        folds++;
        moved = true;
      }
    }
    p = (uKappa == 0.0) ? p / p.x : p / sqrt(abs(qform(p)));
    if (!moved) break;
  }

  // Detail fade: the intrinsic size of one pixel against the chamber.
  float pix = lambda / uScalePx;
  float detail = 1.0 - smoothstep(0.25 * uDetail, 0.9 * uDetail, pix);

  // Face type: the Wythoff region the folded point lies in.
  vec3 ink = uRegionInk[0];
  for (int r = 2; r >= 0; r--) {
    if (uRegionOn[r] < 0.5) continue;
    bool ok = true;
    for (int k = 0; k < 3; k++) {
      float sgn = uRegionSigns[r][k];
      if (sgn != 0.0 && sgn * dot(p, uSplit[k]) < -1e-6) ok = false;
    }
    if (ok) ink = uRegionInk[r];
  }
  float tone = (folds % 2 == 0) ? 1.0 : -1.0;
  vec3 col = ink * (1.0 + uParity * tone * detail);

  // Mirror lines: every wall image, faint.
  float m = 1e9;
  for (int i = 0; i < 3; i++) m = min(m, abs(dot(p, uWalls[i])));
  col = mix(col, uMirrorInk, 0.35 * detail * band(m, uMirrorSin));

  // Wythoff edges: the star of half-segments from the seed to the ringed walls.
  float e = 0.0;
  for (int k = 0; k < 3; k++) {
    if (k >= uNStar) break;
    float b = band(abs(dot(p, uStarLine[k])), uEdgeSin) * step(uStarMin[k], dot(p, uStarWallC[k]));
    e = max(e, b);
  }
  col = mix(col, uInk, 0.9 * e * mix(0.55, 1.0, detail));

  // Wythoff vertices.
  if (uNodeQ > 0.0) {
    vec3 d = p - uSeed;
    col = mix(col, uInk, detail * band(qform(d), uNodeQ));
  }

  col *= shade;
  col = mix(col, vec3(1.0), 0.18 * rim);
  // The plane has no edge: show it through a window that fades out.
  float alpha = 1.0;
  if (uChart == 5) alpha = clamp((1.0 - sqrt(r2)) * uScalePx * 1.2, 0.0, 1.0); // soft limb
  if (uChart == 2) {
    float rpx = length(px - uCenterPx) / uWindow;
    alpha = 1.0 - smoothstep(0.82, 1.08, rpx);
  }
  fragColor = vec4(col * alpha, alpha);
}
`;

export interface FieldStyle {
  /** Inks per face type (decoration index), display sRGB. */
  inks: readonly Rgb[];
  ink: Rgb;
  mirrorInk: Rgb;
  parity: number;
  /** Half-widths in intrinsic units. */
  edgeHalfWidth: number;
  mirrorHalfWidth: number;
  nodeRadius: number;
  /** The plane's window radius and the disk/globe rim, device px. */
  windowPx: number;
}

export interface FieldView {
  viewInv: Isometry2;
  scalePx: number;
  centerPx: readonly [number, number];
}

export class TriangleField {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private loc = new Map<string, WebGLUniformLocation | null>();

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is unavailable');
    this.gl = gl;
    this.program = link(gl);
    this.vao = gl.createVertexArray()!;
    const n = gl.getProgramParameter(this.program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(this.program, i);
      if (info) this.loc.set(info.name.replace(/\[0\]$/, ''), gl.getUniformLocation(this.program, info.name));
    }
  }

  draw(poly: RealizedPolygon, chart: number, rings: readonly boolean[], seed: Point2, view: FieldView, style: FieldStyle): void {
    const { gl } = this;
    const u = (name: string) => this.loc.get(name) ?? null;
    const kappa = kappaOf(poly.geometry);
    const geom = poly.geom;

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.uniform2f(u('uResolution'), gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(u('uScalePx'), view.scalePx);
    gl.uniform2f(u('uCenterPx'), view.centerPx[0], view.centerPx[1]);
    gl.uniformMatrix3fv(u('uViewInv'), true, Float32Array.from(view.viewInv));
    gl.uniform1i(u('uChart'), chart);
    gl.uniform1f(u('uKappa'), kappa);
    gl.uniform3fv(u('uWalls'), flat(poly.walls.map((w) => w.covector)));

    const { split, rows } = regionSignRows(poly, seed);
    gl.uniform3fv(u('uSplit'), flat(split));
    gl.uniform3fv(u('uRegionSigns'), flat(rows.map((r) => r ?? [0, 0, 0])));
    gl.uniform3fv(u('uRegionInk'), flat(style.inks.slice(0, 3)));
    gl.uniform1fv(u('uRegionOn'), Float32Array.from(rows.map((r) => (r ? 1 : 0))));

    // Star bands from the seed to each wall it is not on (= the ringed walls).
    const bands = poly.walls.map((w, i) => ({ w, i })).filter(({ w, i }) => rings[i] && Math.abs(w.side(seed)) > 1e-9);
    gl.uniform1i(u('uNStar'), bands.length);
    const lines = bands.map(({ w }) => geodesicThrough(geom, seed, footOnWall(geom, seed, w)));
    gl.uniform3fv(u('uStarLine'), flat(pad3(lines)));
    gl.uniform3fv(u('uStarWallC'), flat(pad3(bands.map(({ w }) => w.covector))));
    gl.uniform1fv(u('uStarMin'), Float32Array.from([0, 1, 2].map((k) => (bands[k] ? bands[k].w.side(seed) : 0))));
    gl.uniform3f(u('uSeed'), seed[0], seed[1], seed[2]);

    gl.uniform1f(u('uEdgeSin'), edgeThreshold(kappa, style.edgeHalfWidth));
    gl.uniform1f(u('uMirrorSin'), edgeThreshold(kappa, style.mirrorHalfWidth));
    gl.uniform1f(u('uNodeQ'), style.nodeRadius > 0 ? vertexThreshold(kappa, style.nodeRadius) : 0);
    gl.uniform1f(u('uDetail'), poly.inradius);
    gl.uniform3f(u('uInk'), ...style.ink);
    gl.uniform3f(u('uMirrorInk'), ...style.mirrorInk);
    gl.uniform1f(u('uParity'), style.parity);
    gl.uniform3f(u('uLight'), -0.45, 0.6, 0.66);
    gl.uniform1f(u('uWindow'), style.windowPx);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}

function flat(vs: readonly (readonly number[] | Float64Array)[]): Float32Array {
  const out = new Float32Array(3 * vs.length);
  vs.forEach((v, i) => out.set([v[0], v[1], v[2]], 3 * i));
  return out;
}

function pad3<T>(xs: T[]): (T | number[])[] {
  const out: (T | number[])[] = [...xs];
  while (out.length < 3) out.push([0, 0, 0]);
  return out;
}

function link(gl: WebGL2RenderingContext): WebGLProgram {
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader compile failed');
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link failed');
  return p;
}
