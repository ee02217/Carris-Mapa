// Route geometry in local metres. A city is small enough for a flat
// approximation: the error is a few centimetres per kilometre. A degree of
// longitude is 3.5% shorter in Porto than in Lisbon, so each has its own centre.
// Porto's metres north also count from Lisbon, so a place alone tells which is meant.

const LAT0 = 38.73;
const M_LAT = 111_013;
const centre = (lat, lon) => ({ lon, east: 111_320 * Math.cos((lat * Math.PI) / 180) });
const LISBON = centre(LAT0, -9.14);
const PORTO = centre(41.16, -8.61);
const BORDER = 40; // degrees north, far from both
const at = (lat) => (lat > BORDER ? PORTO : LISBON);

export const toMetres = (lat, lon) => { const c = at(lat); return [(lon - c.lon) * c.east, (lat - LAT0) * M_LAT]; };
export const toLatLon = (x, y) => { const lat = y / M_LAT + LAT0; const c = at(lat); return [lat, x / c.east + c.lon]; };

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

/** Drops points that move the line by less than `tolerance` metres (Douglas-Peucker). */
export function simplify(points, tolerance) {
  const p = points.map(([lat, lon]) => toMetres(lat, lon));
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const work = [[0, p.length - 1]];
  while (work.length) {
    const [a, b] = work.pop();
    let worst = tolerance;
    let at = -1;
    const dx = p[b][0] - p[a][0];
    const dy = p[b][1] - p[a][1];
    const len2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const ex = p[i][0] - p[a][0];
      const ey = p[i][1] - p[a][1];
      const f = len2 ? Math.min(1, Math.max(0, (ex * dx + ey * dy) / len2)) : 0;
      const d = Math.hypot(ex - dx * f, ey - dy * f);
      if (d > worst) { worst = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; work.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** Points as whole numbers of 0.000001 degrees, each relative to the one before. */
export function packPoints(points) {
  const out = [];
  let a = 0;
  let b = 0;
  for (const [lat, lon] of points) {
    const x = Math.round(lat * 1e6);
    const y = Math.round(lon * 1e6);
    out.push(x - a, y - b);
    a = x;
    b = y;
  }
  return out;
}
export function unpackPoints(packed) {
  const out = [];
  let a = 0;
  let b = 0;
  for (let i = 0; i < packed.length; i += 2) {
    a += packed[i];
    b += packed[i + 1];
    out.push([a / 1e6, b / 1e6]);
  }
  return out;
}

/**
 * Where each stop lies along the path, in order and never going backwards.
 * Chooses the set of places with the smallest total distance, so a loop or a
 * street used twice does not send a stop to the wrong pass.
 * @returns {number[]|null} metres along the shape, null if a stop is too far away
 */
export function stopPositions(shape, stops, maxOffset = 150) {
  let previous = null;
  const back = [];
  const options = [];
  for (const { lat, lon } of stops) {
    const [x, y] = toMetres(lat, lon);
    const found = candidates(shape, x, y, maxOffset);
    if (!found.length) return null;
    const cost = [];
    const from = [];
    for (const c of found) {
      let best = previous ? Infinity : 0;
      let via = -1;
      if (previous) {
        previous.found.forEach((q, j) => {
          if (q.s <= c.s + 1 && previous.cost[j] < best) { best = previous.cost[j]; via = j; }
        });
      }
      cost.push(best + c.offset);
      from.push(via);
    }
    back.push(from);
    options.push(found);
    previous = { found, cost };
  }
  if (!previous) return [];
  let at = previous.cost.indexOf(Math.min(...previous.cost));
  if (previous.cost[at] === Infinity) return null;
  const out = [];
  for (let i = options.length - 1; i >= 0; i--) {
    out.unshift(options[i][at].s);
    at = back[i][at];
  }
  return out;
}
