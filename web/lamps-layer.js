// The street lamps of Lisbon where they really stand: a pool of light on the ground, under everything else,
// and the lamp itself above it, behind the buildings it is behind.
// Porto and the towns around Lisbon have no such data: there the streets only glow, see look.js.
import maplibregl from './maplibre.js';
import { LAMP_ZOOM, unpackLamps } from '../core/lamps.js';
import { nearest } from './lights-layer.js';
import { program } from './vehicle-layer.js';

const VS = `#version 300 es
in vec2 a_at; in vec2 i_lamp;
uniform mat4 u_matrix; uniform vec3 u_first; uniform vec2 u_viewport; uniform float u_size; uniform float u_least; uniform float u_most; uniform float u_up; uniform float u_flat;
out vec2 v_at; out float v_dim;
void main() {
  v_at = a_at * 2.0 - 1.0;
  vec2 p = u_first.xy + i_lamp * u_first.z;
  vec4 middle = u_matrix * vec4(p, u_up, 1.0);
  // How many pixels the light is across here, and how many it is drawn: from far away never less than it takes to see it.
  float across = length((u_matrix * vec4(p + vec2(u_size, 0.0), u_up, 1.0)).xy / middle.w * u_viewport - middle.xy / middle.w * u_viewport);
  float drawn = clamp(across, u_least, u_most);
  v_dim = min(1.0, across / u_least * 1.6);
  if (u_flat > 0.5 && across > u_least) gl_Position = u_matrix * vec4(p + v_at * u_size, 0.0, 1.0);
  else gl_Position = middle + vec4(v_at * drawn / u_viewport * middle.w, 0.0, 0.0);
}`;
// From far away a lamp is a dot, and every second one will do.
const DOT_VS = `#version 300 es
in vec2 i_lamp;
uniform mat4 u_matrix; uniform vec3 u_first; uniform float u_dot; uniform float u_dim;
out float v_dim;
void main() { gl_Position = u_matrix * vec4(u_first.xy + i_lamp * u_first.z, 0.0, 1.0); gl_PointSize = u_dot; v_dim = u_dim; }`;
const DOT_FS = `#version 300 es
precision mediump float;
in float v_dim; uniform vec3 u_colour;
out vec4 colour;
void main() { colour = vec4(u_colour * v_dim, 0.0); }`;
const DOTS = 13.4; // up to this zoom
const FS = `#version 300 es
precision mediump float;
in vec2 v_at; in float v_dim; uniform vec3 u_colour; uniform float u_hard;
out vec4 colour;
void main() {
  float r = dot(v_at, v_at);
  if (r > 1.0) discard;
  colour = vec4(u_colour * v_dim * mix((1.0 - r) * (1.0 - r), 1.0 - r * r, u_hard), 0.0);
}`;

export class LampsLayer {
  /** @param strength a function: how bright, from 0 to 1 */
  constructor(name, strength) {
    this.strength = strength;
    this.address = new URL(`./lamps-${name}.bin`, import.meta.url);
    this.ground = { id: 'lamps-ground', type: 'custom', renderingMode: '3d', onAdd: (map, gl) => this.#start(map, gl), render: (gl, args) => this.#draw(gl, args, true) };
    this.heads = { id: 'lamps', type: 'custom', renderingMode: '3d', onAdd: () => {}, render: (gl, args) => this.#draw(gl, args, false) };
  }

  async load() {
    if (this.lamps) return;
    const res = await fetch(this.address);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    this.lamps = unpackLamps(new Uint8Array(await res.arrayBuffer()));
  }

  #start(map, gl) {
    this.map = map;
    this.program = program(gl, VS, FS);
    this.u = Object.fromEntries(['matrix', 'first', 'viewport', 'size', 'least', 'most', 'up', 'flat', 'colour', 'hard'].map((n) => [n, gl.getUniformLocation(this.program, `u_${n}`)]));
    this.dots = program(gl, DOT_VS, DOT_FS);
    this.d = Object.fromEntries(['matrix', 'first', 'dot', 'dim', 'colour'].map((n) => [n, gl.getUniformLocation(this.dots, `u_${n}`)]));
    this.dotAt = gl.getAttribLocation(this.dots, 'i_lamp');
    this.dotVao = gl.createVertexArray();
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const buffer = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    const corner = gl.getAttribLocation(this.program, 'a_at');
    buffer(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]));
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    this.at = gl.getAttribLocation(this.program, 'i_lamp');
    this.buffer = buffer(this.lamps.at);
    gl.enableVertexAttribArray(this.at);
    gl.vertexAttribDivisor(this.at, 1);
    gl.bindVertexArray(this.dotVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(this.dotAt);
    gl.vertexAttribPointer(this.dotAt, 2, gl.FLOAT, false, 16, 0);
    gl.bindVertexArray(null);
  }

  #draw(gl, args, ground) {
    const { map, lamps } = this;
    const zoom = map.getZoom();
    const fade = ground ? Math.min(1, Math.max(0, zoom - 11.5)) : Math.min(1, Math.max(0, (zoom - 14.2) / 0.6));
    const strength = this.strength() * fade;
    if (strength <= 0) return;
    const c = maplibregl.MercatorCoordinate.fromLngLat(map.getCenter());
    const unit = c.meterInMercatorCoordinateUnits();
    const m = args.defaultProjectionData.mainMatrix;
    const matrix = new Float32Array(m); // relative to the centre, as for the vehicles
    for (let i = 0; i < 4; i++) matrix[12 + i] = m[i] * c.x + m[4 + i] * c.y + m[12 + i];
    const step = 1 / 2 ** LAMP_ZOOM;
    const [x, y] = [lamps.first[0] * step - c.x, lamps.first[1] * step - c.y];
    const canvas = map.getCanvas();
    const colour = (ground ? [0.40, 0.25, 0.09] : [1, 0.93, 0.72]).map((v) => v * strength);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    if (ground) gl.disable(gl.DEPTH_TEST); else { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); }
    if (ground && zoom < DOTS) {
      gl.useProgram(this.dots);
      gl.uniformMatrix4fv(this.d.matrix, false, matrix);
      gl.uniform3f(this.d.first, x, y, step);
      gl.uniform1f(this.d.dot, 1.6 * (canvas.width / canvas.clientWidth));
      gl.uniform1f(this.d.dim, 1.5);
      gl.uniform3fv(this.d.colour, colour);
      gl.bindVertexArray(this.dotVao);
      gl.drawArrays(gl.POINTS, 0, Math.floor(lamps.at.length / 4));
      gl.bindVertexArray(null);
      gl.depthMask(true);
      return;
    }
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.u.matrix, false, matrix);
    gl.uniform3f(this.u.first, x, y, step);
    gl.uniform2f(this.u.viewport, canvas.clientWidth, canvas.clientHeight);
    gl.uniform1f(this.u.size, (ground ? 13 : 0.9) * unit);
    gl.uniform1f(this.u.least, ground ? 1.5 : 1.8);
    gl.uniform1f(this.u.most, ground ? 1e6 : 7);
    gl.uniform1f(this.u.up, ground ? 0 : 7 * Math.min(1, zoom - 14) * unit);
    gl.uniform1f(this.u.flat, ground ? 1 : 0);
    gl.uniform1f(this.u.hard, ground ? 0 : 1);
    gl.uniform3fv(this.u.colour, colour);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    let from = 0; let count = 0;
    const flush = () => {
      if (!count) return;
      gl.vertexAttribPointer(this.at, 2, gl.FLOAT, false, 0, from * 8);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      count = 0;
    };
    for (const block of lamps.blocks) { // those next to each other in one go
      const [w, n, e, s] = block.box;
      if (nearest(matrix, [x + w * step, x + e * step], [y + n * step, y + s * step], 8 * unit) == null) { flush(); continue; }
      if (!count) from = block.from;
      count += block.count;
    }
    flush();
    gl.bindVertexArray(null);
    gl.depthMask(true);
  }
}
