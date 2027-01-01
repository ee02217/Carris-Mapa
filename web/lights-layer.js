// Lit windows on the 3D buildings of the dark map. Decoration: which windows are lit is chance,
// nobody publishes that. The walls come from the same tiles as the buildings themselves.
import maplibregl from './maplibre.js';
import { PER_WALL } from '../core/walls.js';
import { program } from './vehicle-layer.js';

const ZOOM = 14; // of the most detailed tiles there are
const KEEP = 24; // tiles kept ready, for when the map goes back

const VS = `#version 300 es
in vec2 a_at; in vec4 i_wall; in vec2 i_height; in float i_seed;
uniform mat4 u_matrix; uniform vec3 u_tile; uniform float u_metre; uniform float u_unit; uniform float u_grow;
out vec2 v_at; flat out vec2 v_size; flat out float v_seed; flat out float v_ground;
void main() {
  vec2 side = i_wall.zw - i_wall.xy;
  v_size = vec2(length(side) * u_metre, (i_height.y - i_height.x) * 0.1);
  v_at = a_at * v_size;
  v_ground = i_height.x * 0.1;
  v_seed = i_seed;
  vec2 p = u_tile.xy + mix(i_wall.xy, i_wall.zw, a_at.x) * u_tile.z;
  gl_Position = u_matrix * vec4(p, mix(i_height.x, i_height.y, a_at.y) * 0.1 * u_grow * u_unit, 1.0);
}`;

// Far away a window is smaller than a pixel. Windows are then taken together, two by two and so on,
// so there are always single lights to see, and the same share of the wall is lit at every distance.
const FS = `#version 300 es
precision highp float;
in vec2 v_at; flat in vec2 v_size; flat in float v_seed; flat in float v_ground;
uniform float u_strength;
out vec4 colour;
const vec2 STEP = vec2(3.0, 3.3);
float chance(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
vec3 windows(vec2 level, vec2 pixel, float lit) {
  vec2 many = max(vec2(1.0), floor(v_size / (STEP * exp2(level))));
  vec2 at = v_at / v_size * many;
  vec2 cell = min(floor(at), many - 1.0);
  vec2 off = abs(at - cell - 0.5);
  vec2 soft = pixel / v_size * many * 0.7;
  vec2 inside = 1.0 - smoothstep(vec2(0.24, 0.27) - soft * 0.5, vec2(0.24, 0.27) + soft * 0.5 + 0.02, off);
  vec3 id = vec3(cell + level * 17.0, v_seed);
  float on = step(chance(id), lit);
  float kind = chance(id + 71.7);
  vec3 tone = kind < 0.62 ? vec3(1.0, 0.80, 0.48) : kind < 0.88 ? vec3(1.0, 0.92, 0.74) : vec3(0.86, 0.90, 1.0);
  return tone * (0.55 + 0.75 * chance(id + 13.1)) * on * inside.x * inside.y;
}
void main() {
  vec2 pixel = vec2(length(vec2(dFdx(v_at.x), dFdy(v_at.x))), length(vec2(dFdx(v_at.y), dFdy(v_at.y))));
  vec2 level = max(vec2(0.0), log2(pixel * 3.2 / STEP));
  vec2 low = floor(level);
  float lit = 0.16 + 0.38 * chance(vec3(v_seed, 3.0, 9.0)); // some buildings are busier than others
  vec3 light = vec3(0.0);
  if (v_size.x > 1.6 && v_size.y > 2.0 && v_size.y + v_ground > 3.6) { // what is lower is a kiosk, a shelter or a garage
    vec2 part = smoothstep(0.35, 0.65, level - low);
    light = windows(low, pixel, lit);
    float other = max(part.x, part.y);
    if (other > 0.0) light = mix(light, windows(low + step(0.35, level - low), pixel, lit), other);
  }
  light += vec3(1.0, 0.66, 0.26) * 0.42 * exp(-(v_at.y + v_ground) / 3.5); // the street lamps, on the foot of the wall
  colour = vec4(light * u_strength, 0.0); // light is added to what is there
}`;

/** How far away the nearest corner of a box is, in the matrix's own measure, or null if the box is off the screen. */
export function nearest(m, xs, ys, top) {
  const out = [0, 0, 0, 0];
  let near = Infinity; let corners = 0;
  for (const x of xs) for (const y of ys) for (const z of [0, top]) {
    const at = (row) => m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row];
    const [a, b, w] = [at(0), at(1), at(3)];
    if (a < -w) out[0]++; if (a > w) out[1]++; if (b < -w) out[2]++; if (b > w) out[3]++;
    near = Math.min(near, w); corners++;
  }
  return out.includes(corners) ? null : Math.max(0, near);
}

export class LightsLayer {
  /**
   * @param strength a function: how bright, from 0 to 1
   * @param buildings where the walls come from, see buildings.js
   */
  constructor(strength, buildings) {
    this.strength = strength;
    this.buildings = buildings;
    this.id = 'lights';
    this.type = 'custom';
    this.renderingMode = '3d';
    this.failed = new Map(); // when a tile did not come
  }

  onAdd(map, gl) {
    this.map = map;
    this.gl = gl;
    this.tiles = new Map(); // 'x/y' -> { vao, buffer, extent, blocks }, or null while it is fetched
    this.program = program(gl, VS, FS);
    this.u = Object.fromEntries(['matrix', 'tile', 'metre', 'unit', 'grow', 'strength'].map((n) => [n, gl.getUniformLocation(this.program, `u_${n}`)]));
    this.at = Object.fromEntries(['a_at', 'i_wall', 'i_height', 'i_seed'].map((n) => [n, gl.getAttribLocation(this.program, n)]));
    this.corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.looked = -Infinity;
    this.wanted = [];
  }

  onRemove(map, gl) {
    for (const key of [...this.tiles.keys()]) this.#drop(key);
    this.tiles = new Map();
    gl.deleteBuffer(this.corners);
    gl.deleteProgram(this.program);
  }

  #drop(key) {
    const tile = this.tiles.get(key);
    if (tile) { this.gl.deleteBuffer(tile.buffer); this.gl.deleteVertexArray(tile.vao); }
    this.tiles.delete(key);
  }

  async #fetch(key, tiles) {
    let found;
    try { found = await this.buildings.ask('walls', { z: ZOOM, x: Number(key.split('/')[0]), y: Number(key.split('/')[1]) }); } catch { this.failed.set(key, performance.now()); }
    if (tiles !== this.tiles || !tiles.has(key)) return; // taken off the map in the meantime
    if (!found) { tiles.delete(key); return; }
    const { walls, extent, blocks } = found;
    const { gl } = this;
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.enableVertexAttribArray(this.at.a_at);
    gl.vertexAttribPointer(this.at.a_at, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, walls, gl.STATIC_DRAW);
    for (const name of ['i_wall', 'i_height', 'i_seed']) { const at = this.at[name]; gl.enableVertexAttribArray(at); gl.vertexAttribDivisor(at, 1); }
    gl.bindVertexArray(null);
    this.tiles.set(key, { vao, buffer, extent, blocks });
    this.map.triggerRepaint();
  }

  /** Which tiles are on the screen, looked at a few times a second. */
  #look() {
    if (performance.now() - this.looked < 200) return;
    this.looked = performance.now();
    this.wanted = this.map.coveringTiles({ tileSize: 512, minzoom: ZOOM, maxzoom: ZOOM }).map((t) => t.canonical).filter((t) => t.z === ZOOM);
    for (const { x, y } of this.wanted) {
      const key = `${x}/${y}`;
      if (this.tiles.has(key) || performance.now() - (this.failed.get(key) ?? -Infinity) < 30_000) continue;
      this.tiles.set(key, null);
      this.#fetch(key, this.tiles);
    }
    const shown = new Set(this.wanted.map(({ x, y }) => `${x}/${y}`));
    for (const key of this.tiles.keys()) { if (this.tiles.size <= KEEP) break; if (!shown.has(key)) this.#drop(key); }
  }

  render(gl, args) {
    const zoom = this.map.getZoom();
    const strength = this.strength() * Math.min(1, Math.max(0, (zoom - 14) / 0.25));
    if (strength <= 0) return;
    this.#look();
    const c = maplibregl.MercatorCoordinate.fromLngLat(this.map.getCenter());
    const unit = c.meterInMercatorCoordinateUnits();
    const m = args.defaultProjectionData.mainMatrix;
    const matrix = new Float32Array(m); // relative to the centre, as for the vehicles
    for (let i = 0; i < 4; i++) matrix[12 + i] = m[i] * c.x + m[4 + i] * c.y + m[12 + i];
    const scale = Math.hypot(matrix[0], matrix[4], matrix[8]) * (this.map.getCanvas().clientWidth / this.map.getCanvas().clientHeight); // how much one unit of the map is on the screen, before distance
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.u.matrix, false, matrix);
    gl.uniform1f(this.u.unit, unit);
    gl.uniform1f(this.u.grow, Math.min(1, zoom - 14)); // the buildings rise between zoom 14 and 15
    gl.uniform1f(this.u.strength, strength);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1, -4); // just in front of the wall it lies on
    const size = 1 / 2 ** ZOOM;
    const height = this.map.getCanvas().clientHeight;
    this.drawn = 0;
    for (const { x, y } of this.wanted) {
      const tile = this.tiles.get(`${x}/${y}`);
      if (!tile) continue;
      const [left, upper, step] = [x * size - c.x, y * size - c.y, size / tile.extent];
      gl.uniform3f(this.u.tile, left, upper, step);
      gl.uniform1f(this.u.metre, step / unit);
      gl.bindVertexArray(tile.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, tile.buffer);
      for (const { from, atLeast, box } of tile.blocks) {
        const near = nearest(matrix, [left + box[0] * step, left + box[2] * step], [upper + box[1] * step, upper + box[3] * step], box[4] * 0.1 * unit);
        if (near == null) continue;
        // Walls shorter than about a point on the screen are left out. 4 tile units are one step of atLeast.
        const point = Math.abs(near) < 1e-9 ? 0 : (2 * near) / (height * scale);
        const count = atLeast[Math.min(8, Math.max(0, Math.round(point / (4 * step))))];
        if (!count) continue;
        const at = from * PER_WALL * 2;
        gl.vertexAttribPointer(this.at.i_wall, 4, gl.SHORT, false, PER_WALL * 2, at);
        gl.vertexAttribPointer(this.at.i_height, 2, gl.SHORT, false, PER_WALL * 2, at + 8);
        gl.vertexAttribPointer(this.at.i_seed, 1, gl.SHORT, false, PER_WALL * 2, at + 12);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
        this.drawn += count;
      }
    }
    gl.bindVertexArray(null);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true);
  }
}
