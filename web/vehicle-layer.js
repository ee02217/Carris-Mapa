// One WebGL2 layer for every vehicle. Each model is drawn once per frame with
// instancing, whatever the number of vehicles.
import maplibregl from './maplibre.js';
import { toLatLon } from '../core/shape.js';
import { inkOn } from './metro.js';
import { MODELS } from './models.js';

const MODEL_VS = `#version 300 es
in vec3 a_pos; in vec3 a_normal; in vec3 a_colour;
in vec2 i_offset; in vec2 i_dir; in vec2 i_look; in vec3 i_tint; // tint: colour of the metro line; look: metres to world units, opacity
uniform mat4 u_matrix; uniform float u_night;
out vec4 v_colour; // already multiplied by its opacity
void main() {
  // i_dir = (sin, cos) of the heading, clockwise from north. World y points south.
  vec2 east_north = a_pos.x * vec2(i_dir.y, -i_dir.x) + a_pos.y * i_dir;
  vec2 n = a_normal.x * vec2(i_dir.y, -i_dir.x) + a_normal.y * i_dir;
  float light = 0.62 + 0.38 * max(0.0, dot(vec3(n, a_normal.z), normalize(vec3(-0.45, -0.5, 0.9))));
  light *= mix(1.0, 0.72, u_night);
  float r = a_colour.r; // see models.js for what the unusual values mean
  if (r < -9.0) v_colour = vec4(1.0, 0.88, 0.6, 0.0) * (-10.0 - r) * 0.5 * u_night * i_look.y;
  else if (r < 0.0) v_colour = vec4(0.0, 0.0, 0.0, -r * 0.32 * i_look.y);
  else if (r >= 4.0) v_colour = vec4(vec3(r - 4.0, a_colour.gb), 1.0) * i_look.y;
  else if (r >= 2.0) v_colour = vec4(mix(vec3(r - 2.0, a_colour.gb) * (light + 0.25 * max(0.0, n.x)), vec3(1.0, 0.83, 0.5) * 0.85, u_night), 1.0) * i_look.y;
  else v_colour = vec4((r > 1.2 ? i_tint : a_colour) * light, 1.0) * i_look.y;
  gl_Position = u_matrix * vec4(i_offset + vec2(east_north.x, -east_north.y) * i_look.x, a_pos.z * i_look.x, 1.0);
}`;
const MODEL_FS = `#version 300 es
precision mediump float;
in vec4 v_colour; out vec4 colour;
void main() { colour = v_colour; }`;

const SIGN_VS = `#version 300 es
in vec2 a_corner;
in vec3 i_anchor; in vec4 i_uv; in vec4 i_size; // size: width, height, lift in px, opacity
uniform mat4 u_matrix; uniform vec2 u_viewport;
out vec2 v_uv; out float v_opacity;
void main() {
  vec4 p = u_matrix * vec4(i_anchor, 1.0);
  vec2 px = vec2((a_corner.x - 0.5) * i_size.x, (0.5 - a_corner.y) * i_size.y + i_size.z);
  gl_Position = p + vec4(px / u_viewport * 2.0 * p.w, 0.0, 0.0);
  v_uv = mix(i_uv.xy, i_uv.zw, a_corner); v_opacity = i_size.w;
}`;
const SIGN_FS = `#version 300 es
precision mediump float;
uniform sampler2D u_atlas; in vec2 v_uv; in float v_opacity; out vec4 colour;
void main() { colour = texture(u_atlas, v_uv) * v_opacity; }`;

const CELL_W = 128;
const CELL_H = 64;
const COLS = 8;
const ROWS = 56; // room for every line in every style, and the minutes late

/** Badges and dots, drawn on demand into one texture. */
class Atlas {
  constructor() {
    this.canvas = Object.assign(document.createElement('canvas'), { width: CELL_W * COLS, height: CELL_H * ROWS });
    this.ctx = this.canvas.getContext('2d');
    this.cells = new Map();
    this.dirty = true;
  }
  get(text, style) {
    const key = `${style}:${text}`;
    let cell = this.cells.get(key);
    if (cell) return cell;
    const n = this.cells.size;
    const x = (n % COLS) * CELL_W;
    const y = Math.floor(n / COLS) * CELL_H;
    const c = this.ctx;
    const [fill, ink, edge = '#fff'] = { tram: ['#f5b800', '#1d2329'], bus: ['#1d2329', '#fff'], busNight: ['#e3e9ee', '#1d2329', '#0f1720'], dotPorto: ['#1b86e0', '#fff'], picked: ['#1558c0', '#fff'], late: ['#b3261e', '#fff'] }[style] ?? [style, inkOn(style)]; // a metro line is its own colour
    c.fillStyle = fill;
    c.strokeStyle = edge;
    c.lineWidth = text.length > 5 ? 3.5 : 5;
    c.beginPath();
    const long = text.length > 5; // the name of a railway line: a slim badge, drawn larger on the map
    if (long) c.roundRect(x + 5, y + 14, CELL_W - 10, CELL_H - 28, 10);
    else if (text) c.roundRect(x + 10, y + 8, CELL_W - 20, CELL_H - 16, 14);
    else c.arc(x + CELL_W / 2, y + CELL_H / 2, 24, 0, 7);
    c.stroke();
    c.fill();
    if (text) {
      c.fillStyle = ink;
      c.font = long ? '700 22px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' : '700 34px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, x + CELL_W / 2, y + CELL_H / 2 + (long ? 1 : 2), CELL_W - 18);
    }
    const W = this.canvas.width;
    const H = this.canvas.height;
    cell = [(x + 1) / W, (y + 1) / H, (x + CELL_W - 1) / W, (y + CELL_H - 1) / H];
    this.cells.set(key, cell);
    this.dirty = true;
    return cell;
  }
}

export function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

/** A vertex array with per-vertex and per-instance float attributes. */
function vertexArray(gl, prog, vertices, vertexAttrs, instanceAttrs) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const bind = (attrs, divisor) => {
    const stride = attrs.reduce((n, [, size]) => n + size, 0) * 4;
    let offset = 0;
    for (const [name, size] of attrs) {
      const at = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(at, divisor);
      offset += size * 4;
    }
  };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  bind(vertexAttrs, 0);
  const instances = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, instances);
  bind(instanceAttrs, 1);
  gl.bindVertexArray(null);
  const perVertex = vertexAttrs.reduce((n, [, size]) => n + size, 0);
  const perInstance = instanceAttrs.reduce((n, [, size]) => n + size, 0);
  return { vao, instances, count: vertices.length / perVertex, perInstance };
}

export class VehicleLayer {
  /** @param frame called every frame with (zoom, metresPerPixel); returns {models, signs} */
  constructor(frame, night) {
    this.night = night; // a function, because the look can change
    this.id = 'vehicles';
    this.type = 'custom';
    this.renderingMode = '3d';
    this.frame = frame;
  }

  onAdd(map, gl) {
    this.map = map;
    this.atlas = new Atlas();
    this.modelProgram = program(gl, MODEL_VS, MODEL_FS);
    this.signProgram = program(gl, SIGN_VS, SIGN_FS);
    this.models = Object.fromEntries(Object.entries(MODELS).map(([name, v]) => [name, vertexArray(
      gl, this.modelProgram, v,
      [['a_pos', 3], ['a_normal', 3], ['a_colour', 3]], [['i_offset', 2], ['i_dir', 2], ['i_look', 2], ['i_tint', 3]],
    )]));
    this.signs = vertexArray(gl, this.signProgram, [0, 0, 1, 0, 0, 1, 1, 1],
      [['a_corner', 2]], [['i_anchor', 3], ['i_uv', 4], ['i_size', 4]]);
    this.texture = gl.createTexture();
    this.u = {
      model: gl.getUniformLocation(this.modelProgram, 'u_matrix'),
      night: gl.getUniformLocation(this.modelProgram, 'u_night'),
      sign: gl.getUniformLocation(this.signProgram, 'u_matrix'),
      viewport: gl.getUniformLocation(this.signProgram, 'u_viewport'),
    };
  }

  render(gl, args) {
    const { map } = this;
    // Positions are sent relative to the map centre. World coordinates run from
    // 0 to 1, too coarse for 32-bit floats at street level.
    const c = maplibregl.MercatorCoordinate.fromLngLat(map.getCenter());
    const unit = c.meterInMercatorCoordinateUnits();
    const m = args.defaultProjectionData.mainMatrix;
    const matrix = new Float32Array(16);
    for (let i = 0; i < 16; i++) matrix[i] = m[i];
    for (let i = 0; i < 4; i++) matrix[12 + i] = m[i] * c.x + m[4 + i] * c.y + m[12 + i];
    const zoom = map.getZoom();
    const metresPerPixel = 1 / (unit * 512 * 2 ** zoom);
    const { models, signs } = this.frame(zoom, metresPerPixel);
    const place = (x, y) => {
      const [lat, lng] = toLatLon(x, y);
      const p = maplibregl.MercatorCoordinate.fromLngLat({ lng, lat });
      return [p.x - c.x, p.y - c.y];
    };

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.useProgram(this.modelProgram);
    gl.uniformMatrix4fv(this.u.model, false, matrix);
    gl.uniform1f(this.u.night, this.night() ? 1 : 0);
    const batch = (name, mesh, front) => {
      const data = [];
      for (const v of models) {
        if (v.model !== name || Boolean(v.front) !== front) continue;
        const h = (v.heading * Math.PI) / 180;
        data.push(...place(v.x, v.y), Math.sin(h), Math.cos(h), unit * v.scale, v.opacity, ...(v.tint ?? [0, 0, 0]));
      }
      this.draw(gl, mesh, data, gl.TRIANGLES);
    };
    for (const [name, mesh] of Object.entries(this.models)) batch(name, mesh, false);
    if (models.some((v) => v.front)) {
      gl.clear(gl.DEPTH_BUFFER_BIT); // the chosen vehicle is never hidden by a building
      for (const [name, mesh] of Object.entries(this.models)) batch(name, mesh, true);
    }

    gl.disable(gl.DEPTH_TEST); // a badge stays readable in front of buildings
    gl.useProgram(this.signProgram);
    gl.uniformMatrix4fv(this.u.sign, false, matrix);
    const canvas = map.getCanvas();
    gl.uniform2f(this.u.viewport, canvas.clientWidth, canvas.clientHeight);
    const data = [];
    const { clientWidth: W, clientHeight: H } = canvas;
    const taken = [];
    for (const s of signs) {
      const [px, py] = place(s.x, s.y);
      if (s.text) {
        // Where badges would pile up, show the first and leave out those mostly behind it.
        const z = s.z * unit;
        const at = (row) => matrix[row] * px + matrix[4 + row] * py + matrix[8 + row] * z + matrix[12 + row];
        const w = at(3);
        const sx = (at(0) / w / 2) * W;
        const sy = (at(1) / w / 2) * H;
        if (w <= 0 || taken.some(([a, b]) => Math.abs(a - sx) < s.width * 0.55 && Math.abs(b - sy) < 12)) continue;
        taken.push([sx, sy]);
      }
      data.push(px, py, s.z * unit, ...this.atlas.get(s.text, s.style), s.width, s.width / 2, s.lift, s.opacity);
      if (s.mark) data.push(px, py, s.z * unit, ...this.atlas.get(s.mark, 'late'), 42, 21, s.lift + 21, s.opacity); // above its badge
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    if (this.atlas.dirty) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlas.canvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      this.atlas.dirty = false;
    }
    this.draw(gl, this.signs, data, gl.TRIANGLE_STRIP);
    gl.bindVertexArray(null);
  }

  draw(gl, mesh, data, mode) {
    if (!data.length) return;
    gl.bindVertexArray(mesh.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instances);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.drawArraysInstanced(mode, 0, mesh.count, data.length / mesh.perInstance);
  }
}
