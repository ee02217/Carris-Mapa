// Clouds with their shadows on the city, fog and rain, drawn over the map with WebGL2.
// Clouds and shadows are worked out at a low resolution, which their soft edges hide, so they cost a phone little.
// Vehicles, badges and names are drawn later, so they are always in front.
import maplibregl from './maplibre.js';
import { program } from './vehicle-layer.js';

const N = 256; // size of the noise picture
const TILE = 9000; // metres after which the clouds repeat
const FAR = 47_000; // the same for the large groups they come in
const BASE = 450; // metres: where the clouds begin,
const DEPTH = 420; // and how thick they get
const SUN = [-0.55, 0.62]; // metres east and north, for each metre of height, that a shadow falls away from its cloud
const HASTE = 5; // times the real wind, or nobody would see the clouds move
const SHARP = 0.5; // resolution of the clouds, in pixels per point of the screen
const STREAKS = 1500;
const RINGS = 160;

const QUAD_VS = `#version 300 es
in vec2 a_at; uniform vec3 u_rays[4]; out vec3 v_ray; out vec2 v_uv;
void main() {
  v_uv = a_at;
  v_ray = mix(mix(u_rays[0], u_rays[1], a_at.x), mix(u_rays[2], u_rays[3], a_at.x), a_at.y);
  gl_Position = vec4(a_at * 2.0 - 1.0, 1.0, 1.0);
}`;

// Metres around the centre of the map: x to the east, y to the south, z up.
const CLOUD_FS = `#version 300 es
precision highp float;
uniform sampler2D u_noise;
uniform vec3 u_eye; uniform vec2 u_offset; uniform vec2 u_far; uniform float u_reach;
uniform float u_edge; uniform float u_cover; uniform float u_rain; uniform float u_fog; uniform float u_night; uniform float u_through; uniform float u_strength;
in vec3 v_ray; in vec2 v_uv; out vec4 colour;
const float BASE = ${BASE}.0; const float DEPTH = ${DEPTH}.0;
const float FAR = ${FAR}.0;
const vec2 SUN = vec2(${SUN[0]}, ${-SUN[1]});
float field(vec2 p) {
  vec2 at = p / ${TILE}.0 + u_offset;
  return texture(u_noise, at).r * 0.62 + texture(u_noise, at * 3.0).g * 0.38
    + (texture(u_noise, p / FAR + u_far).r - 0.5) * 0.22; // larger groups, or the repeats would show from far away
}
// Height of the cloud over a place, from 0 to 1.
float cloud(vec2 p) {
  vec2 at = p / ${TILE}.0 + u_offset;
  float c = smoothstep(u_edge, u_edge + 0.2, field(p));
  return sqrt(c) * (0.5 + 0.35 * c) * (0.45 + 0.75 * texture(u_noise, at * 7.0).b);
}
void main() {
  vec3 ray = normalize(v_ray);
  vec4 sum = vec4(0.0);
  float away = 0.0;
  if (abs(ray.z) > 0.0005 && u_through > 0.0 && u_cover > 0.0) {
    float t0 = (BASE + DEPTH - u_eye.z) / ray.z; float t1 = (BASE - u_eye.z) / ray.z;
    float from = max(0.0, min(t0, t1)); float to = max(t0, t1);
    if (to > 0.0 && from < u_reach * 4.0) {
      to = min(to, from + 5000.0);
      const int STEPS = 9;
      float part = (to - from) / float(STEPS);
      vec3 lit = mix(vec3(1.0, 0.995, 0.98), vec3(0.42, 0.50, 0.63), u_night);
      vec3 shade = mix(vec3(0.60, 0.67, 0.76), vec3(0.10, 0.14, 0.21), u_night);
      lit = mix(lit, shade * 1.25, u_rain * 0.75); shade *= 1.0 - 0.2 * u_rain;
      for (int i = 0; i < STEPS; i++) {
        vec3 p = u_eye + ray * (from + part * (float(i) + 0.5));
        float z = (p.z - BASE) / DEPTH;
        float top = cloud(p.xy);
        float d = smoothstep(0.0, 0.22, top - z * 0.95) * smoothstep(-0.02, 0.1, z);
        if (d <= 0.0) continue;
        // Darker low down, and where more cloud stands towards the sun.
        float before = cloud(p.xy - SUN * 260.0);
        float light = clamp(0.35 + 0.65 * z + 0.9 * (top - before), 0.0, 1.0);
        float a = (1.0 - exp(-d * part / DEPTH * 5.0)) * (1.0 - sum.a);
        sum += vec4(mix(shade, lit, light) * a, a);
        if (sum.a > 0.97) break;
      }
      away = 1.0 - smoothstep(u_reach, u_reach * 4.0, from);
      // Thinner in the middle of the screen, where people look at the streets.
      float middle = 1.0 - 0.35 * smoothstep(0.62, 0.12, length(v_uv - vec2(0.5, 0.48)));
      sum *= u_through * away * middle * mix(0.86, 0.58, smoothstep(0.4, 0.9, u_cover)) * u_strength;
    }
  }
  if (ray.z < -0.0005) {
    float t = -u_eye.z / ray.z;
    vec2 p = u_eye.xy + ray.xy * t;
    float near = 1.0 - smoothstep(u_reach, u_reach * 4.0, t);
    float thick = u_cover > 0.0 ? cloud(p - SUN * BASE) : 0.0;
    float dark = smoothstep(0.02, 0.5, thick) * mix(0.30, 0.20, smoothstep(0.4, 0.9, u_cover));
    dark = (dark + 0.10 * smoothstep(0.5, 0.9, u_cover) + 0.10 * u_rain) * mix(1.0, 0.8, u_night) * near * u_strength;
    vec4 below = vec4(mix(vec3(0.09, 0.14, 0.24), vec3(0.0, 0.01, 0.03), u_night) * dark, dark);
    if (u_fog > 0.0) {
      vec2 at = p / ${TILE}.0 + u_offset * 0.7;
      float f = texture(u_noise, at * 2.0).r * 0.6 + texture(u_noise, at * 5.0).r * 0.4;
      f = u_fog * u_strength * clamp(0.18 + 0.75 * smoothstep(0.3, 0.75, f) + 0.25 * smoothstep(0.35, 1.0, v_uv.y), 0.0, 0.8);
      below = vec4(mix(vec3(0.90, 0.925, 0.94), vec3(0.24, 0.29, 0.36), u_night) * f, f) + below * (1.0 - f);
    }
    sum += below * (1.0 - sum.a);
  }
  colour = sum;
}`;
const PASTE_FS = `#version 300 es
precision mediump float;
uniform sampler2D u_picture; uniform vec2 u_part; in vec2 v_uv; out vec4 colour;
void main() { if (v_uv.y < u_part.x || v_uv.y >= u_part.y) discard; colour = texture(u_picture, v_uv); }`;

// Each streak falls through a box that moves with the view, and comes back in at the top.
const RAIN_VS = `#version 300 es
in vec2 a_at; in vec4 i_seed;
uniform mat4 u_matrix; uniform vec2 u_viewport; uniform vec2 u_slant; uniform vec2 u_offset; uniform vec3 u_box; uniform float u_time;
out float v_alpha;
void main() {
  float speed = 0.85 + 0.4 * i_seed.w;
  float fall = i_seed.z + u_time * speed;
  float z = 1.0 - fract(fall);
  vec2 at = fract(i_seed.xy + u_offset + floor(fall) * vec2(0.37, 0.61)) - 0.5;
  vec3 low = vec3(at * u_box.xy + u_slant * (0.5 - z) * u_box.z, z * u_box.z);
  vec3 high = low + vec3(-u_slant, 1.0) * u_box.z * 0.06 * speed;
  vec4 a = u_matrix * vec4(low, 1.0); vec4 b = u_matrix * vec4(high, 1.0);
  vec4 p = a_at.y < 0.5 ? a : b;
  vec2 along = (b.xy / b.w - a.xy / a.w) * u_viewport;
  float l = length(along);
  vec2 side = l > 0.001 ? vec2(-along.y, along.x) / l : vec2(1.0, 0.0);
  gl_Position = a.w <= 0.0 || b.w <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : p + vec4(side * (a_at.x - 0.5) * 3.2 / u_viewport * p.w * 1.0, 0.0, 0.0);
  v_alpha = (1.0 - a_at.y * 0.85) * smoothstep(0.0, 0.06, z) * smoothstep(1.0, 0.85, z);
}`;
// A ring on the ground, where a drop fell.
const RING_VS = `#version 300 es
in vec2 a_at; in vec4 i_seed;
uniform mat4 u_matrix; uniform vec2 u_offset; uniform vec3 u_box; uniform float u_time;
out vec2 v_from; out float v_age;
void main() {
  float beat = i_seed.z + u_time * (0.9 + 0.5 * i_seed.w);
  v_age = fract(beat); v_from = a_at * 2.0 - 1.0;
  vec2 at = (fract(i_seed.xy + u_offset + floor(beat) * vec2(0.37, 0.61)) - 0.5) * u_box.xy;
  gl_Position = u_matrix * vec4(at + v_from * u_box.y * 0.0045 * (0.3 + v_age), 0.0, 1.0);
}`;
const DROP_FS = `#version 300 es
precision mediump float;
uniform vec4 u_colour; in float v_alpha; out vec4 colour;
void main() { colour = u_colour * v_alpha; }`;
const RING_FS = `#version 300 es
precision mediump float;
uniform vec4 u_colour; in vec2 v_from; in float v_age; out vec4 colour;
void main() { float r = length(v_from); colour = u_colour * smoothstep(0.55, 0.8, r) * smoothstep(1.0, 0.85, r) * (1.0 - v_age); }`;

/** Numbers that look random but are the same each time. */
function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Noise that repeats without a seam. Red: soft shapes. Green: round puffs. Blue: fine detail. */
export function noise() {
  const out = new Uint8Array(N * N * 4);
  const random = dice(7);
  const add = (into, cells, weight, puffs) => {
    const points = Float32Array.from({ length: cells * cells * 2 }, random);
    const at = (x, y, k) => points[(((y + cells) % cells) * cells + ((x + cells) % cells)) * 2 + k];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i / N) * cells; const y = (j / N) * cells;
      const cx = Math.floor(x); const cy = Math.floor(y);
      const fx = x - cx; const fy = y - cy;
      let v;
      if (puffs) { // distance to the nearest point
        let near = 9;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) near = Math.min(near, (dx + at(cx + dx, cy + dy, 0) - fx) ** 2 + (dy + at(cx + dx, cy + dy, 1) - fy) ** 2);
        v = Math.sqrt(Math.max(0, 1 - near)); // round, like a ball
      } else {
        const sx = fx * fx * (3 - 2 * fx); const sy = fy * fy * (3 - 2 * fy);
        v = (at(cx, cy, 0) * (1 - sx) + at(cx + 1, cy, 0) * sx) * (1 - sy) + (at(cx, cy + 1, 0) * (1 - sx) + at(cx + 1, cy + 1, 0) * sx) * sy;
      }
      into[j * N + i] += v * weight;
    }
  };
  const layers = [[[4, 0.5], [8, 0.27], [16, 0.14], [32, 0.09]], [[5, 0.55, true], [11, 0.3, true], [23, 0.15, true]], [[6, 0.5, true], [16, 0.3, true], [32, 0.2]]];
  layers.forEach((octaves, channel) => {
    const v = new Float32Array(N * N);
    for (const [cells, weight, puffs] of octaves) add(v, cells, weight, puffs);
    let low = Infinity; let high = -Infinity;
    for (const x of v) { if (x < low) low = x; if (x > high) high = x; }
    for (let i = 0; i < v.length; i++) out[i * 4 + channel] = ((v[i] - low) / (high - low)) * 255;
  });
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return out;
}

/** Where the clouds have to begin so that they cover any given share of the sky: field values in order. */
function fieldValues(pixels) {
  const at = (x, y, c) => pixels[((y % N) * N + (x % N)) * 4 + c] / 255;
  const list = [];
  for (let y = 0; y < N; y += 4) for (let x = 0; x < N; x += 4) list.push(at(x, y, 0) * 0.62 + at(x * 3, y * 3, 1) * 0.38);
  return list.sort((a, b) => a - b);
}

function invert(m) { // a 4 by 4 matrix, or null
  const a = Array.from({ length: 4 }, (_, r) => [0, 1, 2, 3].map((c) => m[c * 4 + r]).concat([0, 1, 2, 3].map((c) => +(c === r))));
  for (let i = 0; i < 4; i++) {
    let best = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(a[r][i]) > Math.abs(a[best][i])) best = r;
    [a[i], a[best]] = [a[best], a[i]];
    const by = a[i][i];
    if (!by) return null;
    for (let c = 0; c < 8; c++) a[i][c] /= by;
    for (let r = 0; r < 4; r++) if (r !== i) { const k = a[r][i]; for (let c = 0; c < 8; c++) a[r][c] -= k * a[i][c]; }
  }
  return (v) => a.map((row) => row[4] * v[0] + row[5] * v[1] + row[6] * v[2] + row[7] * v[3]);
}

const ramp = (from, to, x) => Math.min(1, Math.max(0, (x - from) / (to - from)));
const NONE = { cover: 0, rain: 0, fog: 0, wind: [0, 0] };

/** Two layers of the map that share one state: the sky (shadows, clouds, fog) and the rain. */
export class WeatherLayers {
  /** @param night a function, because the look can change */
  constructor(night) {
    this.night = night;
    this.still = matchMedia('(prefers-reduced-motion: reduce)'); // then clouds stand still and no rain falls
    this.scene = NONE; // what is drawn now, on its way to
    this.wanted = NONE; // what it should be
    this.drift = [0, 0]; // metres the clouds have moved
    this.last = null;
    this.moved = { rain: [0, 0], centre: null };
    this.sky = { id: 'weather-sky', type: 'custom', renderingMode: '3d', onAdd: (map, gl) => this.#start(map, gl), prerender: (gl, args) => this.#clouds(gl, args), render: (gl) => this.#paste(gl) };
    this.rain = { id: 'weather-rain', type: 'custom', renderingMode: '3d', onAdd: (map, gl) => this.#startRain(gl), render: (gl) => this.#fall(gl) };
  }

  show(scene) { this.wanted = scene ?? { ...NONE, wind: this.wanted.wind }; }
  get raining() { return !this.still.matches && Math.max(this.scene.rain, this.wanted.rain) > 0.01; }
  get active() { return [this.scene, this.wanted].some((s) => s.cover > 0.01 || s.rain > 0.01 || s.fog > 0.01); }

  /** Also puts them back after the browser took the graphics away. `under`: first layer that stays above the clouds. */
  addTo(map, under) {
    if (!map.getLayer('weather-sky')) map.addLayer(this.sky, map.getLayer(under) ? under : undefined);
    if (!map.getLayer('weather-rain')) map.addLayer(this.rain, map.getLayer('vehicles') ? 'vehicles' : undefined);
  }
  removeFrom(map) { for (const id of ['weather-sky', 'weather-rain']) if (map.getLayer(id)) map.removeLayer(id); }

  #start(map, gl) {
    this.map = map;
    this.programs = { cloud: program(gl, QUAD_VS, CLOUD_FS), paste: program(gl, QUAD_VS, PASTE_FS) };
    this.quad = this.#shape(gl, this.programs.cloud, [0, 0, 1, 0, 0, 1, 1, 1]);
    this.quadPaste = this.#shape(gl, this.programs.paste, [0, 0, 1, 0, 0, 1, 1, 1]);
    this.pixels ??= noise();
    this.values ??= fieldValues(this.pixels);
    this.noise = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.noise);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.pixels);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.picture = gl.createTexture();
    this.frame = gl.createFramebuffer();
    this.size = null;
    this.drawn = false;
  }

  #startRain(gl) {
    this.rainPrograms = { drop: program(gl, RAIN_VS, DROP_FS), ring: program(gl, RING_VS, RING_FS) };
    const random = dice(3);
    const seeds = Float32Array.from({ length: STREAKS * 4 }, random);
    this.streaks = this.#shape(gl, this.rainPrograms.drop, [0, 0, 1, 0, 0, 1, 1, 1], seeds);
    this.rings = this.#shape(gl, this.rainPrograms.ring, [0, 0, 1, 0, 0, 1, 1, 1], seeds);
  }

  #shape(gl, prog, corners, seeds = null) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const bind = (name, size, data, divisor) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      const at = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(at, divisor);
    };
    bind('a_at', 2, corners, 0);
    if (seeds) bind('i_seed', 4, seeds, 1);
    gl.bindVertexArray(null);
    return vao;
  }

  /** Moves the clouds and the change of weather on, and works out where the camera is. */
  #step(args) {
    const { map } = this;
    const time = performance.now() / 1000;
    const passed = this.last == null ? 0 : Math.min(0.5, time - this.last);
    this.last = time;
    const k = 1 - Math.exp(-passed / 1.2); // new weather comes in within a few seconds
    const s = this.scene; const w = this.wanted;
    const near = (a, b) => (Math.abs(b - a) < 0.004 ? b : a + (b - a) * k);
    this.scene = { cover: near(s.cover, w.cover), rain: near(s.rain, w.rain), fog: near(s.fog, w.fog), wind: w.wind };
    if (!this.still.matches) this.drift = this.drift.map((d, i) => d + w.wind[i] * passed * HASTE);

    const c = maplibregl.MercatorCoordinate.fromLngLat(map.getCenter());
    const unit = c.meterInMercatorCoordinateUnits();
    const m = args.defaultProjectionData.mainMatrix;
    const local = new Float64Array(16); // from metres around the centre to the screen
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) local[j * 4 + i] = m[j * 4 + i] * unit;
      local[12 + i] = m[i] * c.x + m[4 + i] * c.y + m[12 + i];
    }
    const back = invert(local);
    if (!back) return false;
    const point = ([x, y, z, n]) => [x / n, y / n, z / n];
    const eye = point(back([0, 0, 1, 0]));
    const rays = [[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([x, y]) => {
      const p = point(back([x, y, 0.5, 1]));
      return p.map((v, i) => v - eye[i]);
    });
    // The height on screen of the horizon, from 0 to 1 or beyond.
    const low = rays[2]; const high = rays[8];
    this.view = { local: Float32Array.from(local), eye, rays, metres: [c.x / unit, c.y / unit], horizon: high > low ? -low / (high - low) : 2, perPixel: 1 / (unit * 512 * 2 ** map.getZoom()) };
    return true;
  }

  #clouds(gl, args) {
    this.drawn = false;
    if (!this.#step(args) || !this.active) return;
    const { view, scene } = this;
    const canvas = this.map.getCanvas();
    const size = [canvas.clientWidth, canvas.clientHeight].map((x) => Math.max(1, Math.round(x * SHARP)));
    gl.activeTexture(gl.TEXTURE0);
    if (String(size) !== String(this.size)) {
      this.size = size;
      gl.bindTexture(gl.TEXTURE_2D, this.picture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ...size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], gl[v]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.picture, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.viewport(0, 0, ...size);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.colorMask(true, true, true, true);
    gl.bindTexture(gl.TEXTURE_2D, this.noise);
    const p = this.programs.cloud;
    gl.useProgram(p);
    const at = (name) => gl.getUniformLocation(p, name);
    gl.uniform1i(at('u_noise'), 0);
    gl.uniform3fv(at('u_eye'), view.eye);
    gl.uniform3fv(at('u_rays'), view.rays);
    // Clouds belong to a place, so they stay there when the map is moved. y goes south, the wind is told to the north.
    const part = (x) => x - Math.floor(x);
    const [x, y] = [view.metres[0] - this.drift[0], view.metres[1] + this.drift[1]];
    gl.uniform2f(at('u_offset'), part(x / TILE), part(y / TILE));
    gl.uniform2f(at('u_far'), part(x / FAR), part(y / FAR));
    gl.uniform1f(at('u_reach'), Math.max(16_000, view.eye[2] * 1.6));
    gl.uniform1f(at('u_edge'), this.values[Math.min(this.values.length - 1, Math.floor((1 - Math.min(0.97, scene.cover * 1.1)) * this.values.length))] - 0.04);
    for (const name of ['cover', 'rain', 'fog']) gl.uniform1f(at(`u_${name}`), scene[name]);
    gl.uniform1f(at('u_night'), this.night() ? 1 : 0);
    // Coming down through the clouds they give way, and only their shadows are left. Looking up from below they are back.
    const height = view.eye[2];
    gl.uniform1f(at('u_through'), height > BASE ? ramp(BASE + DEPTH + 50, BASE + DEPTH + 900, height) : 1 - ramp(BASE - 150, BASE, height));
    gl.uniform1f(at('u_strength'), 0.45 + 0.55 * ramp(9, 11.5, this.map.getZoom()));
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    this.drawn = true;
  }

  #paste(gl) {
    if (!this.drawn) return;
    const p = this.programs.paste;
    const { horizon } = this.view;
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.picture);
    gl.uniform1i(gl.getUniformLocation(p, 'u_picture'), 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    gl.depthFunc(gl.LEQUAL);
    gl.bindVertexArray(this.quadPaste);
    const part = gl.getUniformLocation(p, 'u_part');
    gl.disable(gl.DEPTH_TEST);
    gl.uniform2f(part, -1, Math.min(2, horizon));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (horizon < 1) { // the sky, behind the tall buildings
      gl.enable(gl.DEPTH_TEST);
      gl.uniform2f(part, horizon, 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
  }

  #fall(gl) {
    const { view, scene, map, moved } = this;
    if (!view || !this.raining) return;
    const canvas = map.getCanvas();
    // A box a little larger than the view, whatever the zoom.
    const wide = Math.max(canvas.clientWidth, canvas.clientHeight) * view.perPixel * 1.9;
    const box = [wide, wide, wide * 0.32];
    // The rain stays in place when the map is moved. Added up step by step, because the box changes with the zoom.
    if (moved.centre) moved.rain = moved.rain.map((r, i) => { const x = r - (view.metres[i] - moved.centre[i]) / wide; return x - Math.floor(x); });
    moved.centre = view.metres;
    const night = this.night();
    const tint = night ? [0.66, 0.76, 0.92] : [0.2, 0.3, 0.47];
    const time = (performance.now() / 1000) % 1000;
    const angle = Math.hypot(...scene.wind) || 1;
    const lean = Math.min(0.35, angle * 0.035) / angle;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    const draw = (p, shape, count, alpha, pace) => {
      gl.useProgram(p);
      const at = (name) => gl.getUniformLocation(p, name);
      gl.uniformMatrix4fv(at('u_matrix'), false, view.local);
      gl.uniform2f(at('u_viewport'), canvas.clientWidth, canvas.clientHeight);
      gl.uniform2f(at('u_slant'), scene.wind[0] * lean, -scene.wind[1] * lean);
      gl.uniform2fv(at('u_offset'), moved.rain);
      gl.uniform3fv(at('u_box'), box);
      gl.uniform1f(at('u_time'), time * pace);
      gl.uniform4f(at('u_colour'), ...tint.map((x) => x * alpha), alpha);
      gl.bindVertexArray(shape);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    };
    const much = scene.rain;
    draw(this.rainPrograms.ring, this.rings, Math.round(RINGS * much), 0.5, 1.6);
    draw(this.rainPrograms.drop, this.streaks, Math.round(STREAKS * (0.3 + 0.7 * much)), (night ? 0.5 : 0.7) + 0.2 * much, 1.5 + 0.4 * much);
    gl.bindVertexArray(null);
  }
}
