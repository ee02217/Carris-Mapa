// What a driven bus meets on the map: streets, walls and water, from the map's own tiles.
// All places are in the metres of core/shape.js.
import { toMetres } from './shape.js';
import { buildingsIn, featuresIn, partsOf } from './walls.js';

export const TILE_ZOOM = 14; // the most detailed tiles the map has
/** Streets a bus can use, and half their width in metres. The map does not tell the width, so these are ours. */
export const HALF_WIDTH = { motorway: 6, trunk: 5.5, primary: 5, secondary: 4.5, tertiary: 4, minor: 3.2, service: 2.6, busway: 3.2, raceway: 4 };
const LOW = 3.5; // metres: a bus fits under what starts higher
const CELL = 30; // metres

const tileX = (lon) => ((lon + 180) / 360) * 2 ** TILE_ZOOM;
const tileY = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** TILE_ZOOM;
export const tileAt = (lat, lon) => ({ x: Math.floor(tileX(lon)), y: Math.floor(tileY(lat)) });

/**
 * @param bytes a map tile, and `x`, `y` its numbers at TILE_ZOOM
 * @returns {{ streets: Float32Array, walls: Float32Array, water: Float32Array[] }}
 *   streets: x0, y0, x1, y1, half the width; walls: x0, y0, x1, y1; water: x, y of each ring
 */
export function streetsOf(bytes, { x, y }) {
  const streets = [];
  const walls = [];
  const water = [];
  const placer = (extent) => ([a, b]) => {
    const n = Math.PI * (1 - (2 * (y + b / extent)) / 2 ** TILE_ZOOM);
    return toMetres((Math.atan(Math.sinh(n)) * 180) / Math.PI, ((x + a / extent) / 2 ** TILE_ZOOM) * 360 - 180);
  };
  const lines = [];
  const size = featuresIn(bytes, 'transportation', ({ type, shape, value }) => {
    const half = Object.hasOwn(HALF_WIDTH, value('class') ?? '') && HALF_WIDTH[value('class')];
    if (type === 2 && half) for (const part of partsOf(shape)) lines.push([part, half]);
  });
  const onRoad = placer(size);
  for (const [part, half] of lines) {
    const points = part.map(onRoad);
    for (let i = 1; i < points.length; i++) streets.push(...points[i - 1], ...points[i], half);
  }
  const { extent, buildings } = buildingsIn(bytes);
  const onWall = placer(extent);
  for (const { rings, bottom } of buildings) {
    if (bottom >= LOW) continue;
    for (const ring of rings) {
      const points = ring.map(onWall);
      for (let i = 0; i < points.length; i++) walls.push(...points[i], ...points[(i + 1) % points.length]);
    }
  }
  const areas = [];
  const waterSize = featuresIn(bytes, 'water', ({ type, shape }) => { if (type === 3) areas.push(...partsOf(shape)); });
  const onWater = placer(waterSize);
  for (const ring of areas) water.push(Float32Array.from(ring.flatMap(onWater)));
  return { streets: Float32Array.from(streets), walls: Float32Array.from(walls), water };
}

/** The nearest point of a piece of line to a place. */
function nearest(list, i, x, y) {
  const [x0, y0] = [list[i], list[i + 1]];
  const [dx, dy] = [list[i + 2] - x0, list[i + 3] - y0];
  const t = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
  const [px, py] = [x0 + dx * t, y0 + dy * t];
  return { x: px, y: py, d: Math.hypot(x - px, y - py), heading: (Math.atan2(dx, dy) * 180) / Math.PI };
}
/** The angle from heading a to b, from -180 to 180. */
export const turnTo = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;

const step = (p, heading, metres) => ({ x: p.x + Math.sin((heading * Math.PI) / 180) * metres, y: p.y + Math.cos((heading * Math.PI) / 180) * metres });

/** The streets around the bus, tile by tile as they come. */
export class Streets {
  constructor() {
    this.cells = { streets: new Map(), walls: new Map() };
    this.water = [];
  }

  add({ streets, walls, water }) {
    for (const [kind, list, step] of [['streets', streets, 5], ['walls', walls, 4]]) {
      const cells = this.cells[kind];
      for (let i = 0; i < list.length; i += step) {
        const [a, b] = [[list[i], list[i + 2]], [list[i + 1], list[i + 3]]].map((ends) => [Math.floor(Math.min(...ends) / CELL), Math.floor(Math.max(...ends) / CELL)]);
        for (let cx = a[0]; cx <= a[1]; cx++) {
          for (let cy = b[0]; cy <= b[1]; cy++) {
            const key = `${cx},${cy}`;
            if (!cells.has(key)) cells.set(key, []);
            cells.get(key).push([list, i]);
          }
        }
      }
    }
    for (const ring of water) {
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < ring.length; i += 2) {
        box[0] = Math.min(box[0], ring[i]); box[1] = Math.min(box[1], ring[i + 1]);
        box[2] = Math.max(box[2], ring[i]); box[3] = Math.max(box[3], ring[i + 1]);
      }
      this.water.push({ ring, box });
    }
  }

  /** Calls each(point, list, index) for the pieces within `reach` metres. */
  near(kind, x, y, reach, each) {
    const cells = this.cells[kind];
    const seen = new Set();
    for (let cx = Math.floor((x - reach) / CELL); cx <= Math.floor((x + reach) / CELL); cx++) {
      for (let cy = Math.floor((y - reach) / CELL); cy <= Math.floor((y + reach) / CELL); cy++) {
        for (const piece of cells.get(`${cx},${cy}`) ?? []) {
          if (seen.has(piece)) continue;
          seen.add(piece);
          const p = nearest(piece[0], piece[1], x, y);
          if (p.d <= reach) each(p, piece[0], piece[1]);
        }
      }
    }
  }

  /** How far a place is from the middle of a street, as a part of its half width: up to 1 is on it. Null with no street in reach. */
  onStreet(x, y, reach = 12) {
    let best = null;
    this.near('streets', x, y, reach, (p, list, i) => { const part = p.d / list[i + 4]; if (best == null || part < best) best = part; });
    return best;
  }

  /** Whether a place is within so many metres of the middle of a street. */
  inMiddle(x, y, metres) {
    let found = false;
    this.near('streets', x, y, metres, () => { found = true; });
    return found;
  }

  /**
   * The place on a street that best suits a vehicle with this heading: near, and going its way or straight against it.
   * @returns {{ x: number, y: number, d: number, heading: number } | null} its heading is the one of the two ways closer to ours
   */
  along(x, y, heading, reach, mostTurn = 180) {
    let best = null;
    this.near('streets', x, y, reach, (p, list, i) => {
      let turn = turnTo(heading, p.heading);
      if (Math.abs(turn) > 90) turn = turnTo(heading, p.heading + 180);
      if (Math.abs(turn) > mostTurn) return;
      const cost = p.d + Math.abs(turn) * 0.1 - list[i + 4]; // the wider of two, so not by itself into an alley
      if (!best || cost < best.cost) best = { x: p.x, y: p.y, d: p.d, heading: (heading + turn + 360) % 360, cost };
    });
    return best;
  }

  /** A way along the streets from a place, straight on at crossings: points every 3 metres, with their heading. */
  ahead(x, y, heading, metres) {
    const way = [];
    let p = { x, y, heading };
    for (let gone = 0; gone <= metres; gone += 3) {
      const next = step(p, p.heading, way.length ? 3 : 0);
      const found = this.along(next.x, next.y, p.heading, way.length ? 3 : 9, 50);
      if (!found) break;
      p = { x: found.x, y: found.y, heading: found.heading };
      way.push(p);
    }
    return way;
  }

  /**
   * The way into a side street ahead.
   * @param side 1 for right, -1 for left
   * @param prefer tells of a place whether it is on the route, whose streets come before others
   * @returns {{ way: { x, y, heading }[], corner: number, turn: number } | null} corner: where in the way the turn is; turn in degrees
   */
  turning(x, y, heading, side, metres, prefer = () => false) {
    const own = this.ahead(x, y, heading, metres);
    let best = null;
    for (let i = 1; i < own.length; i++) {
      const q = own[i];
      this.near('streets', q.x, q.y, 2.5, (p, list, k) => {
        for (const out of [p.heading, p.heading + 180]) {
          const turn = turnTo(q.heading, out);
          if (turn * side < 35 || turn * side > 150) continue;
          const far = step(p, out, 14); // it has to lead somewhere, and not be a kink in our own street
          const on = this.along(far.x, far.y, out, 4, 40);
          if (!on || own.some((o) => Math.hypot(o.x - on.x, o.y - on.y) < 4)) continue;
          const cost = i * 3 + (list[k + 4] < 3 ? 25 : 0) - (prefer(on.x, on.y) ? 60 : 0);
          if (!best || cost < best.cost - 0.5) best = { i, from: p, out, turn, cost };
        }
      });
    }
    if (!best) return null;
    const after = this.ahead(best.from.x, best.from.y, (best.out + 360) % 360, 45);
    return { way: [...own.slice(0, best.i), ...after], corner: best.i, turn: best.turn };
  }

  inWater(x, y) {
    let inside = false;
    for (const { ring, box } of this.water) {
      if (x < box[0] || y < box[1] || x > box[2] || y > box[3]) continue;
      let within = false;
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        if (ring[i + 1] > y !== ring[j + 1] > y && x < ((ring[j] - ring[i]) * (y - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) within = !within;
      }
      if (within) inside = !inside; // an island is a ring inside another
    }
    return inside;
  }

  /** How far one can see from a place in a direction before a wall, in metres, and `most` with none nearer. */
  clear(x, y, dx, dy, most) {
    let found = most;
    const seen = new Set();
    for (let d = 0; d <= most + CELL / 2; d += CELL / 2) {
      const key = `${Math.floor((x + dx * d) / CELL)},${Math.floor((y + dy * d) / CELL)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const [list, i] of this.cells.walls.get(key) ?? []) {
        const [ex, ey] = [list[i + 2] - list[i], list[i + 3] - list[i + 1]];
        const across = dx * ey - dy * ex;
        if (Math.abs(across) < 1e-9) continue;
        const [ax, ay] = [list[i] - x, list[i + 1] - y];
        const far = (ax * ey - ay * ex) / across;
        const part = (ax * dy - ay * dx) / across;
        if (far > 0 && far < found && part >= 0 && part <= 1) found = far;
      }
    }
    return found;
  }
}
