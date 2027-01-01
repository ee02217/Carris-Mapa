// Original low-poly models, in metres. +y is forward, +x right, +z up.
//
// Each vertex is position, normal, colour. A few colours are signals to the shader:
//   red 1.5         the colour of the metro, railway or ferry line
//   red below 0     soft shadow on the ground, strength 0 to 1
//   red -10 to -11  headlight beam on the ground, only on the dark map
//   red 2 to 3      window glass, lit from inside on the dark map
//   red 4 to 5      a lamp, which glows
const YELLOW = [0.98, 0.75, 0.06];
const DEEP = [0.84, 0.6, 0.03];
const WHITE = [0.96, 0.95, 0.91];
const GREY = [0.62, 0.65, 0.68];
const DARK = [0.17, 0.18, 0.2];
const WOOD = [0.47, 0.28, 0.15];
const GLASS = [2.15, 0.2, 0.25];
const LINE = [1.5, 0, 0];
const LAMP = [5, 0.96, 0.78];
const REAR = [4.85, 0.12, 0.1];
const SIGN = [5, 0.62, 0.15];

function face(points, colour) {
  const [p, q, , s] = points;
  const a = q.map((v, k) => v - p[k]);
  const c = s.map((v, k) => v - p[k]);
  const n = [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
  const len = Math.hypot(...n) || 1;
  const v = (at) => [...at, ...n.map((k) => k / len), ...colour];
  return [0, 1, 2, 0, 2, 3].flatMap((i) => v(points[i]));
}

/** A box from (x0,y0,z0) to (x1,y1,z1). `top` insets the upper face on x, front, back. */
function box([x0, y0, z0], [x1, y1, z1], colour, [ix, front, back] = [0, 0, 0]) {
  const b = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]];
  const u = [[x0 + ix, y0 + back, z1], [x1 - ix, y0 + back, z1], [x1 - ix, y1 - front, z1], [x0 + ix, y1 - front, z1]];
  const out = face(u, colour);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; out.push(...face([b[i], b[j], u[j], u[i]], colour)); }
  return out;
}
const mirror = (make) => [...make(-1), ...make(1)];

/** Pairs of round wheels at the given places along the vehicle. */
function wheels(ys, x, r = 0.48) {
  const out = [];
  const ring = (n) => { const a = (n / 10) * 2 * Math.PI; return [Math.cos(a) * r, r + Math.sin(a) * r]; };
  for (const y of ys) {
    for (const side of [-1, 1]) {
      const rim = side * x;
      for (let i = 0; i < 10; i++) {
        const [y0, z0] = ring(i);
        const [y1, z1] = ring(i + 1);
        const at = side * (x - 0.25);
        out.push(...face([[at, y + y0, z0], [rim, y + y0, z0], [rim, y + y1, z1], [at, y + y1, z1]], DARK));
        for (const [scale, proud, colour] of [[1, 0, DARK], [0.5, 0.015, GREY]]) {
          const p = [rim + side * proud, y, r];
          const n = [side, 0, 0];
          for (const v of [p, [p[0], y + y0 * scale, r + (z0 - r) * scale], [p[0], y + y1 * scale, r + (z1 - r) * scale]]) out.push(...v, ...n, ...colour);
        }
      }
    }
  }
  return out;
}

function ground(inner, outer, strength, edge) {
  const v = ([x, y], s) => [x, y, 0.04, 0, 0, 1, s, 0, 0];
  const out = [0, 1, 2, 0, 2, 3].flatMap((i) => v(inner[i], strength));
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    out.push(...v(outer[i], edge), ...v(outer[j], edge), ...v(inner[j], strength), ...v(outer[i], edge), ...v(inner[j], strength), ...v(inner[i], strength));
  }
  return out;
}
const shadow = (w, l, e = 0.9) => ground(
  [[-w, -l], [w, -l], [w, l], [-w, l]], [[-w - e, -l - e], [w + e, -l - e], [w + e, l + e], [-w - e, l + e]], -1, -0.001,
);
/** Light on the road ahead, strongest at the vehicle. */
function beam(y, reach = 11) {
  const v = (x, yy, s) => [x, yy, 0.06, 0, 0, 1, -10 - s, 0, 0];
  const out = [];
  for (const [x0, x1, w0, w1] of [[-1, 0, -3.2, 0], [0, 1, 0, 3.2]]) {
    const near = (x) => (x ? 0.35 : 1);
    out.push(...v(x0, y, near(x0)), ...v(x1, y, near(x1)), ...v(w1, y + reach, 0), ...v(x0, y, near(x0)), ...v(w1, y + reach, 0), ...v(w0, y + reach, 0));
  }
  return out;
}

/** `side` is below the windows, `skirt` along the bottom, `posts` between the windows, `top` above them and on the roof. */
const makeBus = ({ side, skirt, posts, top, skirtTop = 0.5, extra = [] }) => [
  ...shadow(1.2, 5.9), ...beam(6.1),
  ...wheels([-3.1, 3.3], 1.29),
  ...box([-1.27, -6, 0.32], [1.27, 6, 1.35], side, [0, 0.04, 0.02]),
  ...box([-1.28, -5.7, 0.3], [1.28, 5.6, skirtTop], skirt),
  ...box([-1.255, -5.98, 1.35], [1.255, 5.96, 2.6], GLASS, [0.05, 0.22, 0.06]),
  ...mirror((s) => [-4.4, -2.9, -1.4, 0.1, 1.6].flatMap((y) => box([Math.min(s * 1.2, s * 1.265), y, 1.33], [Math.max(s * 1.2, s * 1.265), y + 0.16, 2.6], posts))),
  ...[-0.6, 3.9].flatMap((y) => [...box([1.24, y, 0.42], [1.3, y + 1.25, 2.4], GLASS), ...box([1.24, y + 0.58, 0.42], [1.315, y + 0.67, 2.4], DARK)]), // doors, on the kerb side
  ...box([-1.23, -5.94, 2.6], [1.23, 5.76, 3], top, [0.16, 0.1, 0.12]),
  ...box([-0.85, 5.62, 2.5], [0.85, 5.86, 2.8], SIGN, [0, 0.08, 0]),
  ...box([-0.8, -4.6, 3], [0.8, -2.2, 3.28], WHITE, [0.12, 0.12, 0.12]), ...box([-0.55, 1.2, 3], [0.55, 2.3, 3.14], GREY, [0.06, 0.06, 0.06]),
  ...extra,
  ...mirror((s) => [
    ...box([s * 0.92 - 0.2, 5.95, 0.62], [s * 0.92 + 0.2, 6.03, 0.86], LAMP), ...box([s * 1 - 0.12, -6.04, 0.8], [s * 1 + 0.12, -5.97, 1.25], REAR),
    ...box([s * 1.42 - 0.1, 5.8, 1.75], [s * 1.42 + 0.1, 5.98, 2.3], DARK),
  ]),
];
const BLACK = [0.07, 0.08, 0.09];
const at = (s, from, to, y0, z0, y1, z1, colour) => box([Math.min(s * from, s * to), y0, z0], [Math.max(s * from, s * to), y1, z1], colour);

// Carris: a warm yellow over a blue-grey skirt, black from the windows up to a white roof, and yellow corners.
const AMBER = [0.97, 0.68, 0.05];
const bus = makeBus({
  side: AMBER, skirt: [0.17, 0.27, 0.37], posts: BLACK, top: WHITE, skirtTop: 0.62,
  extra: [
    ...mirror((s) => at(s, 1.2, 1.262, -5.7, 2.42, 5.5, 2.62, BLACK)),
    ...mirror((s) => [...at(s, 1.1, 1.275, -6, 1.33, -5.62, 2.72, AMBER), ...at(s, 1.17, 1.272, 5.42, 1.33, 5.74, 2.4, AMBER)]),
    ...box([-1.1, 5.4, 2.55], [1.1, 5.82, 2.92], BLACK, [0.1, 0.1, 0]), ...box([-0.85, 5.72, 2.56], [0.85, 5.9, 2.82], SIGN, [0, 0.04, 0]),
  ],
});

// STCP: blue above dark windows, white sides, an orange line and a grey skirt. The real roof
// is mostly white, but this map is seen from above, so here the blue covers it.
const BLUE = [0.05, 0.47, 0.88];
const ORANGE = [0.98, 0.47, 0.1];
const busPorto = makeBus({
  side: WHITE, skirt: [0.4, 0.42, 0.45], posts: DARK, top: BLUE, skirtTop: 0.72,
  extra: [
    ...mirror((s) => box([Math.min(s * 1.2, s * 1.285), -5.7, 0.72], [Math.max(s * 1.2, s * 1.285), 5.6, 0.82], ORANGE)),
    ...mirror((s) => box([Math.min(s * 1.2, s * 1.275), -5.9, 2.5], [Math.max(s * 1.2, s * 1.275), 5.3, 2.86], BLUE)), // the band is tall
    ...box([-1.2, 5.4, 2.55], [1.2, 5.84, 3.02], DARK, [0.1, 0.1, 0]), // black round the front sign
    ...box([-0.85, 5.72, 2.58], [0.85, 5.9, 2.86], SIGN, [0, 0.04, 0]),
  ],
});

// Carris Metropolitana: a brighter yellow down to the road, a tall black band, and a white roof inside a broad
// yellow edge. The white arches are a hint of the pattern on the real ones, and not the operator's logo.
const LEMON = [1, 0.84, 0.03];
const arches = (s, y0) => [0, 1].flatMap((n) => Array.from({ length: 8 }, (_, i) => {
  const [a, b] = [i, i + 1].map((k) => (k / 8) * Math.PI);
  const on = (angle, r) => [s * 1.285, y0 + n * 0.9 - Math.cos(angle) * r, 1.62 + Math.sin(angle) * r * 1.5];
  const f = [on(a, 0.5), on(b, 0.5), on(b, 0.4), on(a, 0.4)];
  return face(s > 0 ? f.reverse() : f, WHITE);
}).flat());
const busSuburb = makeBus({
  side: LEMON, skirt: LEMON, posts: BLACK, top: LEMON, skirtTop: 0.33,
  extra: [
    ...mirror((s) => at(s, 1.2, 1.275, -5.9, 1.2, 5.5, 1.5, BLACK)), ...mirror((s) => at(s, 1.2, 1.262, -5.9, 2.36, 5.5, 2.62, BLACK)),
    ...mirror((s) => [...arches(s, -4.9), ...arches(s, s > 0 ? 2 : 2.6)]),
    ...box([-0.86, -5.5, 2.98], [0.86, 5.3, 3.03], WHITE), ...box([-0.7, 1, 3.03], [0.7, 3.2, 3.22], WHITE, [0.1, 0.1, 0.1]),
    ...box([-1.1, 5.4, 2.5], [1.1, 5.82, 2.78], BLACK, [0.1, 0.1, 0]), ...box([-0.85, 5.72, 2.5], [0.85, 5.9, 2.74], SIGN, [0, 0.04, 0]),
  ],
});

/** Both ends of a tram, rounded: how far out (`ys`) and how wide (`xs`), in layers of [from, to, colour, size]. */
const rounded = (ys, xs, layers) => [1, -1].flatMap((d) => layers.flatMap(([z0, z1, colour, k = 1]) => {
  const right = xs.map((x, i) => [x * k, ys[i] * d * k]);
  const at = [...right, ...right.map(([x, y]) => [-x, y]).reverse()];
  return at.slice(1).flatMap((p, i) => face(d > 0
    ? [[...at[i], z0], [...p, z0], [...p, z1], [...at[i], z1]] : [[...p, z0], [...at[i], z0], [...at[i], z1], [...p, z1]], colour));
}));

const historic = [
  ...shadow(1, 4), ...beam(4.4, 9),
  ...wheels([-1.45, 1.45], 0.86, 0.4),
  ...box([-0.8, -2.1, 0.25], [0.8, 2.1, 0.6], DARK),
  ...box([-1.19, -3.1, 0.55], [1.19, 3.1, 1.5], YELLOW), ...box([-1.205, -3.1, 1.36], [1.205, 3.1, 1.5], WHITE),
  ...box([-1.2, -3.1, 0.55], [1.2, 3.1, 0.68], DEEP),
  // Rounded platforms at both ends.
  ...rounded([3.1, 3.85, 4.25], [1.19, 0.98, 0.5], [[0.55, 1.36, YELLOW], [1.36, 1.5, WHITE, 1.004], [1.5, 2.62, GLASS, 0.985]]),
  ...box([-1.15, -3.1, 1.5], [1.15, 3.1, 2.62], GLASS),
  ...mirror((s) => [-3.1, -2.1, -1.08, -0.06, 0.96, 1.98, 2.98].flatMap((y) => box([Math.min(s * 1.1, s * 1.19), y, 1.5], [Math.max(s * 1.1, s * 1.19), y + 0.13, 2.62], WHITE))),
  ...mirror((s) => box([Math.min(s * 1.1, s * 1.18), -3.1, 2.4], [Math.max(s * 1.1, s * 1.18), 3.1, 2.62], WHITE)),
  ...mirror((d) => [...mirror((s) => box([s * 0.52 - 0.05, d * 4.18 - 0.05, 1.5], [s * 0.52 + 0.05, d * 4.18 + 0.05, 2.62], WHITE)), ...box([-0.45, d * 4.2 - 0.05, 2.3], [0.45, d * 4.2 + 0.05, 2.56], SIGN)]),
  ...box([-1.26, -3.4, 2.62], [1.26, 3.4, 2.8], WOOD), ...box([-1, -4.35, 2.62], [1, -3.4, 2.8], WOOD), ...box([-1, 3.4, 2.62], [1, 4.35, 2.8], WOOD),
  ...box([-0.98, -3.9, 2.8], [0.98, 3.9, 3.12], WHITE, [0.3, 0.55, 0.55]), ...box([-0.45, -2.7, 3.12], [0.45, 2.7, 3.32], WHITE, [0.12, 0.25, 0.25]),
  ...box([-0.19, 4.24, 0.95], [0.19, 4.34, 1.32], LAMP), ...box([-0.12, -4.32, 1], [0.12, -4.24, 1.24], REAR),
  // Trolley pole, trailing towards the back.
  ...mirror((s) => face([[s * 0.04, 0.4, 3.32], [s * 0.04, -3.7, 4.75], [s * 0.04, -3.7, 4.84], [s * 0.04, 0.55, 3.42]], DARK)),
  ...face([[-0.05, 0.5, 3.42], [0.05, 0.5, 3.42], [0.05, -3.7, 4.84], [-0.05, -3.7, 4.84]], DARK), ...box([-0.25, 0.1, 3.3], [0.25, 0.8, 3.46], DARK),
];

// A historic Porto tram: cream above, yellow panels below, doors and window frames of wood, a large
// window at each end and a grey roof with a trolley pole. The cream rim of the roof is wider than the
// real one, as the map is seen from above. The adverts of the real ones are left out.
const CREAM = [0.97, 0.89, 0.66];
const PANEL = [0.98, 0.7, 0.13];
const TIMBER = [0.62, 0.34, 0.15];
const ROOF = [0.6, 0.61, 0.62];
const onSide = (s, x, y, z, w, h, colour) => box([Math.min(s * 1.1, s * x), y, z], [Math.max(s * 1.1, s * x), y + w, z + h], colour);
const historicPorto = [
  ...shadow(1.1, 4.5), ...beam(4.8, 9),
  ...wheels([-2, -0.9, 0.9, 2], 0.9, 0.36),
  ...box([-0.85, -2.9, 0.3], [0.85, 2.9, 0.62], DARK),
  ...box([-1.2, -3.4, 0.6], [1.2, 3.4, 1.3], PANEL), ...box([-1.19, -3.4, 1.3], [1.19, 3.4, 2.72], CREAM),
  ...box([-1.21, -3.4, 0.58], [1.21, 3.4, 0.68], TIMBER),
  ...rounded([3.4, 4.15, 4.6], [1.2, 1.08, 0.72], [[0.55, 1.3, PANEL], [1.3, 1.55, CREAM], [1.55, 2.5, GLASS, 0.99], [2.5, 2.72, CREAM]]),
  // Seven windows on each side, each in its own wooden frame.
  ...mirror((s) => [0, 1, 2, 3, 4, 5, 6].flatMap((i) => [...onSide(s, 1.205, -2.24 + i * 0.64, 1.52, 0.58, 0.98, TIMBER), ...onSide(s, 1.215, -2.18 + i * 0.64, 1.58, 0.46, 0.86, GLASS)])),
  // A folding door at each end, of wood with tall windows.
  ...mirror((s) => [-3.36, 2.44].flatMap((y) => [...onSide(s, 1.22, y, 0.62, 0.92, 1.95, TIMBER), ...onSide(s, 1.23, y + 0.1, 1.35, 0.3, 1.1, GLASS), ...onSide(s, 1.23, y + 0.52, 1.35, 0.3, 1.1, GLASS)])),
  // Posts of wood at the corners of the front windows, a sign above and a lamp below.
  ...mirror((d) => [
    ...mirror((s) => [...box([s * 0.72 - 0.06, d * 4.55 - 0.06, 1.5], [s * 0.72 + 0.06, d * 4.55 + 0.06, 2.55], TIMBER), ...box([s * 1.08 - 0.06, d * 4.12 - 0.06, 1.5], [s * 1.08 + 0.06, d * 4.12 + 0.06, 2.55], TIMBER), ...box([s * 0.24 - 0.04, d * 4.57 - 0.04, 1.5], [s * 0.24 + 0.04, d * 4.57 + 0.04, 2.5], TIMBER)]),
    ...box([-0.45, d * 4.6 - 0.05, 2.46], [0.45, d * 4.6 + 0.05, 2.7], SIGN), ...box([-0.75, d * 4.7 - 0.08, 0.42], [0.75, d * 4.7 + 0.08, 0.58], DARK),
  ]),
  ...box([-0.17, 4.56, 1.02], [0.17, 4.7, 1.34], LAMP), ...box([-0.12, -4.68, 1.04], [0.12, -4.56, 1.26], REAR),
  // Roof, lower and narrower over the ends, with a raised middle.
  ...box([-1.3, -3.6, 2.7], [1.3, 3.6, 2.8], PANEL), ...box([-1.27, -3.6, 2.8], [1.27, 3.6, 2.98], CREAM, [0.4, 0, 0]),
  ...mirror((d) => box([-1.05, Math.min(d * 3.6, d * 4.72), 2.72], [1.05, Math.max(d * 3.6, d * 4.72), 2.88], CREAM, [0.2, d > 0 ? 0.25 : 0, d > 0 ? 0 : 0.25])),
  ...box([-0.62, -3, 2.98], [0.62, 3, 3.26], ROOF, [0.1, 0.2, 0.2]),
  ...mirror((s) => [0, 1, 2, 3, 4].flatMap((i) => box([Math.min(s * 0.5, s * 0.6), -2.6 + i * 1.08, 3.05], [Math.max(s * 0.5, s * 0.6), -1.75 + i * 1.08, 3.17], CREAM))),
  ...[-2.3, 1.5].flatMap((y) => box([-0.35, y, 3.26], [0.35, y + 0.8, 3.46], DARK, [0.05, 0.05, 0.05])),
  // Trolley pole, trailing towards the back.
  ...mirror((s) => face([[s * 0.04, 0.3, 3.4], [s * 0.04, -4.1, 5], [s * 0.04, -4.1, 5.1], [s * 0.04, 0.45, 3.5]], DARK)),
  ...face([[-0.05, 0.4, 3.5], [0.05, 0.4, 3.5], [0.05, -4.1, 5.1], [-0.05, -4.1, 5.1]], DARK), ...box([-0.25, 0, 3.26], [0.25, 0.7, 3.52], DARK),
];

const shell = (y0, y1, nose) => [
  ...wheels([(y0 + y1) / 2 - 0.9, (y0 + y1) / 2 + 0.9], 1.16, 0.34),
  ...box([-1.2, y0, 0.22], [1.2, y1, 1.2], YELLOW, [0, nose * 0.12, 0]), ...box([-1.21, y0, 0.2], [1.21, y1 - nose * 0.3, 0.4], DARK),
  ...box([-1.19, y0, 1.2], [1.19, y1 - nose * 0.12, 2.65], GLASS, [0.05, nose * 1.05, 0]),
  ...mirror((s) => box([Math.min(s * 1.1, s * 1.215), -1.5, 0.42], [Math.max(s * 1.1, s * 1.215), -0.1, 2.45], WHITE)), // door frame
  ...mirror((s) => box([Math.min(s * 1.1, s * 1.225), -1.4, 0.5], [Math.max(s * 1.1, s * 1.225), -0.2, 2.35], GLASS)),
  ...mirror((s) => [y0 + 0.1, 1.4].flatMap((y) => box([Math.min(s * 1.05, s * 1.2), y, 1.2], [Math.max(s * 1.05, s * 1.2), y + 0.14, 2.65], WHITE))),
  ...box([-1.16, y0, 2.65], [1.16, y1 - nose * 1.15, 3.1], WHITE, [0.2, nose * 0.4, 0]), ...box([-0.7, y0 + 1, 3.1], [0.7, y1 - 1.4 - nose, 3.34], GREY, [0.1, 0.15, 0.15]),
];
const bellows = (y0, y1) => [0, 1, 2].flatMap((i) => {
  const step = (y1 - y0) / 3;
  const inset = i === 1 ? 0.12 : 0;
  return box([-1.02 + inset, y0 + i * step, 0.4], [1.02 - inset, y0 + (i + 1) * step, 2.9 - inset], DARK);
});
const articEnd = [
  ...shadow(1.1, 3.8), ...beam(4.1, 10), ...shell(-3.7, 4, 1), ...bellows(-4.05, -3.7),
  ...mirror((s) => box([s * 0.75 - 0.24, 3.9, 0.66], [s * 0.75 + 0.24, 4.01, 0.88], LAMP)), ...box([-0.6, 2.86, 2.5], [0.6, 3.02, 2.74], SIGN, [0, 0.08, 0]),
];
// The rear car is the front one turned round, so it must not light the road behind.
const articRear = [
  ...shadow(1.1, 3.8), ...shell(-3.7, 4, 1), ...bellows(-4.05, -3.7),
  ...mirror((s) => box([s * 0.75 - 0.24, 3.9, 0.7], [s * 0.75 + 0.24, 4.01, 0.95], REAR)),
];
const articMid = [
  ...shadow(1.1, 3.8), ...shell(-3.7, 3.7, 0), ...bellows(-4.05, -3.7), ...bellows(3.7, 4.05),
  ...box([-0.6, -2.4, 3.3], [0.6, -1.4, 3.46], DARK),
  ...mirror((s) => face([[s * 0.5, -1.9, 3.46], [s * 0.5, -0.7, 4.05], [s * 0.5, -0.62, 4.05], [s * 0.5, -1.8, 3.46]], DARK)),
  ...mirror((s) => face([[s * 0.5, -0.7, 4.05], [s * 0.5, -1.7, 4.7], [s * 0.5, -1.62, 4.7], [s * 0.5, -0.62, 4.05]], DARK)),
  ...box([-0.85, -1.75, 4.68], [0.85, -1.57, 4.76], DARK),
];

// A Lisbon metro car, 16 m long: ribbed steel, blue doors, dark windows and a red front.
// The real roof is seldom seen, so ours carries a stripe in the colour of the line.
const STEEL = [0.74, 0.76, 0.79];
const RIB = [0.6, 0.62, 0.66];
const DOOR = [0.16, 0.45, 0.85];
const RED = [0.9, 0.24, 0.17];
const metroCar = (nose, lamp) => {
  const side = 7.8 - nose * 1.1; // where the steel ends and the red front begins
  const on = (k, x, y, z, w, h, colour) => box([Math.min(k * 1.2, k * x), y, z], [Math.max(k * 1.2, k * x), y + w, z + h], colour);
  return [
    ...shadow(1.35, 7.9),
    ...box([-1.2, -7.7, 0.2], [1.2, 7.7 - nose * 0.2, 0.75], DARK),
    ...box([-1.36, -7.8, 0.7], [1.36, side, 2.95], STEEL),
    ...mirror((k) => [0.85, 1.1, 1.35, 2.75].flatMap((z) => on(k, 1.37, -7.8, z, side + 7.8, 0.09, RIB))),
    ...mirror((k) => [-4.35, -0.65, 3.05].flatMap((y) => on(k, 1.375, y, 1.6, 1.85, 0.95, GLASS))), // windows
    ...mirror((k) => [-6.6, -2.4, 1.3, 5].flatMap((y) => [ // double doors, each half with its window
      ...on(k, 1.4, y, 0.78, 1.5, 2, DOOR), ...on(k, 1.405, y + 0.72, 0.78, 0.06, 2, DARK),
      ...on(k, 1.41, y + 0.2, 1.65, 0.36, 0.85, GLASS), ...on(k, 1.41, y + 0.94, 1.65, 0.36, 0.85, GLASS),
    ])),
    ...box([-1.36, -7.8, 2.95], [1.36, side, 3.4], STEEL, [0.4, 0, 0]),
    ...box([-0.62, -7.8, 3.38], [0.62, side, 3.46], LINE),
    ...(nose ? [
      ...box([-1.38, side, 0.7], [1.38, 7.85, 1.5], RED, [0, 0.05, 0]),
      ...box([-1.38, side, 1.5], [1.38, 7.8, 2.95], RED, [0.02, 0.3, 0]), ...box([-1.36, side, 2.95], [1.36, 7.5, 3.42], RED, [0.4, 0.35, 0]),
      ...box([-1.08, side, 1.45], [1.08, 7.88, 2.85], [0.06, 0.07, 0.08], [0.06, 0.3, 0]), // windscreen
      ...box([-0.5, 7.4, 2.58], [0.5, 7.66, 2.76], SIGN, [0, 0.04, 0]),
      ...mirror((k) => box([k * 1 - 0.2, 7.8, 1.05], [k * 1 + 0.2, 7.92, 1.27], lamp)),
    ] : []),
  ];
};
const metroFront = [...metroCar(1, LAMP), ...beam(7.9, 10)];
const metroMid = metroCar(0);
const metroRear = metroCar(1, REAR);

// The Porto train: low, in short articulated parts, yellow bands along dark windows and a grey roof.
// The yellow shoulders are wider than the real ones, as the map is seen from above.
const METRO_YELLOW = [0.99, 0.74, 0.04];
const SILVER = [0.5, 0.53, 0.57];
const SLATE = [0.29, 0.32, 0.36];
const portoCar = (nose, lamp) => {
  const end = 4.1; // half its length
  const side = end - nose * 1.5; // where the side windows stop
  return [
    ...shadow(1.3, end),
    ...box([-1.2, -end, 0.15], [1.2, end - nose * 0.5, 0.4], DARK),
    ...box([-1.32, -end, 0.35], [1.32, end, 0.95], SILVER, [0, nose * 0.05, 0]),
    ...box([-1.33, -end, 0.95], [1.33, end - nose * 0.05, 1.3], METRO_YELLOW, [0, nose * 0.12, 0]),
    ...box([-1.29, -end, 1.3], [1.29, side, 2.5], GLASS),
    ...mirror((k) => [-2.9, 0.6].flatMap((y) => box([Math.min(k * 1.2, k * 1.31), y, 0.5], [Math.max(k * 1.2, k * 1.31), y + 1.3, 2.5], DARK))), // doors
    ...box([-1.33, -end, 2.5], [1.33, side, 2.8], METRO_YELLOW),
    ...box([-1.33, -end, 2.8], [1.33, side, 3.15], METRO_YELLOW, [0.5, nose * 0.1, 0]),
    ...box([-0.82, -end, 3.14], [0.82, side, 3.24], SLATE, [0.05, 0, 0]),
    ...box([-0.6, -2.9, 3.24], [0.6, 0.9, 3.42], GREY, [0.1, 0.1, 0.1]),
    ...(nose ? [
      ...box([-1.2, side, 1.3], [1.2, end - 0.17, 2.85], GLASS, [0.06, 0.95, 0]), // the large front window
      ...mirror((k) => box([Math.min(k * 1.2, k * 1.33), side, 1.3], [Math.max(k * 1.2, k * 1.33), end - 0.17, 2.85], METRO_YELLOW, [0, 0.95, 0])), // and its yellow edge
      ...box([-1.2, side, 2.85], [1.2, end - 1.12, 3.2], SLATE, [0.3, 0.2, 0]),
      ...box([-0.75, end - 1.16, 2.88], [0.75, end - 1.06, 3.1], SIGN, [0, 0.06, 0]),
      ...mirror((k) => box([k * 0.92 - 0.24, end - 0.04, 0.98], [k * 0.92 + 0.24, end + 0.03, 1.2], lamp)),
    ] : []),
  ];
};
const joint = (y) => box([-1.1, y - 0.3, 0.4], [1.1, y + 0.3, 3], DARK, [0.25, 0, 0]);
const portoFront = [...portoCar(1, LAMP), ...beam(4.2, 10), ...joint(-4.35)];
const portoMid = [...portoCar(0), ...joint(-4.35)];
const portoRear = [...portoCar(1, REAR), ...joint(-4.35)];

// A Tagus ferry, after the catamarans that cross the river: two pointed navy hulls, white above
// with two rows of dark windows, a raised bridge, a wing at the stern with an orange line, and
// orange stacks of life rafts. The roof is ours: its stripe shows the line. The bows are at +y.
const NAVY = [0.07, 0.1, 0.24];
const RAFT = [0.93, 0.33, 0.12];
/** A shape seen from the side, as [y, z] points against the clock, from x0 to x1. */
const slab = (profile, x0, x1, colour) => {
  const [p0, ...rest] = profile;
  const at = (x, [y, z]) => [x, y, z];
  return [
    ...profile.flatMap((p, i) => { const q = profile[(i + 1) % profile.length]; return face([at(x0, p), at(x0, q), at(x1, q), at(x1, p)], colour); }),
    ...rest.slice(1).flatMap((q, i) => [...face([at(x1, p0), at(x1, rest[i]), at(x1, q), at(x1, q)], colour), ...face([at(x0, p0), at(x0, q), at(x0, rest[i]), at(x0, rest[i])], colour)]),
  ];
};
const sides = (from, to, make) => mirror((s) => make(Math.min(s * from, s * to), Math.max(s * from, s * to)));
/** One bow, from its full width at y 12 to a point further ahead at the top than at the bottom. */
const bow = (cx, z0, tip0, z1, tip1, colour) => {
  const [a, b] = [cx - 1.6, cx + 1.6];
  return [
    ...face([[b, 12, z0], [cx, tip0, z0], [cx, tip1, z1], [b, 12, z1]], colour), ...face([[cx, tip0, z0], [a, 12, z0], [a, 12, z1], [cx, tip1, z1]], colour),
    ...face([[a, 12, z1], [b, 12, z1], [cx, tip1, z1], [cx, tip1, z1]], colour),
  ];
};
const boat = [
  ...shadow(5.4, 21, 1.6),
  ...mirror((s) => [
    ...box([s * 4.05 - 1.6, -22, 0], [s * 4.05 + 1.6, 12, 2], NAVY), ...bow(s * 4.05, 0, 18.5, 2, 21.4, NAVY),
    ...bow(s * 4.05, 2, 21.4, 3.4, 22.6, WHITE),
    ...box([s * 4.05 - 1, 9.2, 4.2], [s * 4.05 + 1, 12.2, 5.1], RAFT, [0.1, 0.1, 0.1]), ...box([s * 4.6 - 0.8, -21, 4.2], [s * 4.6 + 0.8, -18, 5.4], RAFT, [0.1, 0.1, 0.1]),
  ]),
  ...slab([[-22, 1.6], [14.5, 1.6], [14.5, 3.4], [11, 4.2], [-22, 4.2]], -5.66, 5.66, WHITE),
  ...[[-19.5, -14], [-10.5, -3.5], [0, 6.5]].flatMap(([y0, y1]) => sides(5.5, 5.72, (a, b) => box([a, y0, 2.55], [b, y1, 3.65], GLASS))), // lower windows
  ...[-13.3, -2.8].flatMap((y) => sides(5.5, 5.74, (a, b) => box([a, y, 2.1], [b, y + 2, 3.9], DARK))), // doors
  // Upper deck, sloping down to the bows.
  ...slab([[-17, 4.2], [14, 4.2], [13, 4.7], [4, 7], [-17, 7]], -4.7, 4.7, WHITE),
  ...sides(4.6, 4.76, (a, b) => slab([[-16.6, 5.1], [7.5, 5.1], [5, 6], [-16.6, 6.2]], a, b, GLASS)),
  ...box([-0.75, -15.5, 7], [0.75, -3.2, 7.12], LINE), ...sides(1.6, 3.6, (a, b) => box([a, -10, 7], [b, -5, 7.3], GREY, [0.2, 0.2, 0.2])),
  // Bridge.
  ...box([-3.2, -2.6, 7], [3.2, 5, 7.5], WHITE), ...box([-3.1, -2.2, 7.5], [3.1, 4.8, 8.7], GLASS, [0.5, 1.9, 0.2]), ...box([-2.8, -2.4, 8.7], [2.8, 3.1, 9], WHITE, [0.3, 0.4, 0.2]),
  // The wing at the stern, on both sides and across.
  ...sides(4.1, 4.8, (a, b) => slab([[-17, 7], [-4, 7], [-13, 8.6], [-20.5, 9.3], [-21.5, 8.9]], a, b, WHITE)),
  ...sides(4.7, 4.88, (a, b) => slab([[-13, 7.9], [-4.4, 6.95], [-4.4, 7.2], [-13, 8.25], [-20.4, 8.95], [-20.8, 8.65]], a, b, RAFT)),
  ...box([-4.8, -21.2, 8.8], [4.8, -18, 9.3], WHITE, [0, 0.3, 0.2]), ...box([-4.8, -18.1, 9.05], [4.8, -17.7, 9.33], RAFT),
  // Mast.
  ...box([-0.14, -4.2, 7], [0.14, -3.9, 13], GREY), ...box([-1.3, -4.15, 11.4], [1.3, -3.95, 11.6], GREY), ...box([-0.8, -4.6, 9.4], [0.8, -3.6, 9.6], WHITE),
  ...box([-0.18, -4.25, 13], [0.18, -3.85, 13.4], LAMP), ...mirror((s) => box([s * 4.05 - 0.2, 14.6, 3.4], [s * 4.05 + 0.2, 15, 3.8], LAMP)),
];

// CP's urban trains, after photos of them and without the operator's logo. The roofs are ours: their
// stripe shows the line. Around Lisbon: ribbed steel, dark doors with red beside them, and a red front.
const CRIMSON = [0.84, 0.13, 0.14];
const COAL = [0.2, 0.21, 0.23];
const against = (k, y, z, w, h, proud, colour) => box([Math.min(k * 1.3, k * proud), y, z], [Math.max(k * 1.3, k * proud), y + w, z + h], colour);
const trainCar = (nose, lamp) => {
  const end = 11.3;
  const side = end - nose * 1.7; // where the steel ends and the red front begins
  const doors = [-8.2, -0.75, 5.6];
  return [
    ...shadow(1.45, end + 0.1), ...wheels([-9, -6.6, 6.6, 9], 1.2, 0.45), ...box([-1.2, -5.4, 0.35], [1.2, 5.4, 1], DARK),
    ...box([-1.45, -end, 0.95], [1.45, side, 3.45], STEEL),
    ...mirror((k) => [1.1, 1.36, 1.62, 1.88].flatMap((z) => against(k, -end, z, side + end, 0.1, 1.465, RIB))),
    ...mirror((k) => [-6.2, 1.2].flatMap((y) => against(k, y, 2.15, 4.2, 0.95, 1.47, GLASS))),
    ...mirror((k) => doors.flatMap((y) => [...against(k, y - 0.42, 1, 2.34, 2.3, 1.475, CRIMSON), ...against(k, y, 1, 1.5, 2.3, 1.49, COAL), ...against(k, y + 0.2, 2.05, 0.42, 0.95, 1.5, GLASS), ...against(k, y + 0.88, 2.05, 0.42, 0.95, 1.5, GLASS)])),
    ...box([-1.45, -end, 3.45], [1.45, side, 3.95], [0.66, 0.68, 0.71], [0.45, 0, 0]),
    ...box([-0.5, -end + 0.3, 3.93], [0.5, side, 4.02], LINE), ...mirror((k) => box([k * 0.78 - 0.16, -7.5, 3.8], [k * 0.78 + 0.16, 4.5, 4.05], GREY)),
    ...(nose ? [
      ...box([-1.47, side, 1.35], [1.47, end + 0.05, 2.2], CRIMSON, [0.04, 0.06, 0]), ...box([-1.45, side, 2.2], [1.45, end, 3.5], CRIMSON, [0.1, 0.5, 0]),
      ...box([-1.4, side, 3.5], [1.4, end - 0.5, 3.95], CRIMSON, [0.45, 0.35, 0]), ...box([-1.4, side, 0.35], [1.4, end - 0.05, 1.35], COAL, [0, -0.08, 0]),
      ...box([-1.18, side, 2.22], [1.18, end + 0.06, 3.3], [0.06, 0.07, 0.08], [0.1, 0.42, 0]), ...box([-0.45, end - 0.5, 3.32], [0.45, end - 0.34, 3.48], SIGN, [0, 0.06, 0]),
      ...mirror((k) => box([k * 0.88 - 0.26, end - 0.05, 1.5], [k * 0.88 + 0.26, end + 0.1, 1.72], lamp)),
    ] : []),
  ];
};
const coupling = (y) => box([-1.05, y - 0.35, 0.9], [1.05, y + 0.35, 3.6], DARK, [0.15, 0, 0]);
const trainFront = [...trainCar(1, LAMP), ...beam(11.6, 14), ...coupling(-11.5)];
const trainMid = [...trainCar(0), ...coupling(-11.5)];
const trainRear = [...trainCar(1, REAR), ...coupling(-11.5)];

// Around Porto: light grey with a dark band of windows, yellow around red doors and at the ends of
// each car, and a yellow front with a large black windscreen over a dark grey bumper.
const PALE = [0.72, 0.74, 0.77];
const SUN = [0.99, 0.72, 0.07];
const BUMPER = [0.27, 0.28, 0.32];
const trainPortoCar = (nose, lamp) => {
  const end = 8.05;
  const side = end - nose * 1.8;
  const doors = [-4.9, 3.1];
  return [
    ...shadow(1.45, end + 0.1), ...wheels([-6.9, -5, 5, 6.9], 1.2, 0.42), ...box([-1.2, -4, 0.35], [1.2, 4, 0.9], DARK),
    ...box([-1.45, -end, 0.85], [1.45, side, 3.4], PALE),
    ...mirror((k) => [...against(k, -end, 0.9, 1.1, 2.5, 1.465, SUN), ...(nose ? against(k, side - 0.9, 0.9, 0.9, 2.5, 1.465, SUN) : against(k, end - 1.1, 0.9, 1.1, 2.5, 1.465, SUN))]),
    ...mirror((k) => against(k, -end + 1.1, 1.85, side + end - 2, 1.1, 1.47, GLASS)),
    ...mirror((k) => doors.flatMap((y) => [...against(k, y - 0.45, 0.9, 2.3, 2.5, 1.48, SUN), ...against(k, y, 0.95, 1.4, 2.35, 1.495, [0.85, 0.17, 0.13]), ...against(k, y + 0.2, 1.75, 0.38, 1.2, 1.505, GLASS), ...against(k, y + 0.82, 1.75, 0.38, 1.2, 1.505, GLASS)])),
    ...box([-1.45, -end, 3.4], [1.45, side, 3.85], [0.55, 0.57, 0.6], [0.45, 0, 0]),
    ...mirror((d) => (nose && d > 0 ? [] : box([-1.46, Math.min(d * end, d * (end - 1.1)), 3.4], [1.46, Math.max(d * end, d * (end - 1.1)), 3.87], SUN, [0.45, 0, 0]))),
    ...box([-0.5, -end + 0.2, 3.84], [0.5, side, 3.94], LINE), ...mirror((k) => box([k * 0.8 - 0.16, -4.5, 3.7], [k * 0.8 + 0.16, 3, 3.98], GREY)),
    ...(nose ? [
      ...box([-1.47, side, 1.4], [1.47, end, 2], SUN, [0.03, 0.12, 0]), ...box([-1.45, side, 2], [1.45, end - 0.1, 3.45], SUN, [0.1, 0.85, 0]),
      ...box([-1.35, side, 3.45], [1.35, end - 0.95, 3.88], [0.55, 0.57, 0.6], [0.4, 0.4, 0]), ...box([-1.44, side, 0.35], [1.44, end + 0.12, 1.4], BUMPER, [0, 0.1, 0]),
      ...box([-1.12, side, 1.55], [1.12, end + 0.05, 3.32], [0.05, 0.05, 0.07], [0.06, 0.88, 0]), ...box([-0.6, end - 0.78, 2.98], [0.6, end - 0.58, 3.2], SIGN, [0, 0.12, 0]),
      ...mirror((k) => box([k * 1.24 - 0.18, end - 0.12, 1.5], [k * 1.24 + 0.18, end + 0.06, 1.82], lamp)),
    ] : []),
  ];
};
const trainPortoFront = [...trainPortoCar(1, LAMP), ...beam(8.4, 14), ...coupling(-8.25)];
const trainPortoMid = [...trainPortoCar(0), ...coupling(-8.25)];
const trainPortoRear = [...trainPortoCar(1, REAR), ...coupling(-8.25)];

// Fertagus, after a photo and without the logo: blue double-deck cars with two rows of windows and white
// doors over a grey strip, and a white front with a blue band above the windscreen.
const COBALT = [0.13, 0.36, 0.76];
const SNOW = [0.94, 0.95, 0.96];
const fertagusCar = (nose, lamp) => {
  const end = 12.3;
  const side = end - nose * 3.2; // where the blue ends and the white front begins
  const doors = [-9.6, side - 2.9 - (1 - nose) * 1.2];
  const [from, wide] = [doors[0] + 2, doors[1] - doors[0] - 2.5];
  return [
    ...shadow(1.45, end + 0.1), ...wheels([-10, -7.4, 7.4, 10], 1.2, 0.45), ...box([-1.2, -5.8, 0.3], [1.2, 5.8, 1], DARK),
    ...box([-1.45, -end, 0.8], [1.45, side, 3.95], COBALT),
    ...mirror((k) => against(k, -end, 0.8, side + end, 0.45, 1.462, PALE)),
    ...mirror((k) => [1.45, 2.8].flatMap((z) => against(k, from, z, wide, 0.78, 1.47, GLASS))),
    ...mirror((k) => doors.flatMap((y) => [...against(k, y, 0.95, 1.5, 2.2, 1.48, SNOW), ...against(k, y + 0.18, 1.85, 0.45, 1, 1.49, GLASS), ...against(k, y + 0.87, 1.85, 0.45, 1, 1.49, GLASS)])),
    ...box([-1.45, -end, 3.95], [1.45, side, 4.35], [0.1, 0.27, 0.58], [0.42, 0, 0]),
    ...box([-0.5, -end + 0.3, 4.33], [0.5, side, 4.42], LINE), ...mirror((k) => box([k * 0.78 - 0.14, -7.5, 4.2], [k * 0.78 + 0.14, 4.5, 4.45], GREY)),
    ...(nose ? [
      ...box([-1.47, side, 0.8], [1.47, end + 0.05, 2.05], SNOW, [0.03, 0.08, 0]), ...box([-1.44, side, 2.05], [1.44, end - 0.03, 3.95], SNOW, [0.1, 0.62, 0]),
      ...box([-1.34, side, 3.95], [1.34, end - 0.65, 4.35], COBALT, [0.36, 0.9, 0]),
      ...box([-1.16, side + 1, 2.15], [1.16, end + 0.03, 3.2], [0.06, 0.07, 0.08], [0.06, 0.4, 0]), ...box([-1.24, side + 1, 3.36], [1.24, end - 0.38, 3.9], COBALT, [0.05, 0.2, 0]),
      ...box([-0.62, side, 0.75], [0.62, end + 0.09, 1.35], COAL, [0, 0.03, 0]), ...box([-1.2, side, 0.25], [1.2, end - 0.1, 0.8], COAL, [0.05, 0, 0]),
      ...mirror((k) => box([k * 0.95 - 0.26, end - 0.05, 1.5], [k * 0.95 + 0.26, end + 0.1, 1.76], lamp)),
    ] : []),
  ];
};
const fertagusFront = [...fertagusCar(1, LAMP), ...beam(12.6, 14), ...coupling(-12.5)];
const fertagusMid = [...fertagusCar(0), ...coupling(-12.5)];
const fertagusRear = [...fertagusCar(1, REAR), ...coupling(-12.5)];

// Somebody waiting at a stop, in the game. The coat has the colour given for each.
const person = [
  ...ground([[-0.2, -0.2], [0.2, -0.2], [0.2, 0.2], [-0.2, 0.2]], [[-0.45, -0.45], [0.45, -0.45], [0.45, 0.45], [-0.45, 0.45]], -0.8, -0.001),
  ...mirror((s) => box([s * 0.11 - 0.08, -0.09, 0.04], [s * 0.11 + 0.08, 0.09, 0.85], DARK)),
  ...box([-0.25, -0.15, 0.8], [0.25, 0.15, 1.45], LINE, [0.04, 0.02, 0.02]), ...mirror((s) => box([s * 0.3 - 0.06, -0.08, 0.8], [s * 0.3 + 0.06, 0.08, 1.4], LINE)),
  ...box([-0.12, -0.12, 1.47], [0.12, 0.12, 1.75], [0.8, 0.6, 0.46]), ...box([-0.13, -0.14, 1.68], [0.13, 0.13, 1.8], WOOD),
];

export const MODELS = { person, fertagusFront, fertagusMid, fertagusRear, trainFront, trainMid, trainRear, trainPortoFront, trainPortoMid, trainPortoRear, boat, portoFront, portoMid, portoRear, metroFront, metroMid, metroRear, bus, busPorto, busSuburb, historic, historicPorto, articEnd, articMid, articRear };

const HISTORIC = new Set(['12E', '18E', '24E', '25E', '28E']);
export const kindOf = (line) => (line.startsWith('metro:') ? 'metro' : line.startsWith('train:') ? 'train' : line.startsWith('fertagus:') ? 'fertagus' : line.startsWith('ferry:') ? 'ferry' : line.startsWith('tram:') ? 'tram' : line.startsWith('cm:') ? 'suburb' : line === '15E' ? 'artic' : HISTORIC.has(line) ? 'historic' : 'bus');

/** Rigid parts of each vehicle: model, centre and wheelbase in metres along the route, reversed or not. */
export const PARTS = {
  // Neither metro says how long its trains are, so these lengths are ours.
  metro: { length: 49, height: 3.6, parts: [
    { model: 'metroFront', at: 16.3, base: 11 }, { model: 'metroMid', at: 0, base: 11 }, { model: 'metroRear', at: -16.3, base: 11, reversed: true },
  ] },
  metroPorto: { length: 34.3, height: 3.5, parts: [
    { model: 'portoFront', at: 13.05, base: 5 }, { model: 'portoMid', at: 4.35, base: 5 },
    { model: 'portoMid', at: -4.35, base: 5 }, { model: 'portoRear', at: -13.05, base: 5, reversed: true },
  ] },
  // Four cars each. CP's timetable does not say how long a train is: some are two of these coupled.
  train: { length: 92, height: 4.1, parts: [34.5, 11.5, -11.5, -34.5].map((at, i) => ({ model: ['trainFront', 'trainMid', 'trainMid', 'trainRear'][i], at, base: 15.6, reversed: i === 3 })) },
  trainPorto: { length: 66, height: 4, parts: [24.75, 8.25, -8.25, -24.75].map((at, i) => ({ model: ['trainPortoFront', 'trainPortoMid', 'trainPortoMid', 'trainPortoRear'][i], at, base: 11.9, reversed: i === 3 })) },
  // Four cars, as in the photo. The timetable does not say which trains are two of these coupled.
  fertagus: { length: 100, height: 4.5, parts: [37.5, 12.5, -12.5, -37.5].map((at, i) => ({ model: ['fertagusFront', 'fertagusMid', 'fertagusMid', 'fertagusRear'][i], at, base: 17.4, reversed: i === 3 })) },
  ferry: { length: 44, height: 13, parts: [{ model: 'boat', at: 0, base: 26 }] }, // our size too
  bus: { length: 12, height: 3.3, parts: [{ model: 'bus', at: 0, base: 6.4 }] },
  suburb: { length: 12, height: 3.3, parts: [{ model: 'busSuburb', at: 0, base: 6.4 }] },
  historic: { length: 8.5, height: 4.6, parts: [{ model: 'historic', at: 0, base: 2.9 }] },
  tram: { length: 9.4, height: 4.8, parts: [{ model: 'historicPorto', at: 0, base: 2.9 }] }, // the trams of Porto
  artic: {
    length: 24, height: 4.7,
    parts: [
      { model: 'articEnd', at: 8, base: 7.6 },
      { model: 'articMid', at: 0, base: 7.6 },
      { model: 'articRear', at: -8, base: 7.6, reversed: true },
    ],
  },
};
