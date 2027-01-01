// Lisbon's trees where they really stand, as simple solid shapes: eight kinds, as tall as they were measured.
// Only the nearest ones are drawn, so that a phone has the same little work everywhere.
// They hide no vehicle, stop or name: those are drawn later, and a tree leaves no depth behind.
import maplibregl from './maplibre.js';
import { LAMP_ZOOM, unpackLamps } from '../core/lamps.js';
import { KINDS, unpackTree } from '../core/trees.js';
import { nearest } from './lights-layer.js';
import { program } from './vehicle-layer.js';

const FROM = 15; // zoom
const MOST = 3000; // trees at a time
const SIDES = 6;
// Of each kind: how high the five rings of its crown are and how wide, as parts of its height, and its greens by day and by night.
const SHAPES = {
  leafy: { up: [0.24, 0.38, 0.62, 0.86, 1], out: [0.05, 0.25, 0.31, 0.2, 0], day: [0.53, 0.66, 0.42], night: [0.17, 0.27, 0.25] },
  evergreen: { up: [0.24, 0.38, 0.62, 0.86, 1], out: [0.05, 0.25, 0.3, 0.2, 0], day: [0.40, 0.54, 0.36], night: [0.13, 0.22, 0.21] },
  column: { up: [0.05, 0.16, 0.42, 0.76, 1], out: [0.03, 0.09, 0.1, 0.065, 0], day: [0.33, 0.46, 0.34], night: [0.11, 0.19, 0.20] },
  pine: { up: [0.58, 0.68, 0.8, 0.93, 1], out: [0.04, 0.28, 0.36, 0.24, 0], day: [0.42, 0.56, 0.36], night: [0.14, 0.23, 0.21] },
  palm: { up: [0.8, 0.76, 0.87, 0.96, 1], out: [0.03, 0.22, 0.17, 0.07, 0], day: [0.53, 0.63, 0.39], night: [0.17, 0.26, 0.23] },
  jacaranda: { up: [0.3, 0.46, 0.68, 0.88, 1], out: [0.05, 0.3, 0.42, 0.27, 0], day: [0.58, 0.69, 0.46], night: [0.18, 0.27, 0.26] },
  small: { up: [0.22, 0.38, 0.62, 0.86, 1], out: [0.05, 0.28, 0.35, 0.24, 0], day: [0.60, 0.67, 0.50], night: [0.19, 0.27, 0.26] },
  plane: { up: [0.24, 0.38, 0.62, 0.86, 1], out: [0.05, 0.24, 0.3, 0.2, 0], day: [0.48, 0.62, 0.38], night: [0.16, 0.26, 0.24] },
};

const VS = `#version 300 es
in vec3 a_at; // the angle as x and y, and the ring: 0 to 4 of the crown, 5 and 6 of the trunk
in vec4 i_tree; // x and y, height, and kind + street / 2
uniform mat4 u_matrix; uniform vec3 u_first; uniform float u_unit; uniform float u_grow; uniform float u_night; uniform float u_alpha;
uniform vec2 u_rings[${KINDS.length * 5}]; uniform vec3 u_greens[${KINDS.length * 2}];
out vec4 v_colour;
float chance(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  int kind = int(i_tree.w); float street = fract(i_tree.w) * 2.0;
  float own = chance(floor(i_tree.xy * 256.0) / 97.0);
  float tall = i_tree.z * (0.88 + 0.24 * own) * u_grow;
  int ring = int(a_at.z);
  bool trunk = ring > 4;
  vec2 shape = trunk ? vec2(ring == 5 ? 0.0 : u_rings[kind * 5].x + 0.08, 0.016) : u_rings[kind * 5 + ring];
  float turn = own * 6.283;
  vec2 way = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * a_at.xy;
  float out_ = trunk ? shape.y * tall + 0.08 : min(shape.y * tall, 7.5) * (0.84 + 0.32 * chance(vec2(own * 7.0 + a_at.z, a_at.x + a_at.y * 3.0)));
  gl_Position = u_matrix * vec4(u_first.xy + i_tree.xy * u_first.z + way * out_ * u_unit, shape.x * tall * u_unit, 1.0);
  float up = trunk ? 0.0 : clamp((shape.x - u_rings[kind * 5].x) / (1.0 - u_rings[kind * 5].x), 0.0, 1.0);
  float side = 0.5 + 0.5 * dot(way, vec2(-0.57, 0.82)); // the light of the buildings comes from there
  vec3 day = u_greens[kind * 2] * (0.9 + 0.2 * own) * (0.66 + 0.3 * up + 0.16 * side);
  vec3 night = u_greens[kind * 2 + 1] * (0.9 + 0.2 * own) * (0.62 + 0.7 * up * up + 0.12 * side) + vec3(0.44, 0.25, 0.08) * street * pow(1.0 - up, 1.5); // street lamps light them from below
  if (trunk) { day = vec3(0.47, 0.39, 0.31); night = vec3(0.17, 0.13, 0.14) + vec3(0.2, 0.11, 0.03) * street; }
  v_colour = vec4(mix(day, night, u_night), 1.0) * u_alpha;
}`;
const FS = `#version 300 es
precision mediump float;
in vec4 v_colour; out vec4 colour;
void main() { colour = v_colour; }`;

/** One tree: [x, y, ring] for each corner. The trunk comes first, as the crown covers it. */
function mesh() {
  const out = [];
  const band = (sides, low, high) => {
    for (let s = 0; s < sides; s++) {
      const [a, b] = [s, (s + 1) % sides].map((k) => [Math.cos((k / sides) * 2 * Math.PI), Math.sin((k / sides) * 2 * Math.PI)]);
      out.push(...a, low, ...b, low, ...b, high);
      if (high !== 4) out.push(...a, low, ...b, high, ...a, high);
    }
  };
  band(3, 5, 6);
  for (let ring = 0; ring < 4; ring++) band(SIDES, ring, ring + 1);
  return new Float32Array(out);
}

export class TreesLayer {
  /** @param night a function @param strength a function: how clearly, from 0 to 1. Less while a route is looked at */
  constructor(name, night, strength) {
    Object.assign(this, { id: 'trees', type: 'custom', renderingMode: '3d', night, strength, address: new URL(`./trees-${name}.bin`, import.meta.url) });
    this.seen = '';
  }

  async load() {
    const res = await fetch(this.address);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    this.trees = unpackLamps(new Uint8Array(await res.arrayBuffer()), 3);
    this.kinds = this.trees.values.map(unpackTree).map(({ kind, height, street }) => [height, kind + (street ? 0.5 : 0)]);
  }

  onAdd(map, gl) {
    this.map = map;
    this.seen = '';
    this.program = program(gl, VS, FS);
    this.u = Object.fromEntries(['matrix', 'first', 'unit', 'grow', 'night', 'alpha', 'rings', 'greens'].map((n) => [n, gl.getUniformLocation(this.program, `u_${n}`)]));
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const corners = mesh();
    this.corners = corners.length / 3;
    const attribute = (name, size, data) => {
      const at = gl.getAttribLocation(this.program, name);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
      return [at, buffer];
    };
    attribute('a_at', 3, corners);
    const [at, buffer] = attribute('i_tree', 4);
    gl.vertexAttribDivisor(at, 1);
    this.buffer = buffer;
    gl.bindVertexArray(null);
  }

  /** The nearest trees on the screen, the farthest of them first, so that the nearer ones are drawn over them. */
  choose(matrix, x, y, step, unit) {
    const { at, blocks } = this.trees;
    const row = (k, px, py) => matrix[k] * px + matrix[4 + k] * py + matrix[12 + k];
    const near = blocks.map((b) => ({ b, far: nearest(matrix, [x + b.box[0] * step, x + b.box[2] * step], [y + b.box[1] * step, y + b.box[3] * step], 25 * unit) })).filter((n) => n.far != null).sort((p, q) => p.far - q.far);
    const found = [];
    for (const { b } of near) {
      if (found.length > MOST * 1.5) break;
      for (let i = b.from; i < b.from + b.count; i++) {
        const [px, py] = [x + at[i * 2] * step, y + at[i * 2 + 1] * step];
        const w = row(3, px, py);
        const edge = w * 1.1; // a little more than the screen, for the crowns
        if (w > 0 && Math.abs(row(0, px, py)) < edge && Math.abs(row(1, px, py)) < edge * 1.15) found.push([w, i]);
      }
    }
    found.sort((p, q) => p[0] - q[0]);
    found.length = Math.min(found.length, MOST);
    const out = new Float32Array(found.length * 4);
    for (const [k, [, i]] of found.reverse().entries()) out.set([at[i * 2], at[i * 2 + 1], ...this.kinds[i]], k * 4);
    return out;
  }

  render(gl, args) {
    const { map } = this;
    const grow = Math.min(1, (map.getZoom() - FROM) / 0.7);
    if (grow <= 0) return;
    const c = maplibregl.MercatorCoordinate.fromLngLat(map.getCenter());
    const unit = c.meterInMercatorCoordinateUnits();
    const m = args.defaultProjectionData.mainMatrix;
    const matrix = new Float32Array(m); // relative to the centre, as for the vehicles
    for (let i = 0; i < 4; i++) matrix[12 + i] = m[i] * c.x + m[4 + i] * c.y + m[12 + i];
    const step = 1 / 2 ** LAMP_ZOOM;
    const [x, y] = [this.trees.first[0] * step - c.x, this.trees.first[1] * step - c.y];
    gl.bindVertexArray(this.vao);
    const seen = [...matrix, x, y].map((v) => v.toPrecision(7)).join();
    if (seen !== this.seen) { // the map moved
      const chosen = this.choose(matrix, x, y, step, unit);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, chosen, gl.DYNAMIC_DRAW);
      this.count = chosen.length / 4;
      this.seen = seen;
    }
    if (this.count) {
      gl.useProgram(this.program);
      gl.uniformMatrix4fv(this.u.matrix, false, matrix);
      gl.uniform3f(this.u.first, x, y, step);
      gl.uniform1f(this.u.unit, unit);
      gl.uniform1f(this.u.grow, grow);
      gl.uniform1f(this.u.night, this.night() ? 1 : 0);
      gl.uniform1f(this.u.alpha, 0.94 * this.strength());
      gl.uniform2fv(this.u.rings, KINDS.flatMap((k) => SHAPES[k].up.flatMap((up, i) => [up, SHAPES[k].out[i]])));
      gl.uniform3fv(this.u.greens, KINDS.flatMap((k) => [...SHAPES[k].day, ...SHAPES[k].night]));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.frontFace(gl.CW); // y grows to the south
      gl.drawArraysInstanced(gl.TRIANGLES, 0, this.corners, this.count);
      gl.disable(gl.CULL_FACE);
      gl.frontFace(gl.CCW);
      gl.depthMask(true);
    }
    gl.bindVertexArray(null);
  }
}
