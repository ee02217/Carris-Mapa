// Original low-poly models, in metres. +y is forward, +x right, +z up.
const YELLOW = [0.97, 0.74, 0.05];
const WHITE = [0.95, 0.94, 0.9];
const GLASS = [0.16, 0.2, 0.24];
const DARK = [0.2, 0.21, 0.23];
const WOOD = [0.5, 0.31, 0.17];
const LAMP = [1, 0.96, 0.75];

/** A box from (x0,y0,z0) to (x1,y1,z1). `top` insets the upper face on x, front, back. */
function box([x0, y0, z0], [x1, y1, z1], colour, top = [0, 0, 0]) {
  const [ix, front, back] = top;
  const b = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]];
  const u = [[x0 + ix, y0 + back, z1], [x1 - ix, y0 + back, z1], [x1 - ix, y1 - front, z1], [x0 + ix, y1 - front, z1]];
  const quads = [[u[0], u[1], u[2], u[3]]];
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quads.push([b[i], b[j], u[j], u[i]]); }
  const out = [];
  for (const [p, q, r, s] of quads) {
    const a = q.map((v, k) => v - p[k]);
    const c = s.map((v, k) => v - p[k]);
    const n = [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
    const len = Math.hypot(...n) || 1;
    for (const v of [p, q, r, p, r, s]) out.push(...v, ...n.map((k) => k / len), ...colour);
  }
  return out;
}
/** A soft shadow on the ground. The shader reads a negative colour as shadow strength. */
function shadow(w, l) {
  const edge = 0.9;
  const inner = [[-w, -l], [w, -l], [w, l], [-w, l]];
  const outer = [[-w - edge, -l - edge], [w + edge, -l - edge], [w + edge, l + edge], [-w - edge, l + edge]];
  const v = ([x, y], strength) => [x, y, 0.04, 0, 0, 1, -strength, 0, 0];
  const out = [0, 1, 2, 0, 2, 3].flatMap((i) => v(inner[i], 1));
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    out.push(...v(outer[i], 0.001), ...v(outer[j], 0.001), ...v(inner[j], 1), ...v(outer[i], 0.001), ...v(inner[j], 1), ...v(inner[i], 1));
  }
  return out;
}
const wheels = (ys, w = 1.28) => ys.flatMap((y) => box([-w, y - 0.5, 0], [w, y + 0.5, 0.95], DARK));

const bus = [
  ...shadow(1.2, 5.9),
  ...wheels([-3.4, 3.2]),
  ...box([-1.27, -6, 0.35], [1.27, 6, 1.45], YELLOW),
  ...box([-1.25, -5.95, 1.45], [1.25, 5.95, 2.55], GLASS, [0.05, 0.15, 0.05]),
  ...box([-1.22, -5.9, 2.55], [1.22, 5.8, 2.95], YELLOW, [0.12, 0.15, 0.1]),
  ...box([-0.75, -4.2, 2.95], [0.75, -1.4, 3.2], WHITE),
  ...box([-1.05, 5.95, 0.65], [-0.65, 6.05, 0.95], LAMP), ...box([0.65, 5.95, 0.65], [1.05, 6.05, 0.95], LAMP),
];

const posts = [-4, -2.7, -1.35, 0, 1.35, 2.7, 4].flatMap((y) => box([-1.19, y - 0.12, 1.5], [1.19, y + 0.12, 2.6], WHITE));
const historic = [
  ...shadow(1, 4),
  ...box([-0.9, -2, 0.1], [0.9, 2, 0.6], DARK),
  ...box([-1.18, -3.2, 0.5], [1.18, 3.2, 1.5], YELLOW),
  ...box([-0.95, 3.2, 0.5], [0.95, 4.2, 1.5], YELLOW), ...box([-0.95, -4.2, 0.5], [0.95, -3.2, 1.5], YELLOW),
  ...box([-1.12, -4.1, 1.5], [1.12, 4.1, 2.6], GLASS),
  ...posts,
  ...box([-1.22, -4.25, 2.6], [1.22, 4.25, 2.8], WOOD),
  ...box([-0.95, -3.6, 2.8], [0.95, 3.6, 3.15], WHITE, [0.25, 0.4, 0.4]),
  ...box([-0.2, 4.2, 1], [0.2, 4.32, 1.35], LAMP),
  ...box([-0.05, -3.4, 3.15], [0.05, -0.2, 3.9], DARK, [0, 2.9, 0]),
];

const shell = (y0, y1, nose) => [
  ...box([-1.2, y0, 0.25], [1.2, y1, 1.25], YELLOW),
  ...box([-1.19, y0, 1.25], [1.19, y1 - 0.05, 2.7], GLASS, [0.04, nose, 0]),
  ...box([-1.15, y0, 2.7], [1.15, y1 - nose - 0.05, 3.3], WHITE, [0.15, nose ? 0.5 : 0, 0]),
];
const articEnd = [
  ...shadow(1.1, 3.8),
  ...shell(-3.7, 4, 1),
  ...box([-0.95, 3.95, 0.6], [-0.5, 4.06, 0.9], LAMP), ...box([0.5, 3.95, 0.6], [0.95, 4.06, 0.9], LAMP),
  ...box([-0.95, -4.05, 0.4], [0.95, -3.7, 3], DARK), // half of the bellows
];
const articMid = [
  ...shadow(1.1, 3.8),
  ...shell(-3.7, 3.7, 0),
  ...box([-0.95, -4.05, 0.4], [0.95, -3.7, 3], DARK), ...box([-0.95, 3.7, 0.4], [0.95, 4.05, 3], DARK),
  ...box([-0.6, -0.8, 3.3], [0.6, 0.8, 3.5], DARK), ...box([-0.75, -0.08, 3.5], [0.75, 0.08, 4.1], DARK, [0.05, 0, 0]),
];

export const MODELS = { bus, historic, articEnd, articMid };

const HISTORIC = new Set(['12E', '18E', '24E', '25E', '28E']);
export const kindOf = (line) => (line === '15E' ? 'artic' : HISTORIC.has(line) ? 'historic' : 'bus');

/** Rigid parts of each vehicle: model, centre and wheelbase in metres along the route, reversed or not. */
export const PARTS = {
  bus: { length: 12, height: 3.2, parts: [{ model: 'bus', at: 0, base: 6.6 }] },
  historic: { length: 8.5, height: 3.9, parts: [{ model: 'historic', at: 0, base: 3 }] },
  artic: {
    length: 24, height: 4.1,
    parts: [
      { model: 'articEnd', at: 8, base: 7.6 },
      { model: 'articMid', at: 0, base: 7.6 },
      { model: 'articEnd', at: -8, base: 7.6, reversed: true },
    ],
  },
};
