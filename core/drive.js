// How the bus of the game moves: a simple bus that steers with its front wheels, on the streets of core/streets.js.
import { turnTo } from './streets.js';

const AXLES = 6.4; // metres between them, as in our model of a bus
const REAR = 3.1; // from the middle of the bus back to the rear axle
const TOP = 50 / 3.6; // metres a second: the speed limit in a town
const OFF_STREET = 15 / 3.6;
const BACK = 8 / 3.6;
const MOST_STEER = 0.78; // radians, so that it can turn into a narrow street
const ROUND = [-4.7, 0, 4.7]; // the bus meets walls as three circles, so that it slides along them
const RADIUS = 1.2;
const rad = (degrees) => (degrees * Math.PI) / 180;
const towards = (value, goal, step) => (value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step));

export class Drive {
  constructor({ x, y, heading }) {
    Object.assign(this, { x, y, heading, speed: 0, wheel: 0, held: 0, driven: 0, hits: 0 }); // heading in degrees, speed in m/s, wheel in radians to the right
  }

  /**
   * @param dt seconds since the last call
   * @param input { gas, brake: 0 to 1, steer: -1 (left) to 1, help: whether to follow the street when nobody steers }
   */
  step(dt, input, streets) {
    for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 0.02) this.move(Math.min(left, 0.02), input, streets);
  }

  move(dt, { gas = 0, brake = 0, steer = 0, help = true }, streets) {
    // Speed. The brake also drives back, once the bus has stood for a moment.
    const part = streets.onStreet(this.x, this.y);
    const limit = part != null && part < 1.6 ? TOP : OFF_STREET;
    this.held = brake && !gas && this.speed < 0.05 ? this.held + dt : 0;
    if (this.speed < -0.01 && !this.held) this.speed = towards(this.speed, 0, (gas || brake ? 5 : 1.5) * dt);
    else if (this.held > 0.35) this.speed = towards(this.speed, -BACK * brake, 1.2 * dt);
    else if (brake) this.speed = towards(this.speed, 0, 6 * brake * dt);
    else if (gas && this.speed < limit) this.speed = Math.min(limit, this.speed + gas * 3 * (1 - (this.speed / TOP) ** 2 * 0.7) * dt);
    else this.speed = towards(this.speed, gas ? limit : 0, (this.speed > limit ? 4 : 0.7) * dt);

    // Steering. Slower wheels and smaller angles at speed, so that the bus stays upright.
    const most = Math.min(MOST_STEER, Math.atan((AXLES * 3.6) / Math.max(1, this.speed ** 2)));
    const goal = Math.abs(steer) > 0.04 ? steer * most : help && this.speed > 0.3 ? Math.max(-most, Math.min(most, this.follow(streets))) : 0;
    this.wheel = towards(this.wheel, goal, 1.7 * dt);

    const was = { x: this.x, y: this.y, heading: this.heading };
    const h = rad(this.heading);
    const [rx, ry] = [this.x - Math.sin(h) * REAR, this.y - Math.cos(h) * REAR];
    const go = this.speed * dt;
    const turned = h + (go / AXLES) * Math.tan(this.wheel);
    this.heading = ((turned * 180) / Math.PI + 360) % 360;
    this.x = rx + Math.sin((h + turned) / 2) * go + Math.sin(turned) * REAR;
    this.y = ry + Math.cos((h + turned) / 2) * go + Math.cos(turned) * REAR;
    this.meetWalls(streets);
    if (this.wet(streets) && !this.wet(streets, was)) { Object.assign(this, was); this.speed = 0; }
    this.driven += Math.hypot(this.x - was.x, this.y - was.y);
  }

  /** The angle of the wheels that keeps to the street: aims at a place on it, further ahead at speed. */
  follow(streets) {
    const h = rad(this.heading);
    const [rx, ry] = [this.x - Math.sin(h) * REAR, this.y - Math.cos(h) * REAR];
    const ahead = 8 + this.speed * 0.8;
    const aim = streets.along(rx + Math.sin(h) * ahead, ry + Math.cos(h) * ahead, this.heading, 9, 60);
    if (!aim) return 0;
    const far = Math.hypot(aim.x - rx, aim.y - ry);
    if (far < 2) return 0;
    const angle = rad(turnTo(this.heading, (Math.atan2(aim.x - rx, aim.y - ry) * 180) / Math.PI));
    return Math.atan((2 * AXLES * Math.sin(angle)) / far);
  }

  meetWalls(streets) {
    const h = rad(this.heading);
    const [fx, fy] = [Math.sin(h), Math.cos(h)];
    let [px, py, twist] = [0, 0, 0];
    for (const at of ROUND) {
      const [cx, cy] = [this.x + fx * at, this.y + fy * at];
      // Where the map draws a street narrower than a bus, or through an arch, the bus still fits.
      if (streets.inMiddle(cx, cy, 1.3)) continue;
      let deepest = null;
      streets.near('walls', cx, cy, RADIUS, (p) => { if (p.d > 1e-6 && (!deepest || p.d < deepest.d)) deepest = p; });
      if (!deepest) continue;
      const push = (RADIUS - deepest.d) / deepest.d;
      const [dx, dy] = [(cx - deepest.x) * push, (cy - deepest.y) * push];
      px += dx; py += dy;
      twist += (at * (dx * fy - dy * fx)) / (4.7 * 4.7 * 2);
    }
    const size = Math.hypot(px, py);
    if (!size) return;
    this.x += px; this.y += py;
    this.heading = (this.heading + (twist * 180) / Math.PI + 360) % 360;
    const against = (-(px * fx + py * fy) / size) * Math.sign(this.speed);
    if (against > 0.6) { if (Math.abs(this.speed) > 2) this.hits++; this.speed = 0; }
    else if (against > 0) this.speed *= 1 - against * 0.1;
  }

  /** Whether the front, middle or back hangs over water, away from any street: bridges are streets. */
  wet(streets, { x, y, heading } = this) {
    const h = rad(heading);
    return ROUND.some((at) => {
      const [cx, cy] = [x + Math.sin(h) * at, y + Math.cos(h) * at];
      return streets.inWater(cx, cy) && !((streets.onStreet(cx, cy) ?? 9) < 1.5);
    });
  }

  /** Puts the bus back in the middle of the nearest street. @returns {boolean} whether there is one */
  toStreet(streets) {
    for (const reach of [15, 60, 250]) {
      const found = streets.along(this.x, this.y, this.heading, reach);
      if (!found) continue;
      Object.assign(this, { x: found.x, y: found.y, heading: found.heading, speed: 0, wheel: 0, held: 0 });
      return true;
    }
    return false;
  }
}
