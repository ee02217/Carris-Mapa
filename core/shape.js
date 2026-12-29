// Route geometry in local metres. Lisbon is small enough for a flat
// approximation: the error over the city is a few centimetres per kilometre.

const LAT0 = 38.73;
const LON0 = -9.14;
const M_LAT = 111_013;
const M_LON = 111_320 * Math.cos((LAT0 * Math.PI) / 180);

export const toMetres = (lat, lon) => [(lon - LON0) * M_LON, (lat - LAT0) * M_LAT];
export const toLatLon = (x, y) => [y / M_LAT + LAT0, x / M_LON + LON0];

/** @param {[number, number][]} points [lat, lon] in travel order */
export function buildShape(points) {
  const xs = [];
  const ys = [];
  const cum = [];
  for (const [lat, lon] of points) {
    const [x, y] = toMetres(lat, lon);
    const n = xs.length;
    if (!n) { xs.push(x); ys.push(y); cum.push(0); continue; }
    const d = Math.hypot(x - xs[n - 1], y - ys[n - 1]);
    if (d < 0.05) continue; // repeated point
    xs.push(x); ys.push(y); cum.push(cum[n - 1] + d);
  }
  if (xs.length < 2) throw new Error('A shape needs at least two distinct points');
  return { xs, ys, cum, length: cum[cum.length - 1] };
}

/** Position and heading (degrees clockwise from north) at distance s. */
export function pointAt(shape, s) {
  const { xs, ys, cum } = shape;
  const d = Math.min(Math.max(s, 0), shape.length);
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid; else hi = mid;
  }
  const f = (d - cum[lo]) / (cum[hi] - cum[lo]);
  const dx = xs[hi] - xs[lo];
  const dy = ys[hi] - ys[lo];
  return { x: xs[lo] + dx * f, y: ys[lo] + dy * f, heading: headingOf(dx, dy) };
}

export const headingOf = (dx, dy) => ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;

/**
 * Every distinct place on the shape that this point could be: one candidate per
 * local minimum of distance. A street used in both directions, or a loop that
 * crosses itself, gives several; the matcher decides between them.
 */
export function candidates(shape, x, y, maxOffset) {
  const { xs, ys, cum } = shape;
  const n = xs.length - 1;
  const offs = new Float64Array(n);
  const at = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const dx = xs[i + 1] - xs[i];
    const dy = ys[i + 1] - ys[i];
    const len2 = dx * dx + dy * dy;
    const f = Math.min(1, Math.max(0, ((x - xs[i]) * dx + (y - ys[i]) * dy) / len2));
    offs[i] = Math.hypot(x - xs[i] - dx * f, y - ys[i] - dy * f);
    at[i] = cum[i] + Math.sqrt(len2) * f;
  }
  const found = [];
  for (let i = 0; i < n; i++) {
    if (offs[i] > maxOffset) continue;
    if (i > 0 && offs[i - 1] < offs[i]) continue;
    if (i < n - 1 && offs[i + 1] < offs[i]) continue;
    const last = found[found.length - 1];
    if (last && at[i] - last.s < 1) continue; // shared vertex
    found.push({ s: at[i], offset: offs[i], heading: headingOf(xs[i + 1] - xs[i], ys[i + 1] - ys[i]) });
  }
  return found;
}

/** Distance from the point to the nearest part of the shape. */
export function offsetFrom(shape, x, y) {
  let best = Infinity;
  for (const c of candidates(shape, x, y, Infinity)) best = Math.min(best, c.offset);
  return best;
}
